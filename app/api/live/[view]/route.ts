import { parsePeriod } from "@/lib/board";
import { boardPreview, directory, latestActivity } from "@/lib/leaderboard";
import { liveResponse } from "../../live-response";

// Only fetch these on a version change or when an ISR directory is behind.
// The published snapshot, never a client-supplied timestamp, keys the ranking.
export async function GET(_request: Request, { params }: { params: Promise<{ view: string }> }) {
  const { view } = await params;
  if (view === "activity") return liveResponse(await latestActivity());
  if (view === "preview") return liveResponse(await boardPreview(await latestActivity()));
  const period = parsePeriod(view);
  if (period !== view) return new Response(null, { status: 404 });
  return liveResponse(await directory(period, await latestActivity()));
}
