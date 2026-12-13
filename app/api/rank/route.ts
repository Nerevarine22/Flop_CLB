import { findRanks } from "@/lib/leaderboard";
import { handleFromInput } from "@/lib/insights";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const id = params.get("id") ?? "";
  const query = handleFromInput(params.get("q") ?? "");
  if (id ? !/^[1-9]\d{0,19}$/.test(id) : !query) {
    return Response.json([], { status: 400 });
  }
  const rows = await findRanks(query, id);
  return Response.json(rows, { headers: { "Cache-Control": "public, max-age=30, s-maxage=60" } });
}
