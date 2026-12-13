import test from "node:test";
import assert from "node:assert/strict";
import { openStore, transaction } from "../scripts/storage.mjs";
import { day, start } from "../scripts/providers.mjs";
import { schemaSQL, publishSQL } from "../cloud/projection.mjs";
import { periodStats } from "../lib/activity.ts";

function fixture(t) {
  const db = openStore(":memory:");
  t.after(() => db.close());
  db.exec(schemaSQL);
  const add = (id, author, at, kind = "original", views = 1) => {
    db.prepare("INSERT OR IGNORE INTO authors(id,handle,observed) VALUES(?,?,?)").run(
      author,
      author,
      at,
    );
    db.prepare(
      `INSERT INTO posts(id,authorId,published,kind,body,reason,views,likes,quotes,reposts,replies,observed)
   VALUES (?,?,?,?,'post','mention',?,1,2,3,4,?)`,
    ).run(id, author, at, kind, views, at);
  };
  const publish = (through, finished = through) => {
    transaction(db, () => {
      db.prepare("INSERT INTO batches(since,until,created,finished) VALUES(?,?,?,?)").run(
        start,
        through,
        through,
        finished,
      );
      db.exec(publishSQL.join(";"));
    });
    return JSON.parse(db.prepare("SELECT payload FROM activity_snapshot").get().payload);
  };
  return { db, add, publish };
}

test("the board publishes compact reach series in the same snapshot as the totals", (t) => {
  const { db, add, publish } = fixture(t);
  add("1", "a", start, "original", 500);
  add("2", "a", start + day, "quote", 333);
  add("3", "983993370048630785", start, "article", 999);
  publish(start + 2 * day);
  const rows = JSON.parse(db.prepare("SELECT payload FROM board_snapshot").get().payload);
  assert.equal(rows.length, 1);
  assert.deepEqual(
    rows[0].reach.sort((a, b) => a[0] - b[0]),
    [
      [start / day, 500],
      [start / day + 1, 333],
    ],
  );
  assert.equal(rows[0].views, 833);
});

test("daily activity counts first posts once, excludes the founder and deduplicates across days", (t) => {
  const { add, publish } = fixture(t);
  add("1", "a", start);
  add("2", "a", start, "quote");
  add("3", "983993370048630785", start, "original", 999);
  add("4", "b", start + day * 4, "article");
  add("5", "b", start + day * 4 + 1);
  add("6", "b", start + day * 9);
  const snapshot = publish(start + day * 10);
  assert.equal(snapshot.active.all, 2);
  const all = periodStats(snapshot, "all");
  assert.equal(all.days.length, 10);
  assert.equal(all.days[0].newcomers, 1);
  assert.equal(all.days[0].active, 1);
  assert.equal(all.days[1].posts, 0);
  assert.equal(all.days[1].views, 0);
  assert.deepEqual(all.totals, {
    newcomers: 2,
    active: 2,
    posts: 5,
    originals: 3,
    quotePosts: 1,
    articles: 1,
    views: 5,
    interactions: 50,
  });
  const week = periodStats(snapshot, "7");
  assert.equal(week.totals.active, 1);
  assert.equal(
    week.days.reduce((sum, d) => sum + d.active, 0),
    2,
  );
  assert.equal(week.totals.newcomers, 1);
  assert.equal(week.days[6].newcomers, 0);
});

test("day-end view readings compare only adjacent days and support count corrections", (t) => {
  const { db, add, publish } = fixture(t);
  add("1", "a", start, "original", 1200);
  assert.deepEqual(publish(start + 60).changes, []);
  db.exec("UPDATE posts SET views=1205");
  const second = publish(start + 120);
  assert.deepEqual(second.changes, [{ day: start / day, from: start + 60, to: start + 120, delta: 5 }]);
  db.exec("UPDATE posts SET views=1195");
  const next = publish(start + day + 60);
  assert.equal(next.changes.at(-1).delta, -10);
  db.exec("UPDATE posts SET views=1300");
  const gap = publish(start + 3 * day + 60);
  assert.equal(gap.changes.length, 2);
  db.exec("UPDATE posts SET views=1350");
  const after = periodStats(publish(start + 3 * day + 90), "all");
  assert.equal(after.days[2].change, undefined);
  assert.equal(after.days[3].change.delta, 50);
  assert.equal(after.days[3].views, 0);
  assert.equal(after.days[0].views, 1350);
});

test("missing counters stay unknown and unpublished rows do not leak into the public snapshot", (t) => {
  const { db, add, publish } = fixture(t);
  add("1", "a", start, "original", null);
  const snap = publish(start + 300);
  assert.equal(periodStats(snap, "30").totals.views, null);
  assert.equal(db.prepare("SELECT count(*) n FROM view_samples").get().n, 0);
  add("2", "b", start + 320);
  assert.deepEqual(JSON.parse(db.prepare("SELECT payload FROM activity_snapshot").get().payload), snap);
});
