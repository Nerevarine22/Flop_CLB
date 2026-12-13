"use client";

export default function ActivityError({ reset }: { reset: () => void }) {
  return (
    <main className="wrap empty">
      <h1>Couldn’t load activity</h1>
      <p>Activity data is temporarily unavailable.</p>
      <button className="text-link" style={{ marginInline: "auto" }} onClick={reset}>
        Try again
      </button>
    </main>
  );
}
