import type { RecentPost } from "./periods";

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
  recent?: RecentPost[];
};

const firstDay = Date.UTC(2026, 7, 18) / 86400000;
export function topCreators(ranked: RankedCreator[], through: number, days?: number) {
  const scoreTotal = ranked.reduce((sum, c) => sum + (c.score ?? 0), 0);
  const lastDay = Math.floor((through - 1) / 86400);
  const span = days ?? Math.max(1, lastDay - firstDay + 1);
  const bucketDays = days === 1 ? 1 / 24 : days === 7 ? 1 / 4 : Math.ceil(span / 36);
  const start = days ? through - days * 86400 : firstDay * 86400;
  const leaders = ranked
    .filter((c) => c.rank !== null && (c.score ?? 0) > 0)
    .slice(0, 16)
    .map((c) => {
      // Sum the latest known views by publication date, without implying a view history.
      const series = Array<number>(Math.ceil(span / bucketDays)).fill(0);
      let lastPost = -Infinity;
      const points = days
        ? c.recent
        : c.reach?.map(([day, views]) => [day * 86400, views] as const);
      for (const [time, views] of points ?? []) {
        if (time < start || time >= through || views === null) continue;
        series[Math.floor((time - start) / (bucketDays * 86400))] += views;
        lastPost = Math.max(lastPost, time);
      }
      const age = days ? (through - 1 - lastPost) / 86400 : lastDay - lastPost / 86400;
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
        series: points?.length ? series : [],
      };
    });
  return { leaders, bucketDays };
}
export type MosaicData = ReturnType<typeof topCreators>;
