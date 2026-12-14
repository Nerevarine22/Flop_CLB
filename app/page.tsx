import { boardPreview } from "@/lib/leaderboard";
import Leaderboard from "./leaderboard";

export const revalidate = 300;

export default async function Home() {
  return <Leaderboard initial={await boardPreview()} />;
}
