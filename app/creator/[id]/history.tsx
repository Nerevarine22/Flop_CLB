"use client";

import { useState } from "react";
import { ChartNoAxesCombined } from "lucide-react";
import type { Reading } from "@/lib/insights";
import { label } from "@/app/activity/format";

const number = new Intl.NumberFormat("en-US");

function Plot({ readings, metric }: { readings: Reading[]; metric: "rank" | "score" }) {
  const [index, setIndex] = useState<number | null>(null);
  const last = readings.length - 1;
  const selected = Math.min(index ?? last, last);
  const values = readings.map((r) => r[metric]);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const isRank = metric === "rank";
  const title = isRank ? "Rank" : "Score";
  const fmt = (v: number) => (isRank ? "#" : "") + number.format(v);
  const delta = (isRank ? -1 : 1) * (values[selected] - values[0]);
  const x = (i: number) =>
    (100 * (readings[i].day - readings[0].day)) / (readings[last].day - readings[0].day);
  const y = (i: number) =>
    max === min ? 50 : 10 + (80 * (isRank ? values[i] - min : max - values[i])) / (max - min);
  const focus = label(readings[selected].day, true) + " · " + fmt(values[selected]);
  return (
    <div className={"trend-plot " + metric + "-plot"}>
      <div className="plot-title">
        <strong>{title}</strong>
        <span>{label(readings[selected].day, true)}</span>
      </div>
      <div className="plot-value">
        {fmt(values[selected])}
        {delta !== 0 && (
          <small className={delta > 0 ? "gain" : "loss"}>
            {delta > 0 ? "+" : ""}
            {number.format(delta)}
          </small>
        )}
      </div>
      <div className="plot-canvas">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <polyline
            points={values.map((_, i) => x(i) + "," + y(i)).join(" ")}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <div className="plot-marker" style={{ left: x(selected) + "%", top: y(selected) + "%" }} />
        <input
          type="range"
          min={0}
          max={last}
          value={selected}
          aria-label={title + " by day"}
          aria-valuetext={focus}
          onChange={(e) => setIndex(Number(e.target.value))}
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            const at = ((e.clientX - box.left) / box.width) * 100;
            const nearest = values.reduce(
              (closest, _, i) => (Math.abs(x(i) - at) < Math.abs(x(closest) - at) ? i : closest),
              0,
            );
            setIndex(nearest);
          }}
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse") setIndex(null);
          }}
          onBlur={() => setIndex(null)}
        />
      </div>
      <div className="plot-dates">
        <span>{label(readings[0].day)}</span>
        <span>{label(readings[last].day)}</span>
      </div>
    </div>
  );
}

export default function History({ readings }: { readings: Reading[] | null }) {
  return (
    <section className="panel profile-section history">
      <div className="profile-label">
        <h2>
          <ChartNoAxesCombined /> Rank &amp; score history
        </h2>
        <span>Daily · UTC</span>
      </div>
      {!readings ? (
        <p>History is temporarily unavailable.</p>
      ) : readings.length < 2 ? (
        <p>
          {readings.length === 1
            ? "Tracking since " +
              label(readings[0].day, true) +
              ". Charts appear after the next day’s first scan."
            : "Tracking starts when a score is available."}
        </p>
      ) : (
        <>
          <div className="plot-pair">
            <Plot readings={readings} metric="rank" />
            <Plot readings={readings} metric="score" />
          </div>
          <p>
            Changes are relative to {label(readings[0].day, true)}. Select a point to see its value.
          </p>
        </>
      )}
    </section>
  );
}
