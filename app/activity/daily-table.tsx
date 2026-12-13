import { useState, Fragment } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { type ActivityDay } from "@/lib/activity";
import { fmt, label, signed, utc } from "./format";
import ActionRow from "../action-row";

const size = 10;
function time(seconds: number) {
  return label(Math.floor(seconds / 86400)) + " " + utc(seconds);
}
export default function DailyTable({ days, partial }: { days: ActivityDay[]; partial: boolean }) {
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState<number | null>(null);
  const pages = Math.ceil(days.length / size);
  const current = Math.min(page, pages - 1);
  const start = current * size;
  const visible = days
    .slice()
    .reverse()
    .slice(start, start + size);
  const last = days[days.length - 1].day;
  const crossYear =
    new Date(days[0].day * 86400000).getUTCFullYear() !== new Date(last * 86400000).getUTCFullYear();
  return (
    <section className="panel day-panel">
      <div className="activity-section-head">
        <h2>Daily breakdown</h2>
        <span>UTC{partial ? " · Last day partial" : ""}</span>
      </div>
      <table aria-label="Daily creator activity">
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">New</th>
            <th scope="col">Active</th>
            <th scope="col">Posts</th>
            <th scope="col">
              <span className="day-more">Post </span>views
            </th>
            <th scope="col" className="day-more">
              Interactions
            </th>
            <th scope="col" className="day-more">
              View change
            </th>
            <th scope="col">
              <span className="sr-only">Details</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {visible.map((d) => {
            const open = d.day === expanded;
            const delta = d.change ? signed(d.change.delta) : "—";
            return (
              <Fragment key={d.day}>
                <ActionRow className={"day-row" + (open ? " open" : "")}>
                  <th scope="row">
                    {label(d.day, crossYear)}
                    {d.day === last && partial && <i aria-label="Partial day" />}
                  </th>
                  <td className="day-new">{signed(d.newcomers)}</td>
                  <td>{fmt(d.active)}</td>
                  <td>{fmt(d.posts)}</td>
                  <td>{fmt(d.views)}</td>
                  <td className="day-more">{fmt(d.interactions)}</td>
                  <td className="day-more">{delta}</td>
                  <td>
                    <button
                      aria-expanded={open}
                      aria-label={"Details for " + label(d.day, true)}
                      onClick={() => setExpanded(open ? null : d.day)}
                    >
                      <ChevronDown size={16} />
                    </button>
                  </td>
                </ActionRow>
                {open && (
                  <tr className="day-details">
                    <td colSpan={8}>
                      <dl>
                        {[
                          ["Originals", d.originals],
                          ["Quote posts", d.quotePosts],
                          ["Articles", d.articles],
                          ["Likes", d.likes],
                          ["Replies", d.replies],
                          ["Reposts", d.reposts],
                          ["Quotes received", d.quotes],
                          ["Interactions", d.interactions],
                        ].map(([name, value]) => (
                          <div key={name}>
                            <dt>{name}</dt>
                            <dd>{fmt(value as number | null)}</dd>
                          </div>
                        ))}
                      </dl>
                      <p>
                        <strong>View change {delta}</strong>
                        {d.change
                          ? " across all tracked posts from " +
                            time(d.change.from) +
                            " to " +
                            time(d.change.to) +
                            " UTC."
                          : " · No comparable scans for this day."}
                      </p>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      <div className="daily-bottom">
        <p>
          Post views are grouped by publication date. View change tracks the difference between scans of
          all posts.
        </p>
        {pages > 1 && (
          <div className="day-pager">
            <button
              aria-label="Newer days"
              disabled={current === 0}
              onClick={() => setPage(current - 1)}
            >
              <ChevronLeft size={17} />
            </button>
            <span>
              {current + 1} / {pages}
            </span>
            <button
              aria-label="Older days"
              disabled={current + 1 === pages}
              onClick={() => setPage(current + 1)}
            >
              <ChevronRight size={17} />
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
