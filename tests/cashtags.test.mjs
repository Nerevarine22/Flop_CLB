import assert from "node:assert/strict";
import test from "node:test";
import { postPreview, formatCashtags } from "../lib/cashtags.mjs";
import { postsSQL } from "../cloud/projection.mjs";
import { openStore } from "../scripts/storage.mjs";
import { normalize } from "../scripts/filter.mjs";

const flop = "solana:HwCG1Jr6RbAVsKX1qTaH6JtFYGeE6zaLd13W44YGpump";
const floppy = "solana:CXXpHyiwAzuwwxD9aGJCA3L6gjjJ4wMXoGYYjczKpump";
const usdt = "ethereum:0xdac17f958d2ee523a2206206994597c13d831ec7";

test("archived smart tags use each token's X ticker in the same post", () => {
  const text =
    "🪂  How to Prepare for the Flop Testnet\n\n@flop_labs's public 90-day testnet is coming soon, with ";
  assert.equal(postPreview(text + flop + " allocations"), text + "$FLOP allocations");
  const mixed = postPreview(`（${flop}） ${floppy}, ${usdt} + $${flop}.`);
  assert.equal(mixed, "（$FLOP） $FLOPPY, $USDT + $FLOP.");
  assert.equal(postPreview(mixed), mixed);
});

test("X native currency tags can be mixed with contract tokens and plain text", () => {
  assert.equal(
    postPreview(`bitcoin:native : 60485 ${usdt}\nethereum:native`),
    "$BTC : 60485 $USDT\n$ETH",
  );
  assert.equal(
    postPreview("url https://example.org/bitcoin:native and unknown:native"),
    "url https://example.org/bitcoin:native and unknown:native",
  );
});

test("bare addresses, URL parameters, DIDs and unknown IDs stay intact", () => {
  const original = [
    "$FLOP",
    flop.slice(7),
    usdt.slice(9),
    "https://example.org/?asset=" + flop,
    "did:key:z6MkuhFwWcqYJzA4U33MB91Jhyo89nff9P2xp",
    flop + "X",
    flop.toLowerCase(),
  ].join(" ");
  assert.equal(postPreview(original), original);
  assert.equal(
    formatCashtags(original, [null, { tag: { info: { info: { ticker: "X" } } } }]),
    original,
  );
});

test("both scanners can use a new tag's metadata without changing what qualifies", () => {
  const id = "base:0x" + "a".repeat(40);
  const tag = { text: id, tag: { rest_id: id, info: { info: { ticker: "$New" } } } };
  const tweet = {
    id: "123",
    author: { id: "42", userName: "creator" },
    isReply: false,
    createdAt: "2026-11-12T12:00:00Z",
    text: "@flop_labs " + id,
    entities: { smarttags: [tag] },
  };
  const job = { type: "original", since: 0, until: 1800000000 };
  const post = normalize(tweet, job);
  assert.equal(post.body, "@flop_labs $New");
  assert.equal(post.reason, "mention");
  assert.equal(normalize({ ...tweet, text: id }, job), null);
  assert.equal(formatCashtags(id, [{ ...tag, text: "other" }]), id);
  assert.equal(
    formatCashtags(id, [{ tag: { rest_id: id, info: { info: { ticker: "<bad>" } } } }]),
    id,
  );
});

test("preview boundaries respect Unicode and do not expose a later partial tag", (t) => {
  const db = openStore(":memory:");
  t.after(() => db.close());
  db.prepare("INSERT INTO authors(id,handle,observed) VALUES('1','creator',1)").run();
  const prefix = "🪂".repeat(490) + " ";
  db.prepare(
    `INSERT INTO posts(id,authorId,published,body,kind,reason,observed)
    VALUES('2','1',1,?,'original','mention',1)`,
  ).run(prefix + flop + " allocations");
  const [row] = db.prepare(postsSQL).all("1");
  assert.equal(postPreview(row.body), prefix + "$FLOP");
  assert.equal(postPreview("x".repeat(497) + " " + flop), "x".repeat(497));
  assert.equal(postPreview("🪂".repeat(501)), "🪂".repeat(500));
  const first = (flop + " ").repeat(3) + "a".repeat(350) + " ";
  assert.equal(postPreview(first + flop.slice(0, 20)), "$FLOP ".repeat(3) + "a".repeat(350));
});
