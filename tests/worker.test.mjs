import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tick } from "../cloud/sync.mjs";
import { archiveStep, queueHistorySQL, historySQL, schemaSQL, publishSQL } from "../cloud/projection.mjs";
import { openStore, transaction } from "../scripts/storage.mjs";
import { day, epoch, request } from "../scripts/providers.mjs";
import { metricsQuery, smartQuery, smartAllowance } from "../scripts/refresh.mjs";
import { projectId } from "../scripts/filter.mjs";

test("provider calls reject redirects without forwarding credentials", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch", async () =>
    Response.redirect("https://example.org/redirect", 302),
  );
  await assert.rejects(
    request("x", "/oapi/my/info", {}, { TWITTERAPI_IO_KEY: "test-only" }, 1),
    /x 302/,
  );
  assert.equal(fetchMock.mock.callCount(), 1);
  const [url, options] = fetchMock.mock.calls[0].arguments;
  assert.equal(url.origin, "https://api.twitterapi.io");
  assert.equal(options.redirect, "manual");
});

function fixture(t) {
  const db = openStore(":memory:");
  t.after(() => db.close());
  db.exec(schemaSQL + readFileSync(new URL("../cloud/schedule.sql", import.meta.url), "utf8"));
  const now = epoch();
  db.prepare("INSERT INTO batches VALUES(1,?,?,?,?)").run(
    now - 7200,
    now - 3200,
    now - 3200,
    now - 3100,
  );
  db.exec(publishSQL.join(";"));
  const DB = {
    prepare(sql) {
      const stmt = db.prepare(sql);
      let args = [];
      return {
        bind(...a) {
          args = a;
          return this;
        },
        first() {
          return stmt.get(...args);
        },
        run() {
          return stmt.run(...args);
        },
        all() {
          return { results: stmt.all(...args) };
        },
      };
    },
    batch(stmts) {
      return transaction(db, () => stmts.map((s) => s.run()));
    },
  };
  const row = (sql) => db.prepare(sql).get();
  const status = () => row("SELECT * FROM collector");
  return { db, DB, row, status, run: (load) => tick({ DB }, load), now };
}

test("rollover archives only the last published ranking, including ties and exact X IDs", async (t) => {
  const { db, DB } = fixture(t);
  const last = "1264138602159669248";
  const creator = { views: 400, likes: 1, quotes: 0, reposts: 0, posts: 1 };
  const snapshot = [
    { ...creator, id: last, handle: "z" },
    { ...creator, id: "2", handle: "0a" },
    { ...creator, id: "3", handle: "noStats", views: null },
  ];
  db.exec(`UPDATE board_state SET through=86400;
           INSERT INTO batches VALUES(2,5000,86400,0,null)`);
  db.prepare("INSERT INTO board_snapshot VALUES(0,?)").run(JSON.stringify(snapshot));
  db.prepare("INSERT INTO board_snapshot VALUES(1,?)").run(
    JSON.stringify([{ ...creator, id: "4", handle: "_a" }]),
  );
  assert.equal(db.prepare(queueHistorySQL).run(2).changes, 0);
  db.exec("UPDATE batches SET until=90000 WHERE id=2");
  assert.equal(db.prepare(queueHistorySQL).run(2).changes, 2);
  db.exec("DELETE FROM board_snapshot");
  await archiveStep(DB);
  assert.equal(db.prepare("SELECT count(*) AS n FROM creator_history").get().n, 0);
  await archiveStep(DB);
  await archiveStep(DB);
  assert.equal(db.prepare("SELECT count(*) AS n FROM history_queue").get().n, 0);
  assert.equal(db.prepare("SELECT count(*) AS n FROM creator_history").get().n, 3);
  assert.equal(db.prepare(historySQL).get("4").rank, 1);
  const rows = db.prepare(historySQL).all(last);
  assert.equal(rows[0].day, 0);
  assert.equal(rows[0].rank, 3);
  assert.equal(rows[0].score, 182.8);
});

function seed(db, id, published, observed, checked = observed, smart = 4) {
  db.prepare(
    "INSERT INTO authors(id,handle,observed,smartFollowers,smartChecked) VALUES(?,?,?,?,?)",
  ).run(id, "u" + id, observed, smart, checked);
  db.prepare(
    `INSERT INTO posts(id,authorId,published,body,kind,reason,views,likes,reposts,quotes,replies,observed)
    VALUES(?,?,?,'','original','mention',30,4,2,1,3,?)`,
  ).run(id, id, published, observed);
}

