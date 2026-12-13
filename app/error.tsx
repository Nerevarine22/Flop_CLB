"use client";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="wrap empty">
      <h1>Couldn’t load the leaderboard</h1>
      <p>The latest data is temporarily unavailable.</p>
      <button className="text-link" style={{ marginInline: "auto" }} onClick={reset}>
        Try again
      </button>
    </main>
  );
}
