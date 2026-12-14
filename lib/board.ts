import type { MosaicData } from "./mosaic";

export const pageSize = 20;
export const windows = { "24h": 1, "7d": 7, "30d": 30 } as const;
export type Period = keyof typeof windows | "all";
export const periods: Period[] = ["24h", "7d", "30d", "all"];
export function parsePeriod(value: string | null): Period {
  return value === "24h" || value === "7d" || value === "30d" ? value : "all";
}
export type Row = {
  id: string;
  handle: string;
  name: string;
  avatarUrl: string | null;
  posts: number;
  views: number | null;
  smartFollowers: number | null;
  score: number | null;
  rank: number | null;
};

export type Board = {
  through: number;
  total: number;
  posts: number;
  views: number;
  topScore: number;
  checked: number;
  unavailable: number;
  mosaic: MosaicData;
  rows: Row[];
};

// Compact wire format for the optional full directory. Rank is its original
// position in the sorted snapshot, before any local filtering or sorting.
export function packRow(c: Row) {
  return [
    c.id,
    c.handle,
    c.name,
    c.avatarUrl,
    c.posts,
    c.views,
    c.smartFollowers,
    c.score,
  ] as const;
}

export type Directory = Omit<Board, "rows"> & { rows: ReturnType<typeof packRow>[] };

// A historical import can add creators and posts without advancing the scan cutoff.
export type BoardVersion = Pick<Board, "through" | "total" | "posts">;
export function isCurrentBoard(candidate: BoardVersion, expected: BoardVersion) {
  return (
    candidate.through > expected.through ||
    (candidate.through === expected.through &&
      candidate.total === expected.total &&
      candidate.posts === expected.posts)
  );
}

export function unpack(data: Directory): Board {
  if (
    !Number.isSafeInteger(data.through) ||
    data.through <= 0 ||
    !Array.isArray(data.rows) ||
    data.rows.length !== data.total ||
    !Array.isArray(data.mosaic?.leaders)
  ) {
    throw new Error("Incomplete directory");
  }
  return {
    ...data,
    rows: data.rows.map(([id, handle, name, avatarUrl, posts, views, smartFollowers, score], i) => {
      if (
        typeof id !== "string" ||
        !/^[1-9]\d{0,19}$/.test(id) ||
        typeof handle !== "string" ||
        !handle ||
        typeof name !== "string" ||
        !(avatarUrl === null || typeof avatarUrl === "string") ||
        !Number.isSafeInteger(posts) ||
        posts < 0 ||
        ![views, smartFollowers, score].every((n) => n === null || Number.isFinite(n))
      ) {
        throw new Error("Invalid creator");
      }
      return {
        id,
        handle,
        name,
        avatarUrl,
        posts,
        views,
        smartFollowers,
        score,
        rank: score === null ? null : i + 1,
      };
    }),
  };
}

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
export const fmt = (n: number | null) => (n === null ? "—" : number.format(n));

export function findRanks(rows: Row[], handle: string) {
  if (!handle) return [];
  const matches = rows.filter((c) => c.handle.toLowerCase().startsWith(handle));
  const index = matches.findIndex((c) => c.handle.toLowerCase() === handle);
  if (index > 0) matches.unshift(...matches.splice(index, 1));
  return matches.slice(0, 5);
}

export type SortKey = "posts" | "views" | "smartFollowers" | "score";
export type Filters = {
  period: Period;
  q: string;
  posts: number;
  views: number;
  page: number;
  sort: SortKey;
  ascending: boolean;
};

function amount(n: string | null) {
  return n && /^\d{1,13}$/.test(n) ? Number(n) : 0;
}

export function parseFilters(search: string): Filters {
  const params = new URLSearchParams(search);
  const sort = params.get("sort");
  return {
    period: parsePeriod(params.get("period")),
    q: params.get("q") ?? "",
    posts: amount(params.get("posts")),
    views: amount(params.get("views")),
    page: Math.max(1, amount(params.get("page"))),
    sort: sort === "posts" || sort === "views" || sort === "smartFollowers" ? sort : "score",
    ascending: params.get("order") === "asc",
  };
}

export function boardHref(filters: Filters) {
  const search = new URLSearchParams();
  if (filters.period !== "all") search.set("period", filters.period);
  if (filters.q) search.set("q", filters.q);
  if (filters.posts) search.set("posts", String(filters.posts));
  if (filters.views) search.set("views", String(filters.views));
  if (filters.sort !== "score") search.set("sort", filters.sort);
  if (filters.ascending) search.set("order", "asc");
  if (filters.page > 1) search.set("page", String(filters.page));
  return search.size ? "/?" + search : "/";
}

export function selectPage(board: Board, filters: Filters) {
  const { posts, views, page: requested, sort, ascending } = filters;
  const query = filters.q.trim().replace(/^@/, "").toLowerCase();
  const filtered = !!(posts || views || query);
  const rows = filtered
    ? board.rows.filter(
        (c) =>
          c.posts >= posts &&
          (c.views ?? 0) >= views &&
          (c.handle.toLowerCase().includes(query) || c.name.toLowerCase().includes(query)),
      )
    : board.rows;
  const sorted = sort !== "score" || ascending;
  const list = sorted
    ? [...rows].sort((a, b) => {
        const left = a[sort],
          right = b[sort];
        if (left === right) return 0;
        if (left === null) return 1;
        if (right === null) return -1;
        return ascending ? left - right : right - left;
      })
    : rows;
  const matched = filtered ? rows.length : board.total;
  const pages = Math.max(1, Math.ceil(matched / pageSize));
  const page = Math.min(requested, pages);
  return {
    rows: list.slice((page - 1) * pageSize, page * pageSize),
    page,
    pages,
    matched,
    needsDirectory: board.rows.length < board.total && (filtered || sorted || requested > 1),
  };
}
