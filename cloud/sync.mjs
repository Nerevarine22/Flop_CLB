import { credits, day, epoch, limits, request, search, start } from "../scripts/providers.mjs";
import { queries, normalize } from "../scripts/filter.mjs";
import { upsertAuthor, upsertPost } from "../scripts/queries.mjs";
import {
  metricsQuery,
  metricUpdates,
  smartCount,
  smartQuery,
  saveSmart,
  scoreInterval,
} from "../scripts/refresh.mjs";
import { publishSQL } from "./projection.mjs";

const interval = 4 * 3600;
const reserve = 12000;
const budget = 6000;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function begin(db, q, now) {
  const { id, through } = await q(
    "SELECT coalesce(max(id),0)+1 id,max(until) through FROM batches WHERE finished IS NOT NULL",
  ).first();
  if (!through) throw new Error("No initial scan");
  const since = Math.max(start, through - 1800);
  const until = Math.min(now, through + day);
  await db.batch([
    q("INSERT INTO batches(id,since,until,created) VALUES(?,?,?,?)", id, since, until, now),
    ...Object.keys(queries).map((type) =>
      q("INSERT INTO jobs(batch,type,since,until) VALUES(?,?,?,?)", id, type, since, until),
    ),
    q(
      `INSERT OR IGNORE INTO jobs(batch,type,since,until,target)
       SELECT ?, 'quote', max(o.published,coalesce(max(j.until),o.published)-1800), ?, o.id
       FROM official o LEFT JOIN jobs j ON j.target=o.id AND j.type='quote' AND j.done=1
       WHERE o.published<? GROUP BY o.id ORDER BY max(j.until),o.published DESC LIMIT 8`,
      id,
      until,
      since,
    ),
    q("UPDATE collector SET batch=?,phase='scan',spent=0,checked=0,issue=NULL WHERE id=1", id),
  ]);
  return id;
}

async function scanPage(db, q, job, load, available) {
  const { type, target, cursor, since, until } = job;
  const page =
    type === "quote"
      ? await load("x", "/twitter/tweet/quotes", {
          tweetId: target,
          sinceTime: since,
          untilTime: until,
          includeReplies: false,
          cursor,
        })
      : await search(queries[type], since, until, cursor, load);
  if (!Array.isArray(page.tweets) || typeof page.has_next_page !== "boolean")
    throw new Error("Malformed page");
  const more = page.has_next_page && page.tweets.length > 0;
  const next = more ? page.next_cursor : "";
  if (
    more &&
    (!next ||
      next === cursor ||
      job.pages >= 149 ||
      (await q("SELECT 1 FROM cursors WHERE job=? AND token=?", job.id, next).first()))
  )
    throw new Error("Invalid cursor");

  const now = epoch();
  const cost = 15 * Math.max(1, page.tweets.length);
  const rows = page.tweets.map((t) => normalize(t, job)).filter(Boolean);
  let bodies = 0;
  if (type === "article") {
    for (const t of page.tweets) {
      if (!t.article || t.isReply || t.isRetweet || t.isQuote || rows.some((p) => p.id === t.id))
        continue;
      if (cost + 100 * (bodies + 1) > available) throw new Error("Credit limit");
      const data = await load("x", "/twitter/article", { tweet_id: t.id });
      bodies++;
      const text = data.article?.contents?.map((block) => block.text).join("\n");
      const post = text && normalize(t, job, text);
      if (post) rows.push(post);
    }
  }
  const save = [];
  for (const p of rows) {
    if (type === "official") {
      save.push(
        q("INSERT OR REPLACE INTO official VALUES(?,?,?,?)", p.id, p.published, p.quotes, p.body),
        q(
          "INSERT OR IGNORE INTO jobs(batch,type,since,until,target) VALUES(?,'quote',?,?,?)",
          job.batch,
          p.published,
          until,
          p.id,
        ),
      );
    } else {
      save.push(
        q(upsertAuthor, p.authorId, p.handle, p.name, p.followers, now, p.avatarUrl),
        q(
          upsertPost,
          p.id,
          p.authorId,
          p.published,
          p.body,
          p.kind,
          p.quoteOf,
          p.reason,
          p.views,
          p.likes,
          p.reposts,
          p.quotes,
          p.replies,
          now,
        ),
      );
    }
  }
  const total = cost + 100 * bodies;
  if (more) save.push(q("INSERT INTO cursors VALUES(?,?)", job.id, next));
  if (bodies) save.push(q("INSERT INTO usage VALUES(?,?,?)", now, "article-body", 100 * bodies));
  await db.batch([
    ...save,
    q("INSERT INTO usage VALUES(?,?,?)", now, type, cost),
    q(
      `UPDATE jobs SET pages=pages+1,received=received+?,accepted=accepted+?,cursor=?,done=? WHERE id=?`,
      page.tweets.length,
      rows.length,
      next,
      Number(!more),
      job.id,
    ),
    q("UPDATE collector SET spent=spent+? WHERE id=1", total),
  ]);
  return { total, bodies };
}

