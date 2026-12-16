import { HttpError } from "../lib/http.js";
import { ownsDocument } from "./documents.js";
import type { DB } from "../db/index.js";
import { assessSeverity } from "../verification/status.js";
import { verifyClaimSource } from "../verification/pipeline.js";
import type { DeclaredRelation, Verifier } from "../verification/types.js";

export type Kind = "fact" | "theory" | "event";

export interface SourceInput {
  url: string;
  title?: string;
  relation: DeclaredRelation;
  quote?: string;
  /** An uploaded PDF. `url` must then be the page it was downloaded from. */
  documentId?: number;
}

export interface NewCard {
  topicId: number;
  userId: number | null;
  kind: Kind;
  title: string;
  summary?: string;
  eventAt?: string;
  body?: object;
  source?: SourceInput;
}

const normalizeUrl = (raw: string) => {
  const u = new URL(raw);
  u.hash = "";
  return u.toString();
};

/** Attach a cited source to a claim and run it through the verification pipeline. */
export async function addSource(db: DB, claimId: number, userId: number | null, input: SourceInput, verifier?: Verifier) {
  if (input.documentId && !ownsDocument(db, input.documentId, userId)) throw new HttpError(400, "Upload the PDF again before citing it");
  const url = normalizeUrl(input.url);
  // Citing the same page twice is refused, and says so when the first citation is still being checked.
  const dup = db
    .prepare(
      `SELECT EXISTS (SELECT 1 FROM verifications v WHERE v.claim_source_id = cs.id) AS checked
       FROM claim_sources cs JOIN sources s ON s.id = cs.source_id WHERE cs.claim_id = ? AND s.url = ?`,
    )
    .get(claimId, url) as { checked: number } | undefined;
  if (dup) throw new HttpError(409, dup.checked ? "That source is already cited on this card" : "That source is already being checked on this card");
  const domain = new URL(url).hostname.replace(/^www\./, "");
  db.prepare("INSERT OR IGNORE INTO sources (url, domain, title) VALUES (?, ?, ?)").run(url, domain, input.title ?? "");
  const source = db.prepare("SELECT id FROM sources WHERE url = ?").get(url) as { id: number };
  const { lastInsertRowid } = db
    .prepare("INSERT INTO claim_sources (claim_id, source_id, relation, quote, document_id, added_by) VALUES (?, ?, ?, ?, ?, ?)")
    .run(claimId, source.id, input.relation, input.quote ?? "", input.documentId ?? null, userId);
  return verifyClaimSource(db, Number(lastInsertRowid), verifier);
}

/** Create a card with its claim, board placement, links and first source, then verify it. */
export async function createCard(db: DB, card: NewCard, verifier?: Verifier) {
  const insert = db.transaction(() => {
    const { lastInsertRowid: cardId } = db
      .prepare("INSERT INTO cards (kind, title, summary, body, event_at, created_by) VALUES (?, ?, ?, ?, ?, ?)")
      .run(card.kind, card.title, card.summary ?? "", JSON.stringify(card.body ?? {}), card.eventAt ?? null, card.userId);
    const { lastInsertRowid: claimId } = db
      .prepare("INSERT INTO claims (card_id, text, severity) VALUES (?, ?, ?)")
      .run(cardId, card.title, assessSeverity(card.title));
    db.prepare("INSERT INTO card_topics (topic_id, card_id) VALUES (?, ?)").run(card.topicId, cardId);
    db.prepare("UPDATE topics SET updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(card.topicId);
    return { cardId: Number(cardId), claimId: Number(claimId) };
  });
  const ids = insert();
  const outcome = card.source ? await addSource(db, ids.claimId, card.userId, card.source, verifier) : null;
  return { ...ids, outcome };
}
