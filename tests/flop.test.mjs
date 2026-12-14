import test from "node:test";
import assert from "node:assert/strict";
import { creatorScore } from "../lib/score.mjs";
import { beforeId, day, epoch, start } from "../scripts/providers.mjs";
import { normalize, reasonFor, projectId, profileImage } from "../scripts/filter.mjs";
import { openStore, batchFor, transaction } from "../scripts/storage.mjs";
import { dueMetrics, refreshMetrics } from "../scripts/metrics.mjs";

const job = { type: "original", since: start, until: start + day };
const tweet = {
  id: "2089712345678912345",
  author: { id: "1734567891234567890", userName: "user", followers: 42 },
  text: "@flop_labs testnet",
  createdAt: "Tue Aug 18 14:00:12 +0000 2026",
  isReply: false,
  isQuote: false,
  isRetweet: false,
  viewCount: 532,
  likeCount: 0,
};

test("public Entropy score, including caps and low reach penalties", () => {
  const cases = [
    [
      {
        views: 60000,
        likes: 3020,
        reposts: 50,
        quotes: 32,
        followers: 4310,
        smartFollowers: 150,
        posts: 23,
      },
      6218,
    ],
    [
      {
        views: 2800,
        likes: 542,
        reposts: 8,
        quotes: 10,
        followers: 2700,
        smartFollowers: null,
        posts: 7,
      },
      489.2,
    ],
    [
      {
        views: 5500,
        likes: 46,
        reposts: 12,
        quotes: 11,
        followers: 345,
        smartFollowers: 2,
        posts: 1,
      },
      804.1,
    ],
  ];
  for (const [stats, score] of cases) {
    assert.equal(creatorScore(stats), score);
    assert.equal(creatorScore({ ...stats, views: 0 }), null);
    assert.equal(creatorScore({ ...stats, likes: null }), null);
  }
});

test("avatars use only valid X profile image URLs with a local fallback", () => {
  const avatar = "https://pbs.twimg.com/profile_images/123/sample_normal.jpg";
  const author = { ...tweet.author, profilePicture: avatar };
  assert.equal(normalize({ ...tweet, author }, job).avatarUrl, avatar);
  assert.equal(profileImage("https://example.com/profile_images/a.jpg"), null);
  assert.equal(profileImage("https://pbs.twimg.com/profile_images/../a.jpg"), null);
  assert.equal(profileImage(null), null);
});

test("X IDs stay exact and missing metrics stay null", () => {
  const p = normalize(tweet, job);
  assert.equal(p.id, tweet.id);
  assert.equal(p.authorId, tweet.author.id);
  assert.equal(p.likes, 0);
  assert.equal(p.quotes, null);
  assert.equal(normalize({ ...tweet, id: Number(tweet.id) }, job), null);
  assert.equal(
    BigInt(beforeId(job.until)) - BigInt(beforeId(job.since)),
    BigInt(day * 1000) << 22n,
  );
});

test("filters replies, native reposts, official posts and out-of-period posts", () => {
  for (const patch of [
    { isReply: true },
    { inReplyToId: "123" },
    { isReply: null },
    { isRetweet: true },
    { retweeted_tweet: tweet },
    { text: "RT @flop_labs text" },
    { author: { id: projectId, userName: "flop_labs" } },
    { createdAt: "2026-08-17T23:59:59Z" },
    { createdAt: "2026-08-19T00:00:00Z" },
  ])
    assert.equal(normalize({ ...tweet, ...patch }, job), null);
  assert.ok(normalize({ ...tweet, createdAt: "2026-08-18T00:00:00Z" }, job));
});

test("official quotes are counted even without a mention in the commentary", () => {
  const quoted_tweet = { id: "123", author: { id: projectId, userName: "flop_labs" } };
  assert.equal(normalize({ ...tweet, text: "My analysis", quoted_tweet }, job).quoteOf, "123");
  assert.equal(normalize({ ...tweet, quoted_tweet }, job).reason, "official-quote");
  assert.equal(
    normalize(
      { ...tweet, text: "My analysis", isQuote: true },
      { ...job, type: "quote", target: "123" },
    ).kind,
    "quote",
  );
});

