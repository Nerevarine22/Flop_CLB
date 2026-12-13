type Standing = { rank: number | null; score: number | null };
export type Reading = { day: number; rank: number; score: number };

export function progress(creator: Standing, all: Standing[]) {
  const { score, rank } = creator;
  const total = all.reduce((sum, c) => sum + (c.score ?? 0), 0);
  const share = score !== null && total > 0 ? (100 * score) / total : null;
  const targets = [10, 50, 100].map((place) => {
    const cutoff = all[place - 1]?.score ?? null;
    const reached = rank !== null && rank <= place;
    // Scores use tenths. Beating the cutoff avoids relying on tie breakers.
    const needed = reached
      ? 0
      : cutoff === null || score === null
        ? null
        : (Math.round(cutoff * 10) - Math.round(score * 10) + 1) / 10;
    return { place, cutoff, reached, needed };
  });
  return { share, targets };
}

export function timeline(archive: Reading[], creator: Standing, through: number) {
  const day = Math.floor((through - 1) / 86400);
  const readings = archive.filter((r) => r.day < day && r.day > day - 90);
  const { rank, score } = creator;
  if (rank !== null && score !== null) readings.push({ day, rank, score });
  return readings;
}

export function bestPost<T extends { views: number | null }>(posts: T[]) {
  return posts.reduce<T | null>(
    (best, post) => (post.views !== null && post.views > (best?.views ?? -1) ? post : best),
    null,
  );
}

export function handleFromInput(value: string) {
  const match =
    /^(?:(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/)?@?([a-z0-9_]{1,15})\/?(?:[?#].*)?$/i.exec(
      value.trim(),
    );
  return match?.[1].toLowerCase() ?? "";
}