test("a full metrics queue keeps a share of each age group, skipping recent checks", (t) => {
  const { db, now } = fixture(t);
  for (const [i, days] of [0.8, 2.5, 5, 20, 90].entries()) {
    for (let j = 0; j < 100; j++) {
      const at = now - days * day;
      seed(db, String((i + 1) * 10000 + j), at, at);
    }
  }
  seed(db, "90000", now - 45 * day, now - 100);
  seed(db, "983993370048630785", now - 90 * day, now - 90 * day);
  const [sql, ...args] = metricsQuery(now, 300);
  const queue = db.prepare(sql).all(...args);
  assert.equal(queue.length, 200);
  assert.deepEqual(
    ["1", "2", "3", "4", "5", "9"].map((k) => queue.filter((p) => p.id.startsWith(k)).length),
    [60, 40, 50, 20, 30, 0],
  );
});

test("smart followers refresh weekly for active or missing accounts and fortnightly for other authors", (t) => {
  const { db, now } = fixture(t);
  const old = now - 30 * day;
  seed(db, "1", now - day, now, now - 8 * day);
  seed(db, "2", old, now, now - 8 * day);
  seed(db, "3", old, now, now - 15 * day);
  seed(db, "4", old, now, now - 8 * day, null);
  seed(db, "5", old, now, null, null);
  seed(db, "6", now - day, now, now - 6 * day);
  const [sql, ...args] = smartQuery(now, 40);
  assert.deepEqual(
    db
      .prepare(sql)
      .all(...args)
      .map((a) => a.id)
      .sort(),
    ["1", "3", "4", "5"],
  );
  assert.equal(smartAllowance({ remaining: 40 }, now), 0);
  assert.equal(smartAllowance({ remaining: 10000, resetAt: now + 30 * day }, now), 40);
  assert.equal(smartAllowance({ remaining: 100, resetAt: now + day }, now), 9);
});

test("multi-page refresh commits once per group and republishes metrics, author data and scores", async (t) => {
  const { db, run, status, row, now } = fixture(t);
  for (let i = 1; i <= 45; i++)
    seed(db, String(i), now - 3 * 3600, now - 3 * 3600, i <= 11 ? now - 8 * day : now);
  const groups = [],
    scored = [];
  let quotaCalls = 0;
  const load = async (service, path, params) => {
    if (path === "/oapi/my/info") return { recharge_credits: 30000 };
    if (path === "/limits") {
      quotaCalls++;
      return {
        rates: [
          { period: "month", remaining: 1000 },
          { period: "second", total: 1000 },
        ],
      };
    }
    if (service === "score") {
      scored.push(params.twitter_id);
      return { success: true, twitter_id: params.twitter_id, smart_followers_count: 9 };
    }
    if (path === "/twitter/tweets") {
      const ids = params.tweet_ids.split(",");
      groups.push(ids);
      return {
        tweets: ids
          .filter((id) => id !== "45")
          .map((id) => ({
            id,
            author: { id, followers: 700 },
            viewCount: 99,
            likeCount: 11,
            retweetCount: 5,
            replyCount: 12,
            quoteCount: 7,
          })),
      };
    }
    return { tweets: [], has_next_page: false };
  };
  for (let i = 0; i < 12; i++) {
    await run(load);
    if (status().phase === "idle") break;
  }
  assert.equal(status().phase, "idle");
  assert.equal(status().checked, 11);
  assert.equal(quotaCalls, 1);
  assert.equal(new Set(scored).size, 11);
  assert.deepEqual(
    groups.map((g) => g.length),
    [20, 20, 5],
  );
  assert.equal(new Set(groups.flat()).size, 45);
  assert.equal(row("SELECT matched FROM refresh_runs").matched, 44);
  assert.equal(row("SELECT smartRepeats FROM refresh_runs").smartRepeats, 11);
  assert.equal(row("SELECT views FROM posts WHERE id='45'").views, 30);
  const updated = row("SELECT * FROM posts WHERE id='1'");
  assert.deepEqual(
    [updated.views, updated.likes, updated.reposts, updated.quotes, updated.replies],
    [99, 11, 5, 7, 12],
  );
  const author = JSON.parse(row("SELECT payload FROM board_snapshot").payload).find((a) => a.id === "1");
  assert.deepEqual([author.smartFollowers, author.followers, author.views], [9, 700, 99]);
  assert.equal(row("SELECT views FROM view_samples").views, 44 * 99 + 30);
});

test("optional refresh outages keep previous readings and allow a new board to publish", async (t) => {
  const { db, run, status, row, now } = fixture(t);
  seed(db, "10", now - 3 * 3600, now - 3 * 3600, now - 10 * day);
  const load = async (service, path) => {
    if (path === "/oapi/my/info") return { recharge_credits: 50000 };
    if (path === "/twitter/tweets") throw new Error("x 503");
    if (service === "score" && path === "/limits")
      return {
        rates: [
          { period: "month", remaining: 45 },
          { period: "second", total: 100 },
        ],
      };
    if (service === "score") return null;
    return { tweets: [], has_next_page: false };
  };
  for (let i = 0; i < 8; i++) {
    await run(load);
    if (status().phase === "idle") break;
  }
  assert.equal(status().issue, "Metrics: x 503");
  assert.equal(status().phase, "idle");
  assert.ok(row("SELECT through FROM board_state").through >= now);
  assert.equal(row("SELECT refreshed FROM posts").refreshed, null);
  const author = JSON.parse(row("SELECT payload FROM board_snapshot").payload)[0];
  assert.deepEqual([author.smartFollowers, author.views], [4, 30]);
});

