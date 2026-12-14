import assert from "node:assert/strict";
import test from "node:test";
import {
  boardHref,
  findRanks,
  isCurrentBoard,
  packRow,
  pageSize,
  parseFilters,
  selectPage,
  unpack,
} from "../lib/board.ts";
import { rankCreators } from "../lib/score.mjs";

test("historical additions invalidate saved data even if the scan cutoff stays the same", () => {
  const old = { through: 100, total: 20, posts: 40 };
  assert.ok(isCurrentBoard(old, old));
  assert.ok(isCurrentBoard({ ...old, through: 101 }, old));
  assert.ok(!isCurrentBoard(old, { ...old, through: 101 }));
  assert.ok(!isCurrentBoard(old, { ...old, posts: 41 }));
  assert.ok(!isCurrentBoard(old, { ...old, total: 21 }));
});

const rows = rankCreators(
  Array.from({ length: 45 }, (_, i) => ({
    id: (988800000000000000n + BigInt(i)).toString(),
    handle: "author" + i,
    name: "Writer " + i,
    avatarUrl: null,
    followers: 200,
    smartFollowers: i % 3 ? i : null,
    posts: i + 1,
    views: i === 44 ? null : 2000 - i * 25,
    likes: 1,
    reposts: 0,
    quotes: 2,
  })),
);
const wire = {
  rows: rows.map(packRow),
  total: rows.length,
  through: 1800000000,
  mosaic: { leaders: [] },
};
const board = unpack(JSON.parse(JSON.stringify(wire)));
const page = (search, data = board) => selectPage(data, parseFilters(search));

test("directory preserves the formula's ranks, exact X IDs and unavailable scores", () => {
  assert.deepEqual(
    board.rows.map((c) => [c.id, c.rank, c.score]),
    rows.map((c) => [c.id, c.rank, c.score]),
  );
  assert.equal(board.rows.at(-1).rank, null);
  assert.throws(() => unpack({ ...wire, rows: wire.rows.slice(1) }));
  assert.throws(() => unpack({ ...wire, through: 0 }));
  assert.throws(() => unpack({ ...wire, rows: [[], ...wire.rows.slice(1)] }));
});

test("the first page needs no directory, subsequent pages retain absolute ranks", () => {
  const preview = { ...board, rows: board.rows.slice(0, pageSize) };
  assert.deepEqual(page("", preview), page(""));
  assert.equal(page("", preview).needsDirectory, false);
  for (const q of ["?page=2", "?q=author", "?posts=5", "?views=19", "?sort=posts", "?order=asc"]) {
    assert.equal(page(q, preview).needsDirectory, true);
  }
  assert.equal(page("?page=2").rows[0].rank, 21);
  assert.equal(page("?page=900").rows.length, 5);
  assert.equal(page("?q=absent").matched, 0);
  assert.equal(page("?posts=-1&views=oops&page=0").page, 1);
});

test("name and handle search, combined filters and Find My Rank operate locally", () => {
  assert.equal(page("?q=%40AUTHOR20").rows[0].handle, "author20");
  assert.equal(page("?q=writer+20&posts=21&views=1500").matched, 1);
  assert.equal(page("?q=writer+20&posts=21&views=1501").matched, 0);
  const matches = findRanks([...board.rows].reverse(), "author1");
  assert.equal(matches[0].handle, "author1");
  assert.equal(matches.length, 5);
  assert.equal(findRanks(board.rows, "").length, 0);
});

test("sorting preserves rank, puts missing counts last and round-trips in the URL", () => {
  const filters = parseFilters("?q=a%26b&posts=1&views=5&sort=smartFollowers&order=asc&page=2");
  assert.deepEqual(parseFilters(boardHref(filters).slice(1)), filters);
  assert.equal(page("?sort=posts").rows[0].handle, "author44");
  assert.equal(page("?sort=posts&order=asc").rows[0].posts, 1);
  assert.equal(page("?sort=views&order=asc&page=3").rows.at(-1).views, null);
  assert.equal(page("?order=asc&page=3").rows.at(-1).score, null);
  assert.equal(page("").rows[0].rank, 1);
  assert.equal(boardHref(parseFilters("?sort=invalid&page=-1")), "/");
});
