"use client";

import { useState, type CSSProperties, type MouseEvent } from "react";
import {
  boardHref,
  fmt,
  pageSize,
  parseFilters,
  periods,
  selectPage,
  type Board,
  type Period,
  type SortKey,
} from "@/lib/board";
import { useDirectory } from "./use-directory";
import { usePublication } from "./use-publication";
import { readLive } from "@/lib/publication";
import { navigate, useQuery } from "./navigation";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Users,
  FileText,
  Eye,
  SearchX,
} from "lucide-react";
import { PopUp, Tools } from "./controls";
import Avatar from "./avatar";
import Rank from "./rank";
import CreatorMap from "./creator-map";
import ActionRow from "./action-row";
import { FindRank, PinnedRank, usePin } from "./my-rank";

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 });
const columns = [
  ["posts", "Posts", "wide post-count"],
  ["views", "Impressions", "wide"],
  ["smartFollowers", "Smart followers", "wide smart"],
  ["score", "Score", "score"],
] as const;

function changePage(event: MouseEvent<HTMLAnchorElement>) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)
    return;
  event.preventDefault();
  navigate(event.currentTarget.getAttribute("href")!, true);
  document.querySelector(".board .toolbar")?.scrollIntoView({ block: "start" });
}

async function loadPreviews() {
  const boards = await readLive<Record<Period, Board>>("/api/live/preview");
  const through = boards.all.through;
  if (periods.some((period) => boards[period].through !== through)) {
    throw new Error("Mismatched leaderboard periods");
  }
  return { through, boards };
}