test("quotes of other accounts need FLOP context in either text and a valid source", () => {
  const source = { id: "456", author: { id: "444", userName: "member" }, text: "An update" };
  const q = { ...tweet, isQuote: true, quoted_tweet: source };
  const result = normalize(q, job);
  assert.equal(result.reason, "community-quote");
  assert.equal(result.kind, "quote");
  assert.equal(result.quoteOf, "456");
  const neutral = { ...q, text: "My take on this" };
  const quoted_tweet = { ...source, text: "FLOP testnet validators" };
  assert.equal(normalize({ ...neutral, quoted_tweet }, job).reason, "community-quote");
  assert.equal(normalize(neutral, job), null);
  assert.equal(
    normalize({ ...q, text: "A movie flop", quoted_tweet: { ...source, text: "testnet" } }, job),
    null,
  );
  assert.equal(normalize({ ...q, isReply: true }, job), null);
  assert.equal(normalize({ ...q, isRetweet: true }, job), null);
  assert.equal(normalize({ ...q, quoted_tweet: tweet }, job), null);
  assert.equal(normalize(q, { ...job, type: "quote", target: "123" }), null);
});

test("recognizes X articles by metadata or body, and filters unrelated keywords", () => {
  const article = {
    ...tweet,
    text: "https://t.co/xyz",
    article: { title: "Overview", preview_text: "Flop testnet" },
  };
  assert.equal(normalize(article, job).kind, "article");
  assert.equal(
    normalize({ ...article, article: {} }, job, "Full text on @flop_labs").kind,
    "article",
  );
  assert.equal(reasonFor("The movie was a flop"), null);
  assert.equal(reasonFor("More GPU FLOP/s for inference and AI agents"), null);
  assert.equal(reasonFor("$WATTS is not affiliated with Technocore or FLOP Labs."), null);
  assert.equal(reasonFor("FLOP Testnet validator"), "keyword");
  assert.equal(reasonFor("An agent that spends $FLOP"), "ticker");
  assert.equal(reasonFor("@flop_labs_other"), null);
});

test("daily windows resume until finished, then overlap by 30 minutes", () => {
  const db = openStore(":memory:");
  const when = start + day + 100;
  const first = batchFor(db, when);
  assert.equal(first.id, batchFor(db, when + 600).id);
  const windows = db.prepare("SELECT * FROM jobs WHERE type='original' ORDER BY since").all();
  assert.equal(windows[0].since, start);
  assert.equal(windows[0].until, windows[1].since);
  assert.equal(windows[1].until, when);
  db.exec("UPDATE batches SET finished=until");
  assert.equal(batchFor(db, when + 100), null);
  assert.equal(batchFor(db, when + 600).since, when - 1800);
  db.close();
});

test("founder stays excluded across handle changes, deduplication and metric updates", async () => {
  const db = openStore(":memory:");
  const past = epoch() - 4 * day;
  const post = db.prepare(
    "INSERT OR IGNORE INTO posts(id,authorId,published,body,kind,reason,views,observed) VALUES(?,?,?,'','original','mention',40,?)",
  );
  for (const id of ["983993370048630785", "123", "789"]) {
    db.prepare("INSERT INTO authors(id,handle,observed) VALUES(?,?,?)").run(id, "old", past);
    post.run(id, id, past, past);
    post.run(id, id, past, past);
  }
  db.exec("UPDATE authors SET handle='renamed'");
  assert.equal(db.prepare("SELECT count(*) n FROM posts").get().n, 3);
  assert.equal(db.prepare("SELECT count(*) n FROM ranked_posts").get().n, 2);
  assert.deepEqual(
    dueMetrics(db, epoch())
      .map((p) => p.authorId)
      .sort(),
    ["123", "789"],
  );
  await refreshMetrics(db, async () => ({
    tweets: [{ id: "123", author: { id: "123" }, viewCount: 90 }],
  }));
  assert.equal(db.prepare("SELECT sum(views) n FROM ranked_posts").get().n, 130);
  assert.throws(() =>
    transaction(db, () => {
      db.exec("UPDATE posts SET views=0");
      throw Error("rollback");
    }),
  );
  assert.equal(db.prepare("SELECT sum(views) n FROM ranked_posts").get().n, 130);
  db.close();
});
