import { useState } from "react";
import { ChartColumn, ChartLine } from "lucide-react";
import type { ActivityDay, Count, Metric } from "@/lib/activity";
import { fmt, label, signed, utc } from "./format";

const axisFormat = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
function scale(values: Count[]) {
  const counts = values.map((v) => v ?? 0);
  const min = Math.min(0, ...counts),
    max = Math.max(0, ...counts);
  const raw = Math.max(1, (max - min) / 4);
  const unit = Math.max(1, 10 ** Math.floor(Math.log10(raw)) / 2);
  const step = Math.ceil(raw / unit) * unit;
  const floor = Math.floor(min / step) * step;
  const ticks = Math.max(4, Math.ceil((max - floor) / step));
  return { floor, ticks, step, height: step * ticks };
}

export default function Trend({
  days,
  metric,
  title,
  description,
}: {
  days: ActivityDay[];
  metric: Metric;
  title: string;
  description: string;
}) {
  const [bars, setBars] = useState(false);
  const [changes, setChanges] = useState(false);
  const delta = metric === "views" && changes;
  const series = delta ? "Change in impressions" : title;
  const readings = days.flatMap((d) => (d.change ? [d.change] : []));
  const singleReading = delta && readings.length < 2;
  const [cursor, setCursor] = useState<number | null>(null);
  const n = days.length;
  const values = days.map((d) => (delta ? (d.change?.delta ?? null) : d[metric]));
  const { height, floor, step, ticks: gridCount } = scale(values);
  const baseline = 100 + (100 * floor) / height;
  const x = (i: number) => (n === 1 ? 50 : bars ? ((i + 0.5) * 100) / n : (i * 100) / (n - 1));
  const y = (i: number) => baseline - (100 * (values[i] ?? 0)) / height;
  const focus = cursor === null ? null : Math.min(n - 1, cursor);
  const tickCount = Math.min(7, n);
  const ticks = Array.from({ length: tickCount }, (_, i) =>
    Math.round((i * (n - 1)) / Math.max(1, tickCount - 1)),
  );
  // Leave a gap where a provider omitted a counter. Only connect adjacent measured days.
  let stroke = "",
    area = "",
    start = 0;
  const single: number[] = [];
  for (let i = 0; i < n; i++) {
    if (values[i] === null) continue;
    if (!i || values[i - 1] === null) {
      start = i;
      stroke += "M" + x(i) + " " + y(i);
      area += "M" + x(i) + " " + baseline + " L" + x(i) + " " + y(i);
    } else {
      const dx = (x(i) - x(i - 1)) * 0.32;
      const segment =
        " C" +
        (x(i - 1) + dx) +
        " " +
        y(i - 1) +
        " " +
        (x(i) - dx) +
        " " +
        y(i) +
        " " +
        x(i) +
        " " +
        y(i);
      stroke += segment;
      area += segment;
    }
    if (i === n - 1 || values[i + 1] === null) {
      area += " L" + x(i) + " " + baseline + " Z";
      if (i === start) single.push(i);
    }
  }
  const idx = focus ?? n - 1;
  return (
    <section className="panel trend-panel">
      <div className="activity-section-head">
        {metric === "views" ? (
          <div className="chart-mode view-mode" role="group" aria-label="Impressions by date or change">
            <button aria-pressed={!delta} onClick={() => setChanges(false)}>
              By post date
            </button>
            <button aria-pressed={delta} onClick={() => setChanges(true)}>
              Daily change
            </button>
          </div>
        ) : (
          <h2>{title} per day</h2>
        )}
        {!singleReading && (
          <div className="chart-mode" role="group" aria-label="Chart style">
            <button aria-label="Line chart" aria-pressed={!bars} onClick={() => setBars(false)}>
              <ChartLine size={17} />
            </button>
            <button aria-label="Bar chart" aria-pressed={bars} onClick={() => setBars(true)}>
              <ChartColumn size={17} />
            </button>
          </div>
        )}
      </div>
      <p className="trend-note">
        {delta
          ? "Daily change in impressions across all tracked posts. Gaps mean no comparable scans."
          : description}
      </p>
      {singleReading ? (
        <div className="first-reading">
          {readings.length ? (
            <>
              <span>{label(readings[0].day, true)}</span>
              <strong>{signed(readings[0].delta)}</strong>
              <span>
                From {label(Math.floor(readings[0].from / 86400))}, {utc(readings[0].from)} to{" "}
                {label(readings[0].day)}, {utc(readings[0].to)} UTC
              </span>
            </>
          ) : (
            <span>Waiting for two comparable scans.</span>
          )}
        </div>
      ) : (
        <div className="trend-area">
          {Array.from({ length: gridCount + 1 }, (_, i) => (
            <div className="grid-line" key={i} style={{ top: 100 - (i * 100) / gridCount + "%" }}>
              <span>{axisFormat.format(floor + i * step)}</span>
            </div>
          ))}
          <div key={metric + ":" + bars + ":" + n} className="draw-trend">
            <svg
              className="trend-svg"
              width="100%"
              height="100%"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="trend-ink" x1="0" y1="0" x2="0" y2="1">
                  <stop stopColor="var(--cyan)" stopOpacity={bars ? 1 : 0.36} />
                  <stop offset="1" stopColor="var(--accent)" stopOpacity={bars ? 0.38 : 0.015} />
                </linearGradient>
              </defs>
              {bars ? (
                values.map((v, i) =>
                  v === null ? null : (
                    <rect
                      key={i}
                      x={x(i) - 33 / n}
                      width={66 / n}
                      y={Math.min(y(i), baseline)}
                      height={Math.abs(baseline - y(i))}
                      rx={Math.min(0.45, 6 / n)}
                      fill="url(#trend-ink)"
                      opacity={focus === null || focus === i ? 1 : 0.52}
                    />
                  ),
                )
              ) : (
                <>
                  <path d={area} fill="url(#trend-ink)" />
                  <path
                    d={stroke}
                    vectorEffect="non-scaling-stroke"
                    fill="none"
                    stroke="var(--cyan)"
                    strokeWidth={2.6}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                </>
              )}
            </svg>
            {!bars &&
              single.map((i) => (
                <i key={i} className="trend-point" style={{ left: x(i) + "%", top: y(i) + "%" }} />
              ))}
          </div>
          {ticks.map((i, j) => (
            <span
              className={
                "axis-date" +
                (j === 0
                  ? " axis-first"
                  : j === tickCount - 1
                    ? " axis-last"
                    : j % 2 === 1
                      ? " less"
                      : "")
              }
              key={i}
              style={{ left: x(i) + "%" }}
            >
              {label(days[i].day)}
            </span>
          ))}
          {focus !== null && <div className="trend-guide" style={{ left: x(idx) + "%" }} />}
          {values[idx] !== null && (!bars || focus !== null) && (
            <i className="trend-point" style={{ left: x(idx) + "%", top: y(idx) + "%" }} />
          )}
          {focus !== null && (
            <div
              className="trend-tip"
              style={{
                left: "clamp(60px, " + x(idx) + "%, 100% - 60px)",
                top: y(idx) < 42 ? "66%" : "21%",
              }}
            >
              <span>{label(days[idx].day, true)}</span>
              <strong>{fmt(values[idx])}</strong>
            </div>
          )}
          <div
            className="trend-sensor"
            role="slider"
            aria-label={series + " by day"}
            aria-valuemin={1}
            aria-valuemax={n}
            aria-valuenow={idx + 1}
            aria-valuetext={label(days[idx].day, true) + ", " + fmt(values[idx])}
            tabIndex={0}
            onKeyDown={(e) => {
              const targets: Record<string, number> = {
                ArrowRight: idx + 1,
                ArrowUp: idx + 1,
                ArrowLeft: idx - 1,
                ArrowDown: idx - 1,
                Home: 0,
                End: n - 1,
              };
              if (e.key === "Escape") {
                setCursor(null);
                return;
              }
              if (Object.hasOwn(targets, e.key)) {
                e.preventDefault();
                setCursor(Math.max(0, Math.min(n - 1, targets[e.key])));
              }
            }}
            onFocus={(e) => {
              if (e.currentTarget.matches(":focus-visible")) setCursor(idx);
            }}
            onBlur={() => setCursor(null)}
            onPointerLeave={(e) => {
              if (e.pointerType === "mouse") setCursor(null);
            }}
            onPointerCancel={() => setCursor(null)}
            onPointerMove={select}
            onPointerDown={select}
          />
        </div>
      )}
    </section>
  );
  function select(e: React.PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const r = (e.clientX - rect.left) / rect.width;
    setCursor(Math.min(n - 1, Math.max(0, bars ? Math.floor(r * n) : Math.round(r * (n - 1)))));
  }
}
