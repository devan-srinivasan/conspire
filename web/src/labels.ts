import type { Kind, Verdict } from "./types";

// "Supported" always means the cited sources back the claim, never that it is true.
export const VERDICT_LABEL: Record<Verdict, string> = {
  supported: "Supported by sources",
  contradicted: "Contradicted by evidence",
  weak: "Weakly supported",
  pending: "Check pending",
};
export const KIND_LABEL: Record<Kind, string> = { fact: "Fact", theory: "Theory", event: "Event" };
export const VERDICT_NOTE = "A verdict means the cited sources support the claim. It is not a ruling on whether the claim is true.";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** Accepts YYYY, YYYY-MM or YYYY-MM-DD. */
export function formatEventDate(d: string): string {
  const [y, m, day] = d.split("-");
  if (!m) return y;
  const month = MONTHS[Number(m) - 1];
  return day ? `${Number(day)} ${month} ${y}` : `${month} ${y}`;
}

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
