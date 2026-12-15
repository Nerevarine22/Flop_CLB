import { latestActivity } from "@/lib/leaderboard";
import { liveResponse } from "../live-response";

export async function GET() {
  return liveResponse({ through: (await latestActivity()).through });
}
