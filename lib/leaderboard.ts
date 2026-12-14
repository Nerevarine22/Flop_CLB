import { unstable_cache } from "next/cache";
import {
  isCurrentBoard,
  packRow,
  pageSize,
  type Board,
  type BoardVersion,
  type Directory,
} from "./board";
import { rankCreators, scoreBreakdown } from "./score.mjs";
import { postPreview } from "./cashtags.mjs";
import { bestPost, progress, timeline, type Reading } from "./insights";
import type { ActivitySnapshot } from "./activity";
import { topCreators } from "./mosaic";

export { fmt } from "./board";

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

async function read<T>(path: string, ttl = 600): Promise<T> {
  const res = await fetch(new URL(path, api), {
    ...(ttl ? { next: { revalidate: ttl } } : { cache: "no-store" as const }),
    signal: AbortSignal.timeout(12000),
    redirect: "error",
  });
  if (!res.ok) throw new Error("Leaderboard service unavailable (" + res.status + ")");
  return res.json();
}

// Activity and the board are published in one D1 transaction. Use the smaller
// snapshot to discover versions without repeatedly transferring the full board.
export const activity = unstable_cache(
  async () => {
    const snapshot = await read<ActivitySnapshot>("/v1/activity", 0);
    if (
      !Number.isSafeInteger(snapshot.through) ||
      snapshot.through <= 0 ||
      !snapshot.days?.length ||
      !Number.isSafeInteger(snapshot.active?.all) ||
      snapshot.active.all <= 0 ||
      !Array.isArray(snapshot.changes)
    ) {
      throw new Error("Invalid activity snapshot");
    }
    return snapshot;
  },
  ["flop-activity-v2", api],
  { revalidate: 300 },
);

const rankedSnapshot = unstable_cache(
  async (version: BoardVersion) => {
    const { rows, through } = await read<{ rows: Creator[]; through: number }>("/v1/board", 0);
    if (
      !Number.isSafeInteger(through) ||
      !rows?.length ||
      !isCurrentBoard(
        { through, total: rows.length, posts: rows.reduce((n, c) => n + c.posts, 0) },
        version,
      ) ||
      rows.some((c) => !/^[1-9]\d{0,19}$/.test(c.id) || !c.handle || typeof c.name !== "string") ||
      new Set(rows.map((c) => c.id)).size !== rows.length
    ) {
      throw new Error("Invalid leaderboard snapshot");
    }
    const all = rankCreators(rows);
    const mosaic = topCreators(all, through);
    return {
      mosaic,
      through,
      total: all.length,
      views: all.reduce((n, c) => n + (c.views ?? 0), 0),
      topScore: all[0]?.score || 1,
      posts: all.reduce((n, c) => n + c.posts, 0),
      checked: all.filter((c) => c.smartChecked !== null).length,
      unavailable: all.filter((c) => c.smartChecked !== null && c.smartFollowers === null).length,
      rows: all.map((c) => {
        delete c.reach;
        return c;
      }),
    };
  },
  ["flop-ranked-v1", api],
  { revalidate: 86400 },
);

// Warm instances also avoid deserializing the same full snapshot on every
// uncached profile request. Never retain a rejected promise.
let current: { version: BoardVersion; result: ReturnType<typeof rankedSnapshot> } | undefined;
async function ranked() {
  const { through, active, days } = await activity();
  const version = { through, total: active.all, posts: days.reduce((n, day) => n + day.posts, 0) };
  if (current && isCurrentBoard(current.version, version)) return current.result;
  const result = rankedSnapshot(version);
  current = { version, result };
  try {
    return await result;
  } catch (error) {
    if (current?.result === result) current = undefined;
    throw error;
  }
}

export async function boardPreview(): Promise<Board> {
  const { rows, ...summary } = await ranked();
  return {
    ...summary,
    rows: rows
      .slice(0, pageSize)
      .map(({ id, handle, name, avatarUrl, posts, views, smartFollowers, score, rank }) => ({
        id,
        handle,
        name,
        avatarUrl,
        posts,
        views,
        smartFollowers,
        score,
        rank,
      })),
  };
}

export async function directory(): Promise<Directory> {
  const { rows, ...summary } = await ranked();
  return { ...summary, rows: rows.map(packRow) };
}

export async function profile(id: string) {
  if (!/^[1-9]\d{0,19}$/.test(id)) return null;
  const { rows: all, through } = await ranked();
  const creator = all.find((c) => c.id === id);
  if (!creator) return null;
  const [publications, archive] = await Promise.all([
    read<Publication[]>("/v1/creators/" + id + "/posts"),
    read<Reading[]>("/v1/creators/" + id + "/history").catch(() => null),
  ]);
  const posts = publications.map((post) => ({ ...post, body: postPreview(post.body) }));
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
