export type Period = "7" | "30" | "90" | "all";
export type Count = number | null;
type RawDay = {
  day: number;
  newcomers: number;
  active: number;
  posts: number;
  originals: number;
  quotePosts: number;
  articles: number;
  views: Count;
  likes: Count;
  replies: Count;
  reposts: Count;
  quotes: Count;
};

type Change = { day: number; from: number; to: number; delta: number };
export type ActivitySnapshot = {
  through: number;
  active: Record<Period, number>;
  days: RawDay[];
  changes: Change[];
};
export type ActivityDay = RawDay & { interactions: Count; change?: Change };
export type Metric = "newcomers" | "active" | "posts" | "views" | "interactions";

const start = Date.UTC(2026, 7, 18) / 86400000;
export function sum(values: Count[]): Count {
  return values.reduce<Count>(
    (total, value) => (total === null || value === null ? null : total + value),
    0,
  );
}

export function periodStats(snapshot: ActivitySnapshot, range: Period) {
  // A scan's upper bound is exclusive, even at exactly midnight UTC.
  const end = Math.floor((snapshot.through - 1) / 86400);
  const first = range === "all" ? start : Math.max(start, end - Number(range) + 1);
  const data = new Map(snapshot.days.map((row) => [row.day, row]));
  const changes = new Map(snapshot.changes.map((change) => [change.day, change]));
  const days: ActivityDay[] = [];
  for (let day = first; day <= end; day++) {
    const row = data.get(day) ?? {
      day,
      newcomers: 0,
      active: 0,
      posts: 0,
      originals: 0,
      quotePosts: 0,
      articles: 0,
      views: 0,
      likes: 0,
      reposts: 0,
      replies: 0,
      quotes: 0,
    };
    days.push({
      ...row,
      interactions: sum([row.likes, row.replies, row.reposts, row.quotes]),
      change: changes.get(day),
    });
  }
  const count = (key: "newcomers" | "posts" | "originals" | "quotePosts" | "articles") =>
    days.reduce((n, d) => n + d[key], 0);
  const totals = {
    newcomers: count("newcomers"),
    active: snapshot.active[range],
    posts: count("posts"),
    views: sum(days.map((d) => d.views)),
    interactions: sum(days.map((d) => d.interactions)),
    originals: count("originals"),
    quotePosts: count("quotePosts"),
    articles: count("articles"),
  };
  return { days, totals };
}
