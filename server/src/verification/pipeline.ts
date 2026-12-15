import type { DB } from "../db/index.js";
import { checkDocument, queueForReview } from "./document.js";
import { approveAllVerifier } from "./placeholder.js";
import { assessSeverity, deriveClaimStatus, deriveVerdict, type CheckedSource } from "./status.js";
import type { DeclaredRelation, Severity, Verifier } from "./types.js";

interface Row {
  claim_id: number;
  card_id: number;
  claim: string;
  severity: Severity;
  relation: DeclaredRelation;
  url: string;
  quote: string;
  document_id: number | null;
}

export interface VerificationOutcome {
  passed: boolean;
  rationale: string;
  /** Waiting on a human reviewer; the claim stays "pending" until they decide. */
  inReview?: boolean;
}

/** Tier 0: deterministic checks, no model. Real version also archives a snapshot and checks the quote verbatim. */
function tier0(row: Row): VerificationOutcome | null {
  try {
    const { protocol } = new URL(row.url);
    if (protocol !== "http:" && protocol !== "https:") return { passed: false, rationale: "Source must be an http(s) link." };
  } catch {
    return { passed: false, rationale: "Source link is not a valid URL." };
  }
  return null; // no verdict, escalate
}

/**
 * Run the tiered checks for one cited source, store the result, then re-derive the
 * claim status and card verdict. Higher tiers (classifier, LLM judge, panel, humans)
 * slot in after tier 0 and return as soon as one is confident.
 */
export async function verifyClaimSource(
  db: DB,
  claimSourceId: number,
  verifier: Verifier = approveAllVerifier,
): Promise<VerificationOutcome> {
  const row = db
    .prepare(
      `SELECT c.id AS claim_id, c.card_id, c.text AS claim, c.severity, cs.relation, s.url, cs.quote, cs.document_id
       FROM claim_sources cs JOIN claims c ON c.id = cs.claim_id JOIN sources s ON s.id = cs.source_id
       WHERE cs.id = ?`,
    )
    .get(claimSourceId) as Row | undefined;
  if (!row) throw new Error(`claim_source ${claimSourceId} not found`);

  let tier = 0;
  let verifierName = "tier0-deterministic";
  let outcome = tier0(row) ?? (row.document_id ? checkDocument(db, row.document_id) : null);
  let confidence = 1;

  if (!outcome) {
    tier = 1;
    verifierName = verifier.name;
    const out = await verifier.check({
      claim: row.claim,
      passages: row.quote ? [row.quote] : [],
      severity: row.severity,
      declaredRelation: row.relation,
      document: row.document_id ? { id: row.document_id, originUrl: row.url } : undefined,
    });
    if (out.escalate) {
      // AI + human flow: leave the source unchecked (claim stays pending) and queue it for review.
      queueForReview(db, claimSourceId, out.rationale);
      refreshDerivedState(db, row.claim_id);
      return { passed: true, inReview: true, rationale: out.rationale };
    }
    const agrees = row.relation === "context" ? out.relation !== "unrelated" : out.relation === row.relation;
    outcome = { passed: agrees, rationale: out.rationale };
    confidence = out.confidence;
  }

  db.prepare(
    "INSERT INTO verifications (claim_source_id, tier, verifier, result, confidence, rationale) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(claimSourceId, tier, verifierName, outcome.passed ? "pass" : "fail", confidence, outcome.rationale);

  refreshDerivedState(db, row.claim_id);
  return outcome;
}

/** Recompute claim status and card verdict from the latest verification of each source. */
export function refreshDerivedState(db: DB, claimId: number) {
  const claim = db.prepare("SELECT card_id, severity FROM claims WHERE id = ?").get(claimId) as {
    card_id: number;
    severity: Severity;
  };
  const rows = db
    .prepare(
      `SELECT cs.relation, s.domain,
         (SELECT v.result FROM verifications v WHERE v.claim_source_id = cs.id ORDER BY v.id DESC LIMIT 1) AS result
       FROM claim_sources cs JOIN sources s ON s.id = cs.source_id WHERE cs.claim_id = ?`,
    )
    .all(claimId) as { relation: CheckedSource["relation"]; domain: string; result: string | null }[];
  const status = deriveClaimStatus(
    rows.map((r) => ({ relation: r.relation, domain: r.domain, passed: r.result === null ? null : r.result === "pass" })),
    claim.severity,
  );
  db.prepare("UPDATE claims SET status = ?, last_verified_at = CURRENT_TIMESTAMP WHERE id = ?").run(status, claimId);
  db.prepare("UPDATE cards SET verdict = ? WHERE id = ?").run(deriveVerdict(status), claim.card_id);
}

export { assessSeverity };
