import test from "node:test";
import assert from "node:assert/strict";
import { topCreators } from "../lib/mosaic.ts";
import { start, day } from "../scripts/providers.mjs";

test("creator tiles use the global score denominator and keep the ranked order", () => {
  const rows = Array.from({ length: 20 }, (_, i) => ({ id: String(i), score: 20 - i, rank: i + 1 }));
  const map = topCreators([...rows, { id: "missing", score: null, rank: null }], start + day);
  assert.deepEqual(
    map.leaders.map((t) => t.id),
    rows.slice(0, 16).map((r) => r.id),
  );
  assert.equal(map.leaders[0].share, 2000 / 210);
  assert.equal(map.leaders[15].share, 500 / 210);
  assert.deepEqual(topCreators([{ score: null, rank: null }], start + day).leaders, []);
});

test("sparklines total views in UTC publication intervals, including quiet periods", () => {
  const d = start / day;
  const ranked = [
    {
      score: 90,
      rank: 1,
      reach: [
        [d + 117, 11],
        [d, 25],
        [d + 3, 40],
        [d + 4, 15],
      ],
    },
    { score: 9, rank: 2, reach: [[d + 88, 100]] },
    { score: 1, rank: 3, reach: [[d + 87, 105]] },
  ];
  const { leaders, bucketDays } = topCreators(ranked, start + 118 * day);
  assert.equal(bucketDays, 4);
  const first = leaders[0].series;
  assert.equal(first.length, 30);
  assert.deepEqual(first.slice(0, 3), [65, 15, 0]);
  assert.equal(first[29], 11);
  assert.equal(
    first.reduce((a, b) => a + b, 0),
    91,
  );
  assert.deepEqual(leaders[1].series.filter(Boolean), [100]);
  assert.deepEqual(
    leaders.map((t) => t.tone),
    ["cyan", "teal", "blue"],
  );
});
