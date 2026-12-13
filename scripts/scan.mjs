import { setTimeout as wait } from "node:timers/promises";
import { openStore, batchFor, transaction } from "./storage.mjs";
import { epoch, credits, request, search, searchById } from "./providers.mjs";
import { queries, normalize } from "./filter.mjs";
import { refreshMetrics } from "./metrics.mjs";

const db = openStore();
const verify = process.argv.includes("--verify");
let batch;
const reserve = 12000;
const once = process.argv.includes("--initial");
const max = once ? 210000 : 6000;
const usage = db.prepare("INSERT INTO usage VALUES (?, ?, ?)");
const saveAuthor = db.prepare(`INSERT INTO authors(id, handle, name, followers, observed, avatarUrl)
  VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET handle=excluded.handle, name=excluded.name,
  avatarUrl=coalesce(excluded.avatarUrl,authors.avatarUrl),
  followers=COALESCE(excluded.followers,authors.followers), observed=excluded.observed`);
const savePost = db.prepare(`INSERT INTO posts
  (id,authorId,published,body,kind,quoteOf,reason,views,likes,reposts,quotes,replies,observed)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
    views=coalesce(excluded.views,views), likes=coalesce(excluded.likes,likes),
    reposts=coalesce(excluded.reposts,reposts), quotes=coalesce(excluded.quotes,quotes),
    replies=coalesce(excluded.replies,replies), observed=excluded.observed,
    body=CASE WHEN length(excluded.body)>length(body) THEN excluded.body ELSE body END`);
const saveOfficial = db.prepare("INSERT OR REPLACE INTO official VALUES(?,?,?,?)");
const saveJob = db.prepare(`UPDATE jobs SET pages=pages+1, received=received+?,
    accepted=accepted+?, cursor=?, done=?,issue=? WHERE id=?`);
const markCursor = db.prepare("INSERT OR IGNORE INTO cursors VALUES(?,?)");
const status = db.prepare(`SELECT type,count(*) AS jobs,sum(done) AS done,sum(pages) AS pages,
    sum(received) AS received,sum(accepted) AS accepted,count(issue) AS issues
    FROM jobs WHERE batch=? GROUP BY type`);

let budget,
  spent = 0,
  reserved = 0,
  stop = false;
let pages = 0;
async function getPage(job) {
  const { type, target, cursor, since, until } = job;
  let r;
  if (type === "archiveQuotes") {
    r = await request("x", "/twitter/tweet/quotes", { tweetId: target, cursor });
  } else if (type === "quote") {
    r = await request("x", "/twitter/tweet/quotes", {
      tweetId: target,
      sinceTime: since,
      untilTime: until,
      includeReplies: false,
      cursor,
    });
  } else if (type === "idSearch") {
    r = await searchById(queries[target], since, until, cursor);
  } else {
    r = await search(queries[type], since, until, cursor);
  }
  if (!Array.isArray(r.tweets) || typeof r.has_next_page !== "boolean")
    throw new Error("Malformed " + type + " page");
  const rows = r.tweets.map((t) => normalize(t, job)).filter(Boolean);
  // X may index a match in the article body but omit it from the preview.
  if (type === "article" || target === "article") {
    for (const t of r.tweets) {
      if (!t.article || t.isReply || t.isRetweet || t.isQuote || rows.some((p) => p.id === t.id))
        continue;
      if (spent + reserved + 100 > budget) throw new Error("Article scan budget reached");
      spent += 100;
      const data = await request("x", "/twitter/article", { tweet_id: t.id });
      usage.run(epoch(), "article-body", 100);
      const text = data.article?.contents?.map((block) => block.text).join("\n");
      const post = text && normalize(t, job, text);
      if (post) rows.push(post);
    }
  }
  const cost = 15 * Math.max(1, r.tweets.length);
  spent += cost;
  transaction(db, () => {
    const now = epoch();
    usage.run(now, type, cost);
    for (const p of rows) {
      if (type === "official") {
        saveOfficial.run(p.id, p.published, p.quotes, p.body);
      } else {
        saveAuthor.run(p.authorId, p.handle, p.name, p.followers, now, p.avatarUrl);
        savePost.run(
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
        );
      }
    }
    const more = r.has_next_page && r.tweets.length > 0;
    const token = more ? r.next_cursor : "";
    const issue =
      more && (!token || !markCursor.run(job.id, token).changes)
        ? "invalid-cursor"
        : more && job.pages >= 149
          ? "page-limit"
          : null;
    saveJob.run(r.tweets.length, rows.length, token ?? "", +!more, issue, job.id);
  });
  if (++pages % 50 === 0)
    console.log({
      pages,
      spent,
      ...db.prepare("SELECT count(*) posts,count(distinct authorId) creators FROM posts").get(),
    });
}

