import assert from "node:assert/strict";
import test from "node:test";
import { bestPost, handleFromInput, progress, timeline } from "../lib/insights.ts";
import { creatorScore, scoreBreakdown } from "../lib/score.mjs";

test("profile and board use identical points and engagement, missing metrics stay unknown", () => {
  const c = {
    posts: 30,
    views: 5000,
    likes: 800,
    quotes: 150,
    reposts: 50,
    followers: 500,
    smartFollowers: 60,
  };
  const d = scoreBreakdown(c);
  assert.equal(d.er, 0.2);
  assert.equal(d.volume, 1.2);
  assert.equal(d.penalty, 0.65);
  assert.equal(creatorScore(c), Math.round(d.base * d.volume * d.activity * d.penalty * 10) / 10);
  assert.equal(scoreBreakdown({ ...c, likes: null }), null);
  assert.equal(bestPost([{ views: null }]), null);
  assert.equal(bestPost([{ views: 3 }, { views: null }, { views: 5 }]).views, 5);
});

test("progress accounts for ties, achieved goals and unavailable ranks", () => {
  const all = Array.from({ length: 100 }, (_, i) => ({ score: 15.8, rank: i + 1 }));
  const { share, targets } = progress(all[10], all);
  assert.ok(Math.abs(share - 1) < 1e-8);
  assert.deepEqual(
    targets.map((t) => t.needed),
    [0.1, 0, 0],
  );
  assert.equal(progress({ score: 15.5, rank: 101 }, all).targets[0].needed, 0.4);
  assert.equal(progress({ score: null, rank: null }, all).targets[0].needed, null);
});

test("live reading replaces any overlapping archive and never invents missing days", () => {
  const c = { rank: 3, score: 10 };
  const history = [1, 9, 91, 92].map((day) => ({ ...c, score: 2, day }));
  assert.deepEqual(timeline(history, c, 92 * 86400), [history[1], { ...c, day: 91 }]);
  assert.deepEqual(timeline([], c, 86400), [{ day: 0, ...c }]);
});

test("rank lookup normalizes handles and rejects unrelated URLs", () => {
  for (const value of [
    "@Alice_x ",
    " alice_X",
    "https://x.com/Alice_x?s=20",
    "twitter.com/alice_x/",
  ]) {
    assert.equal(handleFromInput(value), "alice_x");
  }
  for (const value of ["", "@", "a b", "x.com/user/status/4", "https://example.com/user"]) {
    assert.equal(handleFromInput(value), "");
  }
});
