import type { Count } from "@/lib/activity";

const number = new Intl.NumberFormat("en-US");
export const fmt = (n: Count) => (n == null ? "—" : number.format(n));
export const signed = (n: number) => (n > 0 ? "+" : "") + fmt(n);
export const utc = (seconds: number) => new Date(seconds * 1000).toISOString().slice(11, 16);
const date = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const long = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
export const label = (day: number, year = false) => (year ? long : date).format(day * 86400000);
export function span(first: number, last: number) {
  const year =
    new Date(first * 86400000).getUTCFullYear() !== new Date(last * 86400000).getUTCFullYear();
  return first === last ? label(last, true) : label(first, year) + " – " + label(last, true);
}
