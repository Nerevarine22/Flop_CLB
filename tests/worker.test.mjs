import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tick } from "../cloud/sync.mjs";
import { schemaSQL, publishSQL } from "../cloud/projection.mjs";
import { openStore, transaction } from "../scripts/storage.mjs";
import { epoch, request } from "../scripts/providers.mjs";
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
  return { db, row, status, run: (load) => tick({ DB }, load), now };
}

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
