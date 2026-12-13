import Link from "next/link";
import {
  ArrowDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Users,
  FileText,
  Eye,
  SearchX,
} from "lucide-react";
import { leaderboard, fmt } from "@/lib/leaderboard";
import { PopUp, Tools } from "./controls";
import Avatar from "./avatar";
import Rank, { Trophy } from "./rank";

type Query = Promise<{ q?: string; page?: string; views?: string; posts?: string }>;
const amount = (s?: string) => (s && /^\d{1,13}$/.test(s) ? Number(s) : 0);
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 });

export default async function Home({ searchParams }: { searchParams: Query }) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim() : "";
  const minPosts = amount(params.posts),
    minViews = amount(params.views);
  const data = await leaderboard(q, amount(params.page), minPosts, minViews);
  const { rows, total, posts, views, topScore, checked, through, unavailable, page, pages, matched } =
    data;
  const href = (target: number) => {
    const search = new URLSearchParams();
    if (q) search.set("q", q);
    if (minPosts) search.set("posts", String(minPosts));
    if (minViews) search.set("views", String(minViews));
    if (target > 1) search.set("page", String(target));
    return search.size ? "/?" + search : "/";
  };
  const iso = through ? new Date(through * 1000).toISOString() : null;
  const lastUpdate = iso?.slice(11, 16);
  const pageList = Array.from({ length: pages }, (_, i) => i + 1).filter(
    (i) =>
      i === 1 ||
      i === pages ||
      Math.abs(i - page) <= 1 ||
      (i <= 3 && page <= 2) ||
      (i > pages - 3 && page >= pages - 1),
  );

  return (
    <main className="wrap board">
      <section className="hero">
        <div className="hero-art" aria-hidden="true" />
        <div className="sparkles" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </div>
        <div className="hero-content">
          <div className="overline">
            <Trophy /> All time <span /> Since Aug 18, 2026
          </div>
          <h1>Creator Leaderboard</h1>
          <div className="summary">
            <span>
              <Users />
              {fmt(total)} <small>Creators</small>
            </span>
            <span>
              <FileText />
              {fmt(posts)} <small>Posts</small>
            </span>
            <span title={fmt(views) + " views"}>
              <Eye />
              {compact.format(views)} <small>Views</small>
            </span>
          </div>
        </div>
      </section>
      <div className="toolbar">
        <Tools query={q} posts={minPosts} views={minViews} />
        <PopUp
          title="Data updates"
          buttonClass="last-update"
          label={
            <>
              <span className="dot" />
              {lastUpdate ? "Updated " + lastUpdate + " UTC" : "Awaiting scan"}
              <ChevronDown size={14} />
            </>
          }
        >
          <p>
            {iso
              ? "X posts scanned through " + iso.slice(0, 10) + " at " + lastUpdate + " UTC."
              : "First scan in progress."}{" "}
            Scans run every four hours. X may return partial results.
          </p>
          <h3>Post metrics</h3>
          <p>
            Each scan revisits up to 200 posts. We check recent posts more often and rotate through older
            ones. Views and interactions reflect the latest available counts.
          </p>
          <h3>Smart followers</h3>
          <p>
            {fmt(checked)} of {fmt(total)} creators checked.{" "}
            {checked < total ? "Scores are preliminary while checks continue." : ""} {fmt(unavailable)}{" "}
            unavailable. Creators without a count receive no audience bonus.
          </p>
          <p>
            We recheck active creators weekly and others every two weeks, subject to TwitterScore
            availability.
          </p>
        </PopUp>
      </div>
      <section className="panel">
        <table aria-label="Creator rankings on X">
          <thead>
            <tr>
              <th scope="col" className="rank">
                Rank
              </th>
              <th scope="col" className="person">
                Creator
              </th>
              <th scope="col" className="wide post-count">
                Posts
              </th>
              <th scope="col" className="wide">
                Views
              </th>
              <th scope="col" className="wide smart">
                Smart followers
              </th>
              <th scope="col" className="score">
                Score <ArrowDown size={14} />
              </th>
            </tr>
          </thead>
          <tbody key={[q, page, minPosts, minViews].join(":")}>
            {rows.map((c, i) => (
              <tr key={c.id} style={{ animationDelay: Math.min(i, 6) * 22 + "ms" }}>
                <td className="rank">
                  <Rank rank={c.rank} />
                </td>
                <th scope="row" className="person">
                  <Link
                    className="creator"
                    href={`/creator/${c.id}?back=${encodeURIComponent(href(page))}`}
                    prefetch={false}
                    aria-label={"@" + c.handle}
                  >
                    <Avatar src={c.avatarUrl} handle={c.handle} size={40} />
                    <span className="identity">
                      <strong dir="auto">{c.name || c.handle}</strong>
                      <span>@{c.handle}</span>
                    </span>
                  </Link>
                </th>
                <td className="wide post-count">{fmt(c.posts)}</td>
                <td className="wide">{fmt(c.views)}</td>
                <td className="wide smart">{fmt(c.smartFollowers)}</td>
                <td className="score">
                  <span className="score-value">
                    <span className="meter" aria-hidden="true">
                      <span style={{ width: (100 * (c.score ?? 0)) / topScore + "%" }} />
                    </span>
                    <strong>{fmt(c.score)}</strong>
                    <ChevronRight size={16} />
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && (
          <div className="empty" role="status">
            <SearchX />
            <p>No creators found.</p>
            <Link href="/">Clear search and filters</Link>
          </div>
        )}
        {!!rows.length && (
          <div className="pagination">
            <span>
              Showing {fmt((page - 1) * 20 + 1)}–{fmt((page - 1) * 20 + rows.length)} of {fmt(matched)}
            </span>
            <nav aria-label="Leaderboard pages">
              {page > 1 && (
                <Link href={href(page - 1)} aria-label="Previous" prefetch={false}>
                  <ChevronLeft size={18} />
                </Link>
              )}
              {pageList.map((n, i) => (
                <span key={n}>
                  {i > 0 && n - pageList[i - 1] > 1 && <span>…</span>}
                  <Link href={href(n)} prefetch={false} aria-current={page === n ? "page" : undefined}>
                    {n}
                  </Link>
                </span>
              ))}
              {page < pages && (
                <Link href={href(page + 1)} aria-label="Next" prefetch={false}>
                  <ChevronRight size={18} />
                </Link>
              )}
            </nav>
          </div>
        )}
      </section>
      <footer>
        {checked < total
          ? `Preliminary scores · ${fmt(checked)} of ${fmt(total)} creators checked`
          : "All-time creator scores"}{" "}
        · {fmt(unavailable)} Smart Follower counts unavailable
      </footer>
    </main>
  );
}
