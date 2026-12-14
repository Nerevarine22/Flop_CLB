import type { Metadata } from "next";
import { activity } from "@/lib/leaderboard";
import ActivityDashboard from "./dashboard";
import "./activity.css";

export const metadata: Metadata = {
  title: "FLOP | Creator Activity",
  description: "Daily creator growth, posts, impressions and interactions on X for FLOP.",
};

export const revalidate = 300;

export default async function ActivityPage() {
  const snapshot = await activity();
  return <ActivityDashboard snapshot={snapshot} />;
}
