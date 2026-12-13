import { rankCreators, scoreBreakdown } from "./score.mjs";
import { bestPost, progress, timeline, type Reading } from "./insights";
import type { ActivitySnapshot } from "./activity";
import { topCreators } from "./mosaic";

type Metrics = {
  views: number | null;
  likes: number | null;
  reposts: number | null;
  quotes: number | null;
};

type Creator = Metrics & {
  reach?: [number, number | null][];
  id: string;
  handle: string;
  avatarUrl: string | null;
  name: string;
  followers: number | null;
  smartFollowers: number | null;
  smartChecked: number | null;
  posts: number;
};

export type Publication = Metrics & {
  id: string;
  body: string;
  published: number;
  kind: string;
};

const api = process.env.FLOP_API_URL || "https://flop-leaderboard-api.taras-bratash.workers.dev";

async function read<T>(path: string): Promise<T> {
  const res = await fetch(new URL(path, api), {
    next: { revalidate: 120 },
    signal: AbortSignal.timeout(12000),
    redirect: "error",
  });
  if (!res.ok) throw new Error("Leaderboard service unavailable (" + res.status + ")");
  return res.json();
}

export const activity = () => read<ActivitySnapshot>("/v1/activity");

async function ranked() {
  const { rows, through } = await read<{ rows: Creator[]; through: number }>("/v1/board");
  return { all: rankCreators(rows), through };
}

export async function findRanks(query: string, pinnedId: string) {
  const { all } = await ranked();
  const matches = pinnedId
    ? all.filter((c) => c.id === pinnedId)
    : all
        .filter((c) => c.handle.toLowerCase().startsWith(query))
        .sort(
          (a, b) =>
            Number(b.handle.toLowerCase() === query) - Number(a.handle.toLowerCase() === query),
        );
  return matches
    .slice(0, 5)
    .map(({ id, handle, avatarUrl, rank, score }) => ({ id, handle, avatarUrl, rank, score }));
}

export type RankResult = Awaited<ReturnType<typeof findRanks>>[number];

export async function leaderboard(
  search: string,
  requestedPage: number,
  minPosts = 0,
  minViews = 0,
) {
  const { all, through } = await ranked();
  const query = search.replace(/^@/, "").toLowerCase();
  const matches = all.filter(
    (c) =>
      c.posts >= minPosts &&
      (c.views ?? 0) >= minViews &&
      (c.handle.toLowerCase().includes(query) || c.name.toLowerCase().includes(query)),
  );
  const pages = Math.max(1, Math.ceil(matches.length / 20));
  const page = Math.min(pages, Math.max(1, requestedPage || 1));
  return {
    mosaic: topCreators(all, through),
    rows: matches.slice((page - 1) * 20, page * 20),
    page,
    pages,
    total: all.length,
    matched: matches.length,
    views: all.reduce((n, c) => n + (c.views ?? 0), 0),
    topScore: all[0]?.score || 1,
    posts: all.reduce((n, c) => n + c.posts, 0),
    checked: all.filter((c) => c.smartChecked !== null).length,
    unavailable: all.filter((c) => c.smartChecked !== null && c.smartFollowers === null).length,
    through,
  };
}

export async function profile(id: string) {
  if (!/^[1-9]\d{0,19}$/.test(id)) return null;
  const { all, through } = await ranked();
  const creator = all.find((c) => c.id === id);
  if (!creator) return null;
  const [posts, archive] = await Promise.all([
    read<Publication[]>("/v1/creators/" + id + "/posts"),
    read<Reading[]>("/v1/creators/" + id + "/history").catch(() => null),
  ]);
  return {
    creator,
    posts,
    best: bestPost(posts),
    through,
    ...progress(creator, all),
    breakdown: scoreBreakdown(creator),
    history: archive && timeline(archive, creator, through),
  };
}

const formatter = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
export const fmt = (n: number | null) => (n === null ? "—" : formatter.format(n));
