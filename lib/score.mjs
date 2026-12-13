// Public Entropy leaderboard math, commit 0dcdee7. Applied once per X user ID.
const unit = (n) => Math.min(1, Math.max(0, n));
const count = (n) => Number.isSafeInteger(n) && n >= 0;

export function scoreBreakdown({ views, posts, likes, reposts, quotes, followers, smartFollowers }) {
  if (!views || ![views, posts, likes, reposts, quotes].every(count)) return null;

  const scale = unit(views / 20_000);
  const er = (likes + reposts + quotes) / views;
  const reach = Math.sqrt(views) * 10;
  const quality = count(smartFollowers) ? unit(Math.log10(smartFollowers + 1) / 3) : 0;
  const audience = Math.min(reach * 0.35, 540) * quality;
  const reactions = likes + 3 * reposts + (4 + 2 * scale) * quotes;
  const engagement = 0.7 * Math.min(reactions, views * (0.01 + scale * 0.04)) * scale ** 1.5;
  const efficiency = count(followers)
    ? 120 * Math.min(2, Math.log1p(views / Math.max(1, followers))) * scale
    : 0;

  const volume = 1 + 0.01 * Math.min(20, posts);
  const activity = 0.9 + 2 * Math.min(0.05, er);
  const penalty = 1 - 0.35 * unit((er - 0.1) / 0.1) * unit((views - 1000) / 4000);
  const base = reach + audience + engagement + efficiency;
  const score = Math.round(base * volume * activity * penalty * 10) / 10;
  return { reach, audience, engagement, efficiency, base, volume, activity, penalty, er, score };
}

export function creatorScore(creator) {
  return scoreBreakdown(creator)?.score ?? null;
}

// Both the live board and the daily archive must resolve ties identically.
/**
 * @template {{ handle: string, views: number | null }} T
 * @param {T[]} rows
 */
export function rankCreators(rows) {
  return rows
    .map((c) => ({ ...c, score: creatorScore(c) }))
    .sort(
      (a, b) =>
        (b.score ?? -1) - (a.score ?? -1) ||
        (b.views ?? -1) - (a.views ?? -1) ||
        a.handle.localeCompare(b.handle, "en-US"),
    )
    .map((c, i) => ({ ...c, rank: c.score === null ? null : i + 1 }));
}
