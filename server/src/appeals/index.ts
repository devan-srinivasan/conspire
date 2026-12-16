import type { DB } from "../db/index.js";
import { HttpError } from "../lib/http.js";
import { approveAllAppeals } from "./placeholder.js";
import type { AppealReviewer } from "./types.js";

export interface AppealResult { status: "approved" | "rejected" | "in_review"; decision: string }

/** Record an appeal against a string, let the reviewer triage it, and take the string down if it is upheld. */
export async function submitAppeal(db: DB, edgeId: number, userId: number, reason: string, reviewer: AppealReviewer = approveAllAppeals): Promise<AppealResult> {
  const edge = db
    .prepare(
      `SELECT e.id, e.status, e.from_card_id, e.to_card_id, e.relation, f.title AS fromTitle, t.title AS toTitle
       FROM edges e JOIN cards f ON f.id = e.from_card_id JOIN cards t ON t.id = e.to_card_id WHERE e.id = ?`,
    )
    .get(edgeId) as { id: number; status: string; from_card_id: number; to_card_id: number; relation: string; fromTitle: string; toTitle: string } | undefined;
  if (!edge) throw new HttpError(404, "That string no longer exists");
  if (edge.status !== "verified") throw new HttpError(409, "This string is still being checked");
  // A string is appealed once: while it waits for a reviewer, or after it was reviewed and kept.
  if (db.prepare("SELECT 1 FROM appeals WHERE edge_id = ?").get(edgeId)) throw new HttpError(409, "This string has already been appealed");

  const verdict = await reviewer.review({ edge: { id: edge.id, fromTitle: edge.fromTitle, toTitle: edge.toTitle, relation: edge.relation }, reason });
  const status = verdict.decision === "uphold" ? "approved" : verdict.decision === "reject" ? "rejected" : "in_review";
  db.transaction(() => {
    db.prepare("INSERT INTO appeals (edge_id, from_card_id, to_card_id, user_id, reason, status, decision) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
      edge.id, edge.from_card_id, edge.to_card_id, userId, reason, status, verdict.rationale,
    );
    if (status === "approved") db.prepare("DELETE FROM edges WHERE id = ?").run(edge.id);
  })();
  return { status, decision: verdict.rationale };
}