export default function Leaderboard({ initial: serverBoards }: { initial: Record<Period, Board> }) {
  const { boards } = usePublication(
    { through: serverBoards.all.through, boards: serverBoards },
    loadPreviews,
  );
  const filters = parseFilters(useQuery());
  const { period, q, posts: minPosts, views: minViews, sort, ascending } = filters;
  const initial = boards[period];
  const pinned = usePin();
  const [find, setFind] = useState(false);
  const preview = selectPage(initial, filters);
  const pinInPreview = !!pinned && initial.rows.some((c) => c.id === pinned);
  const { data, directory, retry } = useDirectory(
    period,
    initial,
    preview.needsDirectory || (!!pinned && !pinInPreview) || find,
  );
  const { total, posts, views, topScore, checked, through, unavailable } = data;
  const result = data === initial ? preview : selectPage(data, filters);
  const { page, pages, matched, needsDirectory } = result;
  const rows = needsDirectory ? [] : result.rows;
  const href = (target: number) => boardHref({ ...filters, page: target });
  const back = href(needsDirectory ? filters.page : page);
  function sortBy(key: SortKey) {
    navigate(boardHref({ ...filters, sort: key, ascending: sort === key && !ascending, page: 1 }));
  }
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
      <div className="board-heading">
        <div className="board-title">
          <h1>Creator Leaderboard</h1>
          <div
            role="group"
            aria-label="Leaderboard period"
            className="board-period"
            style={{ "--selected": periods.indexOf(period) } as CSSProperties}
          >
            {periods.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={period === value}
                onClick={() => {
                  if (value !== period)
                    navigate(boardHref({ ...filters, period: value, page: 1 }), true);
                }}
              >
                {value === "all" ? "All time" : value}
              </button>
            ))}
          </div>
        </div>
        <div className="summary" aria-live="polite" aria-atomic="true">
          <span>
            <Users />
            {fmt(total)} <small>Creators</small>
          </span>
          <span>
            <FileText />
            {fmt(posts)} <small>Posts</small>
          </span>
          <span title={fmt(views) + " impressions"}>
            <Eye />
            {compact.format(views)} <small>Impressions</small>
          </span>
        </div>
      </div>
      <CreatorMap map={data.mosaic} back={back} period={period} through={through} />
      <div className="toolbar">
        <Tools
          filters={filters}
          apply={(next) => navigate(boardHref({ ...filters, ...next, page: 1 }))}
        />
        <FindRank
          back={back}
          rows={directory}
          load={() => {
            setFind(true);
            if (directory === null) retry();
          }}
        />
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
            The selected period ends at the scan time. Only posts published during that period
            contribute to the ranking. Each scan revisits up to 200 posts. We check recent posts
            more often and rotate through older ones. Impressions and interactions reflect the
            latest available counts.
          </p>
          <h3>Smart followers</h3>
          <p>
            {fmt(checked)} of {fmt(total)} creators checked.{" "}
            {checked < total ? "Scores are preliminary while checks continue." : ""}{" "}
            {fmt(unavailable)} unavailable. Creators without a count receive no audience bonus.
          </p>
          <p>
            We recheck active creators weekly and others every two weeks, subject to TwitterScore
            availability.
          </p>
        </PopUp>
      </div>
      <PinnedRank back={back} rows={pinInPreview ? data.rows : directory} retry={retry} />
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
              {columns.map(([key, label, className]) => (
                <th
                  key={key}
                  scope="col"
                  className={className}
                  aria-sort={key === sort ? (ascending ? "ascending" : "descending") : undefined}
                >
                  <button type="button" onClick={() => sortBy(key)}>
                    {label}{" "}
                    {key === sort && (ascending ? <ArrowUp size={14} /> : <ArrowDown size={14} />)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody
            aria-busy={needsDirectory}
            key={[period, q, page, minPosts, minViews, sort, ascending].join(":")}
          >
            {rows.map((c, i) => (
              <ActionRow key={c.id} style={{ animationDelay: Math.min(i, 6) * 22 + "ms" }}>
                <td className="rank">
                  <Rank rank={c.rank} />
                </td>
                <th scope="row" className="person">
                  <Link
                    className="creator"
                    href={`/creator/${c.id}?back=${encodeURIComponent(back)}`}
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
              </ActionRow>
            ))}
          </tbody>
        </table>
        {needsDirectory ? (
          <div className="empty" role="status">
            {directory === null ? (
              <>
                <p>Couldn’t load the full leaderboard.</p>
                <button type="button" onClick={retry}>
                  Try again
                </button>
              </>
            ) : (
              "Loading creators…"
            )}
          </div>
        ) : (
          !rows.length && (
            <div className="empty" role="status">
              <SearchX />
              <p>{total ? "No creators found." : "No qualifying posts in this period."}</p>
              <button
                type="button"
                onClick={() => navigate(total ? boardHref({ ...parseFilters(""), period }) : "/")}
              >
                {total ? "Clear search and filters" : "View all time"}
              </button>
            </div>
          )
        )}
        {!!rows.length && (
          <div className="pagination">
            <span>
              Showing {fmt((page - 1) * pageSize + 1)}–{fmt((page - 1) * pageSize + rows.length)} of{" "}
              {fmt(matched)}
            </span>
            <nav aria-label="Leaderboard pages">
              {page > 1 && (
                <a onClick={changePage} href={href(page - 1)} aria-label="Previous">
                  <ChevronLeft size={18} />
                </a>
              )}
              {pageList.map((n, i) => (
                <span key={n}>
                  {i > 0 && n - pageList[i - 1] > 1 && <span>…</span>}
                  <a
                    onClick={changePage}
                    href={href(n)}
                    aria-current={page === n ? "page" : undefined}
                  >
                    {n}
                  </a>
                </span>
              ))}
              {page < pages && (
                <a onClick={changePage} href={href(page + 1)} aria-label="Next">
                  <ChevronRight size={18} />
                </a>
              )}
            </nav>
          </div>
        )}
      </section>
      <footer>
        {checked < total
          ? `Preliminary scores · ${fmt(checked)} of ${fmt(total)} creators checked`
          : period === "all"
            ? "All-time creator scores"
            : period + " creator scores"}{" "}
        · {fmt(unavailable)} Smart Follower counts unavailable
      </footer>
    </main>
  );
}
