"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { boardHref, parseFilters } from "@/lib/board";

const change = "flop-query";

function subscribe(update: () => void) {
  window.addEventListener("popstate", update);
  window.addEventListener(change, update);
  return () => {
    window.removeEventListener("popstate", update);
    window.removeEventListener(change, update);
  };
}

// Keep the initial HTML independent of search params. Next integrates native
// history updates with the App Router without fetching a new server tree.
export function useQuery() {
  return useSyncExternalStore(
    subscribe,
    () => window.location.search,
    () => "",
  );
}

export function navigate(href: string, push = false) {
  if (href === location.pathname + location.search) return;
  if (push) window.history.pushState(null, "", href);
  else window.history.replaceState(null, "", href);
  window.dispatchEvent(new Event(change));
}

export function ProfileBack() {
  const back = new URLSearchParams(useQuery()).get("back");
  const filters = parseFilters(back?.startsWith("/?") ? back.slice(1) : "");
  const { period } = filters;
  return (
    <div className="profile-nav">
      <Link className="return" href={boardHref(filters)} prefetch={false}>
        <ArrowLeft size={17} />
        {period === "all" ? "Leaderboard" : period + " leaderboard"}
      </Link>
      {period !== "all" && <span>All-time profile</span>}
    </div>
  );
}
