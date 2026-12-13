type RankedCreator = {
  id: string;
  handle: string;
  name: string;
  avatarUrl: string | null;
  score: number | null;
  rank: number | null;
  posts: number;
  views: number | null;
  reach?: [number, number | null][];
};

const firstDay = Date.UTC(2026, 7, 18) / 86400000;
export function topCreators(ranked: RankedCreator[], through: number) {
  const scoreTotal = ranked.reduce((sum, c) => sum + (c.score ?? 0), 0);
  const lastDay = Math.floor((through - 1) / 86400);
  const span = Math.max(1, lastDay - firstDay + 1);
  const bucketDays = Math.ceil(span / 36);
  const leaders = ranked
    .filter((c) => c.rank !== null && (c.score ?? 0) > 0)
    .slice(0, 16)
    .map((c) => {
      // Sum the latest known views by publication date, without implying a view history.
      const series = Array<number>(Math.ceil(span / bucketDays)).fill(0);
      let lastPost = -Infinity;
      for (const [day, views] of c.reach ?? []) {
        if (day < firstDay || day > lastDay || views === null) continue;
        series[Math.floor((day - firstDay) / bucketDays)] += views;
        lastPost = Math.max(lastPost, day);
      }
      const age = lastDay - lastPost;
      return {
        id: c.id,
        handle: c.handle,
        name: c.name,
        avatarUrl: c.avatarUrl,
        score: c.score!,
        rank: c.rank!,
        posts: c.posts,
        views: c.views,
        share: (100 * c.score!) / scoreTotal,
        tone: age < 7 ? "cyan" : age < 30 ? "teal" : "blue",
        series: c.reach?.length ? series : [],
      };
    });
  return { leaders, bucketDays };
}
export type MosaicData = ReturnType<typeof topCreators>;
