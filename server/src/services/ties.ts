import type { DB } from "../db/index.js";
import { HttpError } from "../lib/http.js";
import { verifyLink, type LinkCheck } from "../verification/link.js";
import type { Verifier } from "../verification/types.js";

export interface TieResult { status: "verified" | "in_review"; rationale: string }

/**
 * Tie a fact to a card with a string: structural rules first, then the verification tiers
 * (appeal history, then the verifier), and only then is the string stored.
 */
export async function tieFact(db: DB, link: LinkCheck, userId: number, verifier?: Verifier): Promise<TieResult> {
  const { factId, cardId, relation } = link;
  const fact = db.prepare("SELECT kind FROM cards WHERE id = ?").get(factId) as { kind: string } | undefined;
  if (!fact || fact.kind !== "fact") throw new HttpError(400, "Only facts can be tied as evidence");
  if (factId === cardId) throw new HttpError(400, "A card can't be tied to itself");
  const shared = db
    .prepare("SELECT 1 FROM card_topics a JOIN card_topics b ON a.topic_id = b.topic_id WHERE a.card_id = ? AND b.card_id = ?")
    .get(cardId, factId);
  if (!shared) throw new HttpError(400, "Both cards must be on the same topic");
  const existing = db
    .prepare("SELECT 1 FROM edges WHERE (from_card_id = ? AND to_card_id = ?) OR (from_card_id = ? AND to_card_id = ?)")
    .get(factId, cardId, cardId, factId);
  if (existing) throw new HttpError(409, "Those cards are already tied together");

  const outcome = await verifyLink(db, link, verifier);
  if (!outcome.passed) throw new HttpError(422, `That tie didn't pass verification: ${outcome.rationale}`);
  const status = outcome.inReview ? "in_review" : "verified";
  db.prepare("INSERT INTO edges (from_card_id, to_card_id, relation, created_by, status) VALUES (?, ?, ?, ?, ?)").run(factId, cardId, relation, userId, status);
  return { status, rationale: outcome.rationale };
}
