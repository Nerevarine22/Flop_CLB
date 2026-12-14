import { activity } from "@/lib/leaderboard";

export const dynamic = "force-static";
export const revalidate = 300;

export async function GET() {
  return Response.json({ through: (await activity()).through });
}
