type Count = number | null;
export type RecentPost = [
  published: number,
  views: Count,
  likes: Count,
  reposts: Count,
  quotes: Count,
];

// Keep the same missing-metric semantics as the all-time D1 aggregation.
function sum(posts: RecentPost[], index: 1 | 2 | 3 | 4) {
  let total = 0;
  for (const post of posts) {
    const n = post[index];
    if (n === null) return null;
    total += n;
  }
  return total;
}

export function inWindow<T extends { recent?: RecentPost[] }>(
  rows: T[],
  through: number,
  days: number,
) {
  const since = through - days * 86400;
  return rows.flatMap((creator) => {
    if (!Array.isArray(creator.recent)) throw new Error("Missing period data");
    const recent = creator.recent.filter(([time]) => time >= since && time < through);
    if (!recent.length) return [];
    return [
      {
        ...creator,
        recent,
        posts: recent.length,
        views: sum(recent, 1),
        likes: sum(recent, 2),
        reposts: sum(recent, 3),
        quotes: sum(recent, 4),
      },
    ];
  });
}
