import { parsePeriod, windows } from "@/lib/board";
import { directory } from "@/lib/leaderboard";

export const dynamic = "force-static";
export const dynamicParams = false;
export const revalidate = 300;

export function generateStaticParams() {
  return Object.keys(windows).map((period) => ({ period }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ period: string }> }) {
  const period = parsePeriod((await params).period);
  if (period === "all") return new Response(null, { status: 404 });
  return Response.json(await directory(period));
}
