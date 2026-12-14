import assert from "node:assert/strict";
import test from "node:test";
import { boardHref, parseFilters, unpack } from "../lib/board.ts";
import { topCreators } from "../lib/mosaic.ts";
import { inWindow } from "../lib/periods.ts";
import { creatorScore, rankCreators } from "../lib/score.mjs";

const day = 86400;
const end = Date.parse("2026-12-14T13:21:08Z") / 1000;
const active = {
  id: "1",
  handle: "one",
  posts: 20,
  views: 123456,
  followers: 900,
  smartFollowers: 15,
  recent: [
    [end - 30 * day, 500, 20, 1, 2],
    [end - 7 * day, 400, 3, 1, 1],
    [end - day - 1, 300, 8, 3, 0],
    [end - day, 200, 4, 1, 2],
    [end - 1, 100, 2, 1, 1],
    [end, 1000, 3, 1, 1],
  ],
};

test("rolling windows use exact publication seconds and recompute the score from summed metrics", () => {
  const rows = [active, { ...active, id: "2", recent: [] }];
  const [c] = rankCreators(inWindow(rows, end, 1));
  assert.equal(c.posts, 2);
  assert.equal(
    c.score,
    creatorScore({ ...active, posts: 2, views: 300, likes: 6, reposts: 2, quotes: 3 }),
  );
  assert.equal(inWindow(rows, end, 7)[0].views, 1000);
  assert.equal(inWindow(rows, end, 30)[0].views, 1500);
  assert.equal(inWindow(rows, end, 30).length, 1);
  assert.equal(active.views, 123456);
  assert.equal(active.recent.length, 6);
});

test("window sparklines use hourly, six-hour and daily intervals from each cutoff", () => {
  for (const [days, length, sum] of [
    [1, 24, 300],
    [7, 28, 1000],
    [30, 30, 1500],
  ]) {
    const rows = rankCreators(inWindow([active], end, days));
    const [leader] = topCreators(rows, end, days).leaders;
    assert.equal(leader.share, 100);
    assert.equal(leader.series.length, length);
    assert.equal(
      leader.series.reduce((a, b) => a + b),
      sum,
    );
    // A daily bucket also includes the post exactly 24 hours before the cutoff.
    assert.equal(leader.series.at(-1), days === 30 ? 300 : 100);
  }
});

test("empty windows and incomplete metrics do not fabricate ranked creators", () => {
  const incomplete = { ...active, recent: [[end - 5, 900, null, 1, 2]] };
  assert.equal(rankCreators(inWindow([incomplete], end, 1))[0].rank, null);
  assert.equal(inWindow([{ recent: [] }], end, 1).length, 0);
  assert.deepEqual(unpack({ through: end, total: 0, rows: [], mosaic: { leaders: [] } }).rows, []);
  assert.throws(() => inWindow([{}], end, 1));
});

test("periods survive search, pagination, sort and return links", () => {
  for (const period of ["24h", "7d", "30d", "all"]) {
    const filters = parseFilters("?period=" + period + "&q=a&sort=views&posts=4&page=2");
    assert.equal(filters.period, period);
    assert.deepEqual(parseFilters(boardHref(filters).slice(1)), filters);
  }
  assert.equal(boardHref(parseFilters("?period=wrong")), "/");
});
