import type { DB } from "../db/index.js";
import { approveAllVerifier } from "./placeholder.js";
import type { VerificationOutcome } from "./pipeline.js";
import type { Verifier } from "./types.js";

export interface LinkCheck { factId: number; cardId: number; relation: "supports" | "contradicts" }

/** A cheap, deterministic tier. Returns a verdict to stop here, or null to pass the tie to the next tier. */
type LinkTier = (db: DB, link: LinkCheck) => VerificationOutcome | null;

/** Tier 0a: a connection that was appealed and taken down stays down. Ask for a fresh appeal instead of re-adding it. */
const appealHistory: LinkTier = (db, { factId, cardId }) => {
  const upheld = db
    .prepare(
      `SELECT 1 FROM appeals WHERE status = 'approved'
         AND ((from_card_id = ? AND to_card_id = ?) OR (from_card_id = ? AND to_card_id = ?))`,
    )
    .get(factId, cardId, cardId, factId);
  return upheld ? { passed: false, rationale: "This connection was appealed and removed, so it can't be added again." } : null;
};

/** Cheap checks run in order; add new deterministic tiers here. */
const deterministicTiers: LinkTier[] = [appealHistory];

/** Run the cheap tiers only. A verdict here refuses a tie instantly, without waiting for a model. */
export function deterministicCheck(db: DB, link: LinkCheck): VerificationOutcome | null {
  for (const tier of deterministicTiers) {
    const verdict = tier(db, link);
    if (verdict) return verdict;
  }
  return null;
}

/**
 * Tiered check of a proposed tie, before it reaches the board:
 *   tier 0  deterministic rules above (no model)
 *   tier 1  a `Verifier`: the fact is the passage and the card is the claim. Placeholder approves all today.
 * Later tiers (LLM judge, human review) follow the same shape: return a verdict, or `escalate: true` to go up a tier.
 */
export async function verifyLink(db: DB, link: LinkCheck, verifier: Verifier = approveAllVerifier): Promise<VerificationOutcome> {
  const early = deterministicCheck(db, link);
  if (early) return early;
  const get = db.prepare("SELECT title, summary FROM cards WHERE id = ?");
  const fact = get.get(link.factId) as { title: string; summary: string };
  const card = get.get(link.cardId) as { title: string; summary: string };
  const out = await verifier.check({
    claim: card.title,
    passages: [fact.title, fact.summary].filter(Boolean),
    severity: "low",
    declaredRelation: link.relation,
  });
  if (out.escalate) return { passed: true, inReview: true, rationale: out.rationale };
  return { passed: out.relation === link.relation, rationale: out.rationale };
}