test("D1 publishes a complete scan, excludes the founder and sleeps for four hours", async (t) => {
  const { row, status, run, now } = fixture(t);
  const post = {
    id: "300",
    author: { id: "400", userName: "alice" },
    text: "@flop_labs",
    createdAt: new Date((now - 60) * 1000).toISOString(),
    isReply: false,
    viewCount: 22,
  };
  const calls = [];
  const load = async (service, path, params) => {
    calls.push(path);
    if (path === "/oapi/my/info") return { recharge_credits: 15000 };
    if (path === "/limits")
      return {
        rates: [
          { period: "month", remaining: 45 },
          { period: "second", total: 100 },
        ],
      };
    if (service === "score")
      return { success: true, twitter_id: params.twitter_id, smart_followers_count: 11 };
    const tweets = path.endsWith("quotes")
      ? [{ ...post, id: "301", text: "quote" }]
      : params.query.startsWith("from:")
        ? [{ ...post, id: "100", author: { id: projectId, userName: "flop_labs" } }]
        : [post, { ...post, id: "302", author: { id: "983993370048630785", userName: "founder" } }];
    return { tweets, has_next_page: false };
  };
  await Promise.all([run(load), run(load)]);
  assert.equal(row("SELECT count(*) n FROM batches").n, 2);
  assert.equal(row("SELECT through FROM board_state").through, now - 3200);
  for (let i = 0; i < 8 && status().phase !== "idle"; i++) await run(load);
  assert.equal(status().phase, "idle");
  assert.equal(status().issue, null);
  assert.equal(status().wake, row("SELECT created FROM batches WHERE id=2").created + 14400);
  assert.equal(row("SELECT count(*) n FROM jobs WHERE done=0").n, 0);
  const board = JSON.parse(row("SELECT payload FROM board_snapshot").payload);
  assert.equal(board.length, 1);
  assert.equal(board[0].posts, 2);
    assert.deepEqual(board[0].recent, Array(2).fill([now - 60, 22, null, null, null]));
  assert.equal(board[0].smartFollowers, 11);
  assert.ok(row("SELECT through FROM board_state").through >= now);
  const count = calls.length;
  await run(load);
  assert.equal(calls.length, count);
});

test("low balance defers the unfinished scan without changing published data", async (t) => {
  const { run, status, row, now } = fixture(t);
  await assert.rejects(
    run(async () => ({ recharge_credits: 12000 })),
    /Credit limit/,
  );
  assert.ok(status().wake >= now + 14400);
  assert.equal(status().phase, "scan");
  assert.equal(row("SELECT through FROM board_state").through, now - 3200);
  assert.equal(row("SELECT finished FROM batches WHERE id=2").finished, null);
});

test("a failed page resumes from its cursor and exhausted TwitterScore does not block publishing", async (t) => {
  const { db, row, run, now, status } = fixture(t);
  const post = {
    id: "500",
    author: { id: "510", userName: "bob" },
    text: "FLOP testnet",
    createdAt: new Date((now - 90) * 1000).toISOString(),
    isReply: false,
  };
  let failed = false;
  const visited = [];
  const load = async (service, path, params) => {
    if (path === "/oapi/my/info") return { recharge_credits: 20000 };
    if (path === "/limits")
      return {
        rates: [
          { period: "month", remaining: 40 },
          { period: "minute", total: 60 },
        ],
      };
    assert.equal(service, "x");
    if (!params.query.startsWith("@flop_labs")) return { tweets: [], has_next_page: false };
    visited.push(params.cursor);
    if (!params.cursor) return { tweets: [post], has_next_page: true, next_cursor: "page2" };
    if (!failed) {
      failed = true;
      throw new Error("x 429");
    }
    return { tweets: [{ ...post, id: "501" }], has_next_page: false };
  };
  await run(load);
  await assert.rejects(run(load), /x 429/);
  assert.equal(status().issue, "x 429");
  assert.equal(row("SELECT through FROM board_state").through, now - 3200);
  await run(load);
  assert.deepEqual(visited, ["", "page2"]);
  db.exec("UPDATE collector SET wake=0");
  for (let i = 0; i < 8 && status().phase !== "idle"; i++) await run(load);
  assert.deepEqual(visited, ["", "page2", "page2"]);
  assert.equal(status().phase, "idle");
  assert.equal(status().issue, "TwitterScore reserve");
  assert.equal(row("SELECT count(*) n FROM batches").n, 2);
  const [creator] = JSON.parse(row("SELECT payload FROM board_snapshot").payload);
  assert.equal(creator.posts, 2);
  assert.equal(creator.smartFollowers, null);
});
