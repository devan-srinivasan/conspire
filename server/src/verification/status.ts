import type { Severity } from "./types.js";

export type ClaimStatus = "unreviewed" | "supported" | "contradicted" | "weak";
export type Verdict = "pending" | "supported" | "contradicted" | "weak";

/** Independent sources (distinct domains) needed per severity. Tunable; see build plan. */
export const EVIDENCE_BAR: Record<Severity, number> = { low: 1, medium: 2, high: 3 };

export interface CheckedSource {
  relation: "supports" | "contradicts" | "context";
  domain: string;
  passed: boolean | null; // null = not checked yet
}

/** A claim's status is derived from its checked sources, never set directly. */
export function deriveClaimStatus(sources: CheckedSource[], severity: Severity): ClaimStatus {
  const checked = sources.filter((s) => s.passed !== null);
  if (checked.length === 0) return "unreviewed";
  const domains = (rel: CheckedSource["relation"]) =>
    new Set(checked.filter((s) => s.passed && s.relation === rel).map((s) => s.domain)).size;
  const bar = EVIDENCE_BAR[severity];
  if (domains("contradicts") >= bar) return "contradicted";
  if (domains("supports") >= bar) return "supported";
  return "weak";
}

/** A card's verdict is a deterministic function of its claim's status. */
export const deriveVerdict = (status: ClaimStatus): Verdict => (status === "unreviewed" ? "pending" : status);

/** Placeholder for the rule-based + cheap-model severity pass. */
export const assessSeverity = (_text: string): Severity => "low";
