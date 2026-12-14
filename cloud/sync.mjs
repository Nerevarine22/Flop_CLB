import { credits, day, epoch, limits, request, search, start } from "../scripts/providers.mjs";
import { queries, normalize } from "../scripts/filter.mjs";
import { upsertAuthor, upsertPost } from "../scripts/queries.mjs";
import {
  metricsQuery,
  scanInterval as interval,
  metricsPerCycle,
  metricsPerRequest,
  smartPerCycle,
  smartAllowance,
  metricUpdates,
  smartCount,
  smartQuery,
  saveSmart,
  scoreInterval,
} from "../scripts/refresh.mjs";
import { archiveStep, queueHistorySQL, publishSQL } from "./projection.mjs";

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
    q("INSERT INTO refresh_runs(batch) VALUES(?)", id),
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

// A cycle freezes its two short queues in D1. Only the current chunk is paid
// for, and a retry uses the same IDs until both counters and queue commit.
async function refresh(db, q, state, load) {
  const progress = await q("SELECT pending FROM refresh_runs WHERE batch=?", state.batch).first();
  const pending =
    progress.pending === null
      ? (await q(...metricsQuery(epoch(), metricsPerCycle)).all()).results
      : JSON.parse(progress.pending);
  let updates;
  let issue = null;
  let attempted = 0;
  if (pending.length) {
    try {
      const available = Math.min(budget - state.spent, (await credits(load)) - reserve);
      const count = Math.min(pending.length, metricsPerRequest, Math.floor(available / 15));
      if (count > 0) {
        updates = await metricUpdates(pending.slice(0, count), epoch(), load);
        attempted = count;
      } else issue = "Metrics credit reserve";
    } catch (error) {
      issue = "Metrics: " + issueFor(error);
    }
  }
  const rest = pending.slice(attempted);
  const more = !issue && rest.length > 0 && state.spent + updates.cost + 15 <= budget;
  await db.batch([
    ...(updates?.statements ?? []).map((args) => q(...args)),
    q(
      `UPDATE refresh_runs SET pending=?,attempts=attempts+?,matched=matched+?,issue=? WHERE batch=?`,
      JSON.stringify(more ? rest : []),
      attempted,
      updates?.matched ?? 0,
      issue,
      state.batch,
    ),
    q(
      "UPDATE collector SET phase=?,spent=spent+?,wake=0 WHERE id=1",
      more ? "metrics" : "smart",
      updates?.cost ?? 0,
    ),
  ]);
}

async function enrich(db, q, state, load) {
  const progress = await q(
    "SELECT smartPending,smartDelay FROM refresh_runs WHERE batch=?",
    state.batch,
  ).first();
  let queue, delay;
  if (progress.smartPending === null) {
    const { results } = await q(...smartQuery(epoch(), smartPerCycle)).all();
    if (!results.length) return null;
    const quota = await limits(load);
    const count = smartAllowance(quota, epoch());
    if (!count) return "TwitterScore reserve";
    queue = results.slice(0, count);
    delay = scoreInterval(quota);
    await q(
      "UPDATE refresh_runs SET smartPending=?,smartDelay=? WHERE batch=?",
      JSON.stringify(queue),
      delay,
      state.batch,
    ).run();
  } else {
    queue = JSON.parse(progress.smartPending);
    delay = progress.smartDelay;
  }
  const deadline = epoch() + 24;
  for (let i = 0; i < 8 && queue.length && epoch() < deadline; i++) {
    const author = queue[0];
    await wait(delay);
    const count = await smartCount(author.id, load);
    queue.shift();
    await db.batch([
      q(saveSmart, count, epoch(), author.id),
      q(
        `UPDATE refresh_runs SET smartPending=?,smartRepeats=smartRepeats+? WHERE batch=?`,
        JSON.stringify(queue),
        Number(author.smartChecked !== null),
        state.batch,
      ),
      q("UPDATE collector SET checked=checked+1 WHERE id=1"),
    ]);
  }
  return queue.length ? "continue" : null;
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
  if (!state) return archiveStep(db);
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
      q(
        "UPDATE refresh_runs SET smartPending='[]',issue=coalesce(?,issue) WHERE batch=?",
        issue,
        state.batch,
      ),
      q(queueHistorySQL, state.batch),
      ...publishSQL.map((sql) => q(sql)),
      q(
        `UPDATE collector SET phase='idle',wake=(SELECT created+? FROM batches WHERE id=?),
         issue=(SELECT issue FROM refresh_runs WHERE batch=?) WHERE id=1`,
        interval,
        state.batch,
        state.batch,
      ),
    ]);
    return "published";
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

// These are public, cacheable GETs. No provider credentials or personal
// data are sent. A failed warm-up must never retry a committed scan.
export async function warmSite(site, request = fetch) {
  const url = new URL(site);
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("Invalid site URL");
  for (const path of ["/api/board", "/", "/activity", "/api/version"]) {
    const response = await request(new URL(path, url.origin), {
      redirect: "error",
      signal: AbortSignal.timeout(4000),
    });
    await response.body?.cancel();
    if (!response.ok) throw new Error("Unable to warm site");
  }
}

const worker = {
  async scheduled(_controller, env) {
    const result = await tick(env);
    if (result === "published" && env.FLOP_SITE_URL) {
      await warmSite(env.FLOP_SITE_URL).catch(() => console.warn("Site warm-up failed"));
    }
  },
};
export default worker;
