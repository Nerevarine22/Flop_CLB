import { fmt } from "@/lib/leaderboard";

const colors = [
  ["#ffe893", "#ffc134", "#d17b0d", "#895109"],
  ["#f5faff", "#c2d1e5", "#8195b4", "#516483"],
  ["#ffd4ab", "#f09a62", "#bc5e34", "#883e26"],
];

export function Trophy({ rank = 0 }: { rank?: number }) {
  const [light, base, dark, shade] = colors[rank - 1] ?? ["#98fcff", "#27d7ed", "#119cbc", "#046080"];
  return (
    <svg
      className="cup"
      viewBox="0 0 18 18"
      width="28"
      height="28"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <path
        fill={dark}
        d="M1 3h4v2H2v2h1v1h2v2H3V9H2V8H1V7H0V3zm12 0h5v4h-1v1h-1v1h-1v1h-2V8h2V7h1V5h-3zM8 11h2v3h2v1H6v-1h2z"
      />
      <path fill={base} d="M4 2h10v7h-1v1h-1v1h-2v1H8v-1H6v-1H5V9H4zM5 15h8v2H5z" />
      <path fill={light} d="M3 1h12v2H3zm2 2h1v5H5zM1 3h2v1H1zm14 0h2v1h-2zM6 15h6v1H6z" />
      <path fill={dark} d="M13 3h1v6h-1v1h-1v1H6v-1h5V9h1V8h1zM5 16h8v1H5z" />
      <path
        fill={shade}
        d={
          rank === 1
            ? "M9 4h1v5H9V6H8V5h1z"
            : rank === 2
              ? "M7 4h4v3H8v1h3v1H7V6h3V5H7z"
              : rank === 3
                ? "M7 4h4v5H7V8h3V7H8V6h2V5H7z"
                : "M8 4h2v2h2v1h-1v2H9V8H8v1H7V7H6V6h2z"
        }
      />
    </svg>
  );
}
export default function Rank({ rank }: { rank: number | null }) {
  return rank && rank <= 3 ? (
    <>
      <Trophy rank={rank} />
      <span className="sr-only">{rank}</span>
    </>
  ) : (
    <>{fmt(rank)}</>
  );
}
