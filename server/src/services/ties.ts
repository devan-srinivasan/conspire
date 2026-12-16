import type { DB } from "../db/index.js";
import { HttpError } from "../lib/http.js";
import { deterministicCheck, verifyLink, type LinkCheck } from "../verification/link.js";
import type { Verifier } from "../verification/types.js";

export interface TieResult { status: "verified" | "in_review" | "rejected"; rationale: string }
export interface TieStart {
  id: number;
  /** Resolves once the verification tiers have finished and the string's status is final (or waiting on a human). */
  settled: Promise<TieResult>;
}

/**
 * Start tying a fact to a card. Structural rules and the cheap deterministic tiers answer immediately
 * (an HttpError); otherwise the string is stored as `pending`, shown on the board, and the verifier runs
 * in the background. Because a model can be slow, the caller does not wait on `settled`.
 */
export function tieFact(db: DB, link: LinkCheck, userId: number, verifier?: Verifier): TieStart {
  const { factId, cardId, relation } = link;
  const fact = db.prepare("SELECT kind FROM cards WHERE id = ?").get(factId) as { kind: string } | undefined;
  if (!fact || fact.kind !== "fact") throw new HttpError(400, "Only facts can be tied as evidence");
  if (factId === cardId) throw new HttpError(400, "A card can't be tied to itself");
  const shared = db
    .prepare("SELECT 1 FROM card_topics a JOIN card_topics b ON a.topic_id = b.topic_id WHERE a.card_id = ? AND b.card_id = ?")
    .get(cardId, factId);
  if (!shared) throw new HttpError(400, "Both cards must be on the same topic");

  const pair = [factId, cardId, cardId, factId];
  const existing = db
    .prepare("SELECT status FROM edges WHERE status != 'rejected' AND ((from_card_id = ? AND to_card_id = ?) OR (from_card_id = ? AND to_card_id = ?))")
    .get(...pair) as { status: string } | undefined;
  if (existing) throw new HttpError(409, existing.status === "verified" ? "Those cards are already tied together" : "That connection is already being checked");

  const early = deterministicCheck(db, link);
  if (early && !early.passed) throw new HttpError(422, `That tie didn't pass verification: ${early.rationale}`);

  // An earlier attempt that was rejected makes way for this one.
  db.prepare("DELETE FROM edges WHERE status = 'rejected' AND ((from_card_id = ? AND to_card_id = ?) OR (from_card_id = ? AND to_card_id = ?))").run(...pair);
  const { lastInsertRowid } = db
    .prepare("INSERT INTO edges (from_card_id, to_card_id, relation, created_by, status) VALUES (?, ?, ?, ?, 'pending')")
    .run(factId, cardId, relation, userId);
  const id = Number(lastInsertRowid);
  return { id, settled: settle(db, id, link, userId, verifier) };
}

/** Run the full verification and record the outcome on the string. */
async function settle(db: DB, edgeId: number, link: LinkCheck, userId: number, verifier?: Verifier): Promise<TieResult> {
  let result: TieResult;
  try {
    const outcome = await verifyLink(db, link, verifier);
    result = { status: !outcome.passed ? "rejected" : outcome.inReview ? "in_review" : "verified", rationale: outcome.rationale };
  } catch (e) {
    console.error(e);
    // A check that crashed is not a verdict on the tie: hand it to a human rather than lose it.
    result = { status: "in_review", rationale: "The automatic check could not finish, so a reviewer will look at this tie." };
  }
  db.prepare("UPDATE edges SET status = ?, rationale = ? WHERE id = ? AND status = 'pending'").run(result.status, result.rationale, edgeId);
  if (result.status === "rejected") {
    const titles = db
      .prepare("SELECT (SELECT title FROM cards WHERE id = ?) AS fact, (SELECT title FROM cards WHERE id = ?) AS card")
      .get(link.factId, link.cardId) as { fact: string; card: string };
    db.prepare("INSERT INTO submissions (user_id, card_id, title, kind, status, reason) VALUES (?, ?, ?, 'tie', 'rejected', ?)").run(
      userId, link.cardId, `Tie: ${titles.fact} → ${titles.card}`, result.rationale,
    );
  }
  return result;
}

/** Ties still pending when the server stopped (a restart mid-check) are checked again. */
export function resumePendingTies(db: DB) {
  const rows = db.prepare("SELECT id, from_card_id, to_card_id, relation, created_by FROM edges WHERE status = 'pending'").all() as {
    id: number; from_card_id: number; to_card_id: number; relation: "supports" | "contradicts"; created_by: number;
  }[];
  for (const r of rows) void settle(db, r.id, { factId: r.from_card_id, cardId: r.to_card_id, relation: r.relation }, r.created_by);
}