async function scan(db, q, state, load) {
  const deadline = epoch() + 24;
  let available = Math.min(budget - state.spent, (await credits(load)) - reserve);
  for (let i = 0; i < 5 && epoch() < deadline; i++) {
    const job = await q(
      "SELECT * FROM jobs WHERE batch=? AND done=0 ORDER BY pages,id LIMIT 1",
      state.batch,
    ).first();
    if (!job) {
      await q("UPDATE collector SET phase='metrics',wake=0 WHERE id=1").run();
      return;
    }
    if (available < 300) throw new Error("Credit limit");
    const { total, bodies } = await scanPage(db, q, job, load, available);
    available -= total;
    if (bodies) break;
  }
  await q("UPDATE collector SET wake=0 WHERE id=1").run();
}

async function refresh(db, q, state, load) {
  const { results } = await q(...metricsQuery(epoch())).all();
  let spent = 0;
  let statements = [];
  if (results.length && state.spent + 300 <= budget && (await credits(load)) >= reserve + 300) {
    const updates = await metricUpdates(results, epoch(), load);
    spent = updates.cost;
    statements = updates.statements.map((args) => q(...args));
  }
  await db.batch([
    ...statements,
    q("UPDATE collector SET phase='smart',spent=spent+?,wake=0 WHERE id=1", spent),
  ]);
}

// Missing or exhausted TwitterScore must not hold back the X watermark.
async function enrich(db, q, state, load) {
  const { results } = await q(smartQuery, epoch() - 7 * day, Math.min(8, 40 - state.checked)).all();
  if (!results.length) return null;
  const quota = await limits(load);
  const delay = scoreInterval(quota);
  const allowance = quota.remaining - 40;
  let checked = 0,
    stale = 0;
  const deadline = epoch() + 24;
  for (const author of results) {
    if (author.smartChecked !== null && ++stale > 4) return null;
    if (checked >= allowance) return "TwitterScore reserve";
    if (epoch() >= deadline) return "continue";
    await wait(delay);
    const count = await smartCount(author.id, load);
    await db.batch([
      q(saveSmart, count, epoch(), author.id),
      q("UPDATE collector SET checked=checked+1 WHERE id=1"),
    ]);
    checked++;
  }
  if (stale >= 4 || checked < 8 || state.checked + checked >= 40) return null;
  return "continue";
}

function issueFor(error) {
  const message = error?.message ?? "";
  if (
    /^(x|score) (\d{3}|network error)( (quota_exceeded|api_key_invalid|api_access_deactivated|rate_limited))?$/.test(
      message,
    )
  )
    return message;
  return ["Invalid cursor", "Credit limit", "Malformed page", "No initial scan"].includes(message)
    ? message
    : "Worker failure";
}

export async function tick(
  env,
  load = (service, path, params) => request(service, path, params, env, 1),
) {
  const db = env.DB;
  const q = (sql, ...args) => (args.length ? db.prepare(sql).bind(...args) : db.prepare(sql));
  const now = epoch();
  // A conditional write claims the next short slice. Idle ticks never call a provider.
  const state = await q(
    "UPDATE collector SET wake=? WHERE id=1 AND wake<=? RETURNING *",
    now + 240,
    now,
  ).first();
  if (!state) return;
  try {
    if (state.phase === "idle") {
      state.batch = await begin(db, q, now);
      state.phase = "scan";
      state.spent = 0;
    }
    if (state.phase === "scan") return await scan(db, q, state, load);
    if (state.phase === "metrics") return await refresh(db, q, state, load);
    if (state.phase !== "smart") throw new Error("Invalid phase");
    let issue = null;
    try {
      issue = await enrich(db, q, state, load);
    } catch (error) {
      issue = "TwitterScore: " + issueFor(error);
    }
    if (issue === "continue") {
      await q("UPDATE collector SET wake=0 WHERE id=1").run();
      return;
    }
    await db.batch([
      q("UPDATE batches SET finished=? WHERE id=?", epoch(), state.batch),
      ...publishSQL.map((sql) => q(sql)),
      q(
        `UPDATE collector SET phase='idle',wake=(SELECT created+? FROM batches WHERE id=?),
         issue=? WHERE id=1`,
        interval,
        state.batch,
        issue,
      ),
    ]);
  } catch (error) {
    const message = issueFor(error);
    const pause = message === "Credit limit" || message === "Invalid cursor";
    await q(
      "UPDATE collector SET wake=?,issue=?,spent=CASE WHEN ? THEN 0 ELSE spent END WHERE id=1",
      epoch() + (pause ? interval : 600),
      message,
      Number(message === "Credit limit"),
    ).run();
    throw new Error(message);
  }
}

const worker = {
  async scheduled(_controller, env) {
    await tick(env);
  },
};
export default worker;
