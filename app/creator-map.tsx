"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronDown, Info } from "lucide-react";
import type { MosaicData } from "@/lib/mosaic";
import { windows, type Period } from "@/lib/board";
import Avatar from "./avatar";
import { PopUp } from "./controls";
import { Trophy } from "./rank";
import "./creator-map.css";

type Leader = MosaicData["leaders"][number];
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const score = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const weight = (leaders: Leader[]) => leaders.reduce((sum, c) => sum + c.score, 0);

function Sparkline({ series, rank }: { series: number[]; rank: number }) {
  const peak = Math.max(0, ...series);
  if (!peak) return null;
  // Square-root scaling keeps smaller posts legible alongside viral ones.
  const points = series.map((v, i) => [
    (160 * i) / Math.max(1, series.length - 1),
    Math.round(29 - 26 * Math.sqrt(v / peak)),
  ]);
  let path = "M0 " + points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i];
    const [lastX, lastY] = points[i - 1];
    const mid = Math.round((x + lastX) / 2);
    path +=
      y === lastY
        ? " H" + x.toFixed(1)
        : " C" + mid + " " + lastY + " " + mid + " " + y + " " + x.toFixed(1) + " " + y;
  }
  const fill = "reach-" + rank;
  return (
    <svg className="map-line" viewBox="0 0 160 32" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={fill} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".16" />
          <stop offset="1" stopColor="currentColor" stopOpacity=".015" />
        </linearGradient>
      </defs>
      <path d={path + " L160 32 H0 Z"} fill={"url(#" + fill + ")"} />
      <path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.25"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function Tile({ creator: c, back }: { creator: Leader; back: string }) {
  const share = c.share.toFixed(2) + "%";
  const label = "#" + c.rank + " @" + c.handle + " · " + share + " of total score";
  return (
    <Link
      href={"/creator/" + c.id + "?back=" + encodeURIComponent(back)}
      prefetch={false}
      aria-label={label}
      title={c.name + " (@" + c.handle + ") · " + score.format(c.score) + " points"}
      className={"map-tile " + c.tone}
      data-rank={c.rank}
      style={{ flexGrow: c.score, animationDelay: (c.rank - 1) * 14 + "ms" }}
    >
      <span className="map-label">
        <Avatar src={c.avatarUrl} handle={c.handle} size={26} />
        <strong dir="auto">{c.name || "@" + c.handle}</strong>
        {c.rank <= 3 && <b>{c.rank}</b>}
      </span>
      <span className="map-share">{share}</span>
      <Sparkline series={c.series} rank={c.rank} />
      <span className="map-details">
        <span>@{c.handle}</span>
        <small>
          <span className="map-count">
            {c.posts} {c.posts === 1 ? "post" : "posts"} ·{" "}
          </span>
          {compact.format(c.views ?? 0)} impressions
        </small>
      </span>
    </Link>
  );
}

const date = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export default function CreatorMap({
  map,
  back,
  period,
  through,
}: {
  map: MosaicData;
  back: string;
  period: Period;
  through: number;
}) {
  const [more, setMore] = useState(false);
  const { leaders, bucketDays } = map;
  const days = period === "all" ? 0 : windows[period];
  const interval = bucketDays < 1 ? bucketDays * 24 + "-hour" : bucketDays + "-day";
  if (!leaders.length) return null;
  const group = (from: number, to: number) => {
    const members = leaders.slice(from, to);
    if (!members.length) return null;
    return (
      <div className="map-slice" style={{ flexGrow: weight(members) }}>
        {members.map((c) => (
          <Tile key={c.id} creator={c} back={back} />
        ))}
      </div>
    );
  };
  return (
    <section className="creator-map" aria-labelledby="map-title">
      <div className="map-heading">
        <h2 id="map-title">
          <Trophy /> Top creators
        </h2>
        <PopUp
          buttonClass="map-help"
          title="Score share"
          label={
            <>
              Score share <Info size={14} />
            </>
          }
        >
          <p>
            Each percentage is the creator’s share of all points in the selected period. Search and
            table filters leave the map unchanged.
          </p>
          <h3>Mini charts</h3>
          <p>
            Lines group impressions by publication time in {interval} intervals. Each creator has
            their own scale. Peaks mark posts with more impressions.
          </p>
          <h3>Last qualifying post</h3>
          <ul className="map-legend">
            <li className="cyan">In the last 7 days</li>
            <li className="teal">7–29 days ago</li>
            <li className="blue">30 or more days ago</li>
          </ul>
        </PopUp>
        <span className="map-period">
          {days ? (
            <>
              {days === 1 ? "Last 24 hours" : "Last " + days + " days"} <i />
              {date.format((through - days * 86400) * 1000)} – {date.format(through * 1000)} UTC
            </>
          ) : (
            <>
              All time <i /> Since Aug 18, 2026
            </>
          )}
        </span>
        {leaders.length > 6 && (
          <button
            className="map-expand"
            aria-expanded={more}
            aria-controls="creator-tiles"
            onClick={() => setMore(!more)}
          >
            {more ? "Show less" : "All " + leaders.length}
            <ChevronDown size={15} />
          </button>
        )}
      </div>
      <div id="creator-tiles" className={"map-tiles" + (more ? " expanded" : "")}>
        {group(0, 3)}
        {group(3, 6)}
        {leaders.length > 6 && (
          <div className="map-stack" style={{ flexGrow: weight(leaders.slice(6)) }}>
            {group(6, 9)}
            {group(9, 12)}
            {group(12, 16)}
          </div>
        )}
      </div>
    </section>
  );
}
