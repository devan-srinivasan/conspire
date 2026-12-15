import type { DB } from "../db/index.js";
import { looksLikePdf, sha256Hex } from "../services/documents.js";
import type { VerificationOutcome } from "./pipeline.js";

/**
 * Tier 0 for an uploaded PDF, no model needed: the stored bytes must still be a PDF and
 * match their recorded hash. (A real version also fetches `originUrl`, and checks that
 * the origin hosts the same file or a page that links to it.)
 */
export function checkDocument(db: DB, documentId: number): VerificationOutcome | null {
  const doc = db.prepare("SELECT sha256, data FROM documents WHERE id = ?").get(documentId) as { sha256: string; data: Buffer } | undefined;
  if (!doc || !looksLikePdf(doc.data) || sha256Hex(doc.data) !== doc.sha256) {
    return { passed: false, rationale: "The uploaded file is not a valid PDF." };
  }
  return null;
}

/** Sources the AI cannot settle wait here for a human reviewer. */
export function queueForReview(db: DB, claimSourceId: number, reason: string) {
  db.prepare("INSERT INTO review_queue (claim_source_id, reason) VALUES (?, ?)").run(claimSourceId, reason);
}
