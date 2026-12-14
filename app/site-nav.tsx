"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChartNoAxesCombined, Trophy } from "lucide-react";

export default function SiteNav() {
  const activity = usePathname() === "/activity";
  return (
    <nav className="site-nav" aria-label="Main">
      <Link prefetch={false} href="/" aria-label="Creator leaderboard" aria-current={!activity ? "page" : undefined}>
        <Trophy size={17} /> Leaderboard
      </Link>
      <Link prefetch={false} href="/activity" aria-current={activity ? "page" : undefined}>
        <ChartNoAxesCombined size={18} /> Activity
      </Link>
    </nav>
  );
}
