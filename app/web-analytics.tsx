"use client";

import { Analytics, type BeforeSend } from "@vercel/analytics/next";

const omitSearch: BeforeSend = (event) => {
  const url = new URL(event.url, window.location.origin);
  // Profile return links can contain the same search as the leaderboard.
  url.searchParams.delete("q");
  url.searchParams.delete("back");
  return { ...event, url: url.href };
};

export default function WebAnalytics() {
  return <Analytics beforeSend={omitSearch} />;
}