async function runJobs(types) {
  const jobs = db
    .prepare(
      `SELECT id FROM jobs WHERE batch=? AND type IN (SELECT value FROM json_each(?))
    AND done=0 AND issue IS NULL ORDER BY pages, since`,
    )
    .all(batch.id, JSON.stringify(types));
  const read = db.prepare("SELECT * FROM jobs WHERE id=? AND done=0 AND issue IS NULL");
  const workers = Array.from({ length: 5 }, async () => {
    while (!stop && jobs.length) {
      if (spent + reserved + 300 > budget) return;
      const { id } = jobs.shift();
      const job = read.get(id);
      if (!job) continue;
      reserved += 300;
      try {
        await getPage(job);
        if (read.get(id)) jobs.push({ id });
      } catch (err) {
        stop = true;
        throw err;
      } finally {
        reserved -= 300;
      }
      await wait(260);
    }
  });
  const results = await Promise.allSettled(workers);
  const error = results.find((x) => x.status === "rejected");
  if (error) throw error.reason;
}

async function run() {
  if (!batch) return console.log("Up to date");
  const available = await credits();
  budget = Math.min(max, available - reserve);
  console.log("Batch", batch.id, "available", available, "budget", budget);
  if (verify) {
    transaction(db, () => {
      db.prepare(
        `INSERT OR IGNORE INTO jobs(batch,type,since,until)
        SELECT batch,'mentions',since,until FROM jobs WHERE batch=1 AND type='original'`,
      ).run();
      db.prepare(
        `INSERT OR IGNORE INTO jobs(batch,type,since,until,target)
        SELECT batch,'archiveQuotes',since,until,target FROM jobs JOIN official ON target=official.id
        WHERE batch=1 AND type='quote' AND quotes>received`,
      ).run();
    });
    await runJobs(["mentions", "archiveQuotes"]);
    db.prepare(
      `INSERT OR IGNORE INTO jobs(batch,type,since,until,target)
      SELECT batch,'idSearch',since,until,type FROM jobs
      WHERE batch=1 AND done=1 AND (type='article' OR (type IN ('mentions','original') AND received=0))`,
    ).run();
    await runJobs(["idSearch"]);
    if (db.prepare("SELECT 1 FROM jobs WHERE batch=1 AND done=0").get())
      throw new Error("Verification pending");
    return;
  }
  await runJobs(["official"]);
  const total = db.prepare("SELECT count(*) official, sum(quotes) quotes FROM official").get();
  console.log({ ...total });
  if (process.argv.includes("--official")) return;
  if (batch.id === 1) {
    db.prepare(
      `INSERT OR IGNORE INTO jobs(batch,type,since,until,target)
      SELECT ?, 'quote', published, ?, id FROM official WHERE quotes IS NULL OR quotes>0`,
    ).run(batch.id, batch.until);
  } else {
    db.prepare(
      `INSERT OR IGNORE INTO jobs(batch,type,since,until)
      SELECT batch,'mentions',since,until FROM jobs WHERE batch=? AND type='original'`,
    ).run(batch.id);
    db.prepare(
      `INSERT OR IGNORE INTO jobs(batch,type,since,until,target)
      SELECT ?, 'quote', max(published,?), ?, id FROM official WHERE published>=?`,
    ).run(batch.id, batch.since, batch.until, batch.since);
    // Rotate through older FLOP posts to catch late quotes without @mentions.
    if (!db.prepare("SELECT 1 FROM jobs WHERE batch=? AND type='recentQuotes'").get(batch.id)) {
      db.prepare(
        `INSERT OR IGNORE INTO jobs(batch,type,since,until,target)
        SELECT ?, 'quote', max(o.published,coalesce(max(j.until),o.published)-1800), ?, o.id
        FROM official o LEFT JOIN jobs j ON j.target=o.id AND j.type='quote' AND j.done=1
        WHERE o.published<? GROUP BY o.id ORDER BY max(j.until),o.published DESC LIMIT 8`,
      ).run(batch.id, batch.until, batch.since);
    }
    db.prepare(
      `INSERT OR IGNORE INTO jobs(batch,type,since,until)
      VALUES (?, 'recentQuotes',?,?)`,
    ).run(batch.id, batch.since, batch.until);
  }
  await runJobs(["original", "article", "quote", "recentQuotes", "mentions"]);
  const pending = db.prepare("SELECT count(*) n FROM jobs WHERE batch=? AND done=0").get(batch.id).n;
  if (pending) throw new Error(pending + " jobs pending. Check credits and scan issues.");
  db.prepare("UPDATE batches SET finished=? WHERE id=?").run(epoch(), batch.id);
  if (spent + 300 <= budget) spent += await refreshMetrics(db);
}

const acquired = db
  .prepare(
    `INSERT INTO leases VALUES('scan',?)
  ON CONFLICT(name) DO UPDATE SET until=excluded.until WHERE until<?`,
  )
  .run(epoch() + 180, epoch());
if (!acquired.changes) throw new Error("Scan already running");
const renew = setInterval(
  () => db.prepare("UPDATE leases SET until=? WHERE name='scan'").run(epoch() + 180),
  60000,
);
try {
  batch = verify ? db.prepare("SELECT * FROM batches WHERE id=1").get() : batchFor(db, epoch());
  await run();
} finally {
  clearInterval(renew);
  db.exec("DELETE FROM leases WHERE name='scan'");
  if (batch) console.table(status.all(batch.id));
  console.log({ estimatedCredits: spent });
  db.close();
}
