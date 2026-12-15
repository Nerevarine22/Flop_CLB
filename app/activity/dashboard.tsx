"use client";

import { useState } from "react";
import { usePublication } from "../use-publication";
import { readLive } from "@/lib/publication";
import { CalendarDays, CircleHelp, FileText, Users, UserPlus, Eye, Heart } from "lucide-react";
import { periodStats, type ActivitySnapshot, type Metric, type Period } from "@/lib/activity";
import { PopUp } from "../controls";
import { fmt, span, utc } from "./format";
import Trend from "./trend";
import DailyTable from "./daily-table";

const metrics = {
  newcomers: {
    title: "New creators",
    icon: UserPlus,
    note: "Creators publishing their first qualifying FLOP post.",
  },
  active: {
    title: "Active creators",
    icon: Users,
    note: "Unique creators who published at least one qualifying post each day.",
  },
  posts: {
    title: "Posts",
    icon: FileText,
    note: "Original posts, quote posts and X Articles about FLOP.",
  },
  views: {
    title: "Impressions",
    icon: Eye,
    note: "Total impressions to date on posts published each day.",
  },
  interactions: {
    title: "Interactions",
    icon: Heart,
    note: "Likes, replies, reposts and quotes received by posts published each day.",
  },
};
const periods = [
  ["7", "7D"],
  ["30", "30D"],
  ["90", "90D"],
  ["all", "All time"],
] as const;

async function loadActivity() {
  return readLive<ActivitySnapshot>("/api/live/activity");
}

export default function ActivityDashboard({ snapshot: initial }: { snapshot: ActivitySnapshot }) {
  const snapshot = usePublication(initial, loadActivity);
  const [range, setRange] = useState<Period>("30");
  const [metric, setMetric] = useState<Metric>("newcomers");
  const { days, totals } = periodStats(snapshot, range);
  const current = metrics[metric];
  if (!days.length) return <main className="wrap empty">Waiting for the first scan.</main>;
  return (
    <main className="wrap activity">
      <div className="activity-header">
        <div>
          <div className="activity-heading">
            <h1>Creator Activity</h1>
            <PopUp title="About activity" buttonClass="activity-info" label={<CircleHelp size={19} />}>
              <h3>Creators</h3>
              <p>
                New creators are counted on the day of their first qualifying FLOP post since August 18,
                2026. Active creators are counted once per selected period, even if they posted on
                several days.
              </p>
              <h3>Impressions and interactions</h3>
              <p>
                Impressions, likes, replies, reposts and quotes are the latest counts for posts published
                during the selected period. They can increase after publication.
              </p>
              <h3>Change in impressions</h3>
              <p>
                Each scan records total impressions across all tracked posts. The daily change compares
                the last reading of the day with the previous day’s last reading. On the first day it
                starts at the first reading. Open a row for exact times.
              </p>
              <p>
                Scans refresh a subset of older posts. Changes can include late discoveries and
                corrections. A dash means a measurement is missing.
              </p>
              <h3>Time</h3>
              <p>
                Dates use UTC. The last day includes data through {utc(snapshot.through)} UTC. Scans run
                every four hours.
              </p>
            </PopUp>
          </div>
          <div className="activity-dates">
            <CalendarDays size={15} />
            {span(days[0].day, days[days.length - 1].day)} <span className="dot" />
            Updated {utc(snapshot.through)} UTC
          </div>
        </div>
        <div className="period-picker" role="group" aria-label="Time period">
          {periods.map(([key, name]) => (
            <button key={key} aria-pressed={range === key} onClick={() => setRange(key)}>
              {name}
            </button>
          ))}
        </div>
      </div>
      <div className="metric-strip panel" role="group" aria-label="Chart metric">
        {(Object.keys(metrics) as Metric[]).map((key) => {
          const { icon: Icon, title } = metrics[key];
          return (
            <button key={key} aria-pressed={metric === key} onClick={() => setMetric(key)}>
              <span>
                <Icon size={17} />
                {title}
              </span>
              <strong>{fmt(totals[key])}</strong>
            </button>
          );
        })}
      </div>
      <div className="activity-graphs">
        <Trend days={days} metric={metric} title={current.title} description={current.note} />
        <PostMix totals={totals} />
      </div>
      <DailyTable key={range} days={days} partial={snapshot.through % 86400 !== 0} />
    </main>
  );
}

function PostMix({ totals }: { totals: ReturnType<typeof periodStats>["totals"] }) {
  const slices = [
    { name: "Originals", amount: totals.originals, color: "var(--cyan)", offset: 0 },
    { name: "Quote posts", amount: totals.quotePosts, color: "#9388cf", offset: totals.originals },
    {
      name: "Articles",
      amount: totals.articles,
      color: "#d8af6c",
      offset: totals.originals + totals.quotePosts,
    },
  ];
  const total = totals.posts || 1;
  return (
    <section className="panel post-mix">
      <h2>Post mix</h2>
      <div className="mix-inner">
        <div className="ring">
          <svg viewBox="0 0 120 120" aria-hidden="true">
            <circle cx="60" cy="60" r="52" fill="none" stroke="var(--edge)" strokeWidth="13" />
            {slices.map(({ amount, offset, color }) => {
              const pct = (100 * amount) / total;
              const gap = amount === total ? 0 : Math.min(0.64, pct * 0.22);
              return (
                <circle
                  key={color}
                  cx="60"
                  cy="60"
                  r="52"
                  pathLength="100"
                  strokeWidth="13"
                  fill="none"
                  stroke={color}
                  strokeDasharray={pct - gap + " " + (100 - pct + gap)}
                  strokeDashoffset={(-100 * offset) / total - gap / 2}
                />
              );
            })}
          </svg>
          <div>
            <strong>{fmt(totals.posts)}</strong>
            <span>Posts</span>
          </div>
        </div>
        <ul>
          {slices.map((s) => (
            <li key={s.name}>
              <i style={{ backgroundColor: s.color }} />
              {s.name}
              <strong>{fmt(s.amount)}</strong>
              <span>{((100 * s.amount) / total).toFixed(1)}%</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
