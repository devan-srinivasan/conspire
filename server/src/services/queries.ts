import type { DB } from "../db/index.js";
import { placeholderSummarizer, type TopicSummary } from "./summary.js";

const parseJson = (s: string) => {
  try { return JSON.parse(s); } catch { return {}; }
};

export function listTopics(db: DB, opts: { filter: string; q?: string; userId?: number }) {
  const where: string[] = [];
  const params: unknown[] = [];
  if (opts.q) {
    where.push("(t.title LIKE ? ESCAPE '\\' OR t.description LIKE ? ESCAPE '\\')");
    const like = `%${opts.q.replace(/[\\%_]/g, "\\$&")}%`;
    params.push(like, like);
  }
  if (opts.filter === "following") {
    where.push("t.id IN (SELECT topic_id FROM follows WHERE user_id = ?)");
    params.push(opts.userId ?? -1);
  }
  const order = opts.filter === "recent" ? "t.updated_at DESC" : opts.filter === "trending" ? "cards DESC, t.id" : "t.id";
  const rows = db
    .prepare(
      `SELECT t.id, t.slug, t.title, t.description,
         (SELECT COUNT(*) FROM card_topics ct WHERE ct.topic_id = t.id) AS cards,
         (SELECT COUNT(*) FROM card_topics ct JOIN cards c ON c.id = ct.card_id WHERE ct.topic_id = t.id AND c.kind = 'fact') AS facts,
         (SELECT COUNT(*) FROM card_topics ct JOIN cards c ON c.id = ct.card_id WHERE ct.topic_id = t.id AND c.kind = 'theory') AS theories,
         (SELECT COUNT(*) FROM card_topics ct JOIN cards c ON c.id = ct.card_id WHERE ct.topic_id = t.id AND c.kind = 'event') AS events
       FROM topics t ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY ${order} LIMIT 100`,
    )
    .all(...params) as any[];
  return rows.map(({ cards: _c, facts, theories, events, ...t }) => ({ ...t, counts: { fact: facts, theory: theories, event: events } }));
}

/** "Where the evidence stands": a summary of each theory built only from cards whose sources check out. */
function summarizeTopic(cards: { id: number; kind: string; title: string; verdict: string }[], edges: { from: number; to: number; relation: string }[]): TopicSummary | null {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const theories = cards.filter((c) => c.kind === "theory").map((t) => ({
    title: t.title,
    supportedBy: edges.flatMap((e) => {
      const other = byId.get(e.from === t.id ? e.to : e.to === t.id ? e.from : -1);
      if (!other || other.kind === "theory" || other.verdict !== "supported") return [];
      const points = e.relation === "contradicts" ? "against" : e.relation === "supports" ? "for" : "related";
      return [{ title: other.title, kind: other.kind, points } as const];
    }),
  }));
  return theories.length ? { text: placeholderSummarizer.summarize(theories), placeholder: true } : null;
}

export function getTopic(db: DB, slug: string, userId?: number) {
  const topic = db.prepare("SELECT id, slug, title, description, updated_at FROM topics WHERE slug = ?").get(slug) as any;
  if (!topic) return null;
  const cards = db
    .prepare(
      `SELECT c.id, c.kind, c.title, c.summary, c.event_at AS eventAt, c.verdict,
         (SELECT COUNT(*) FROM claims cl JOIN claim_sources cs ON cs.claim_id = cl.id WHERE cl.card_id = c.id) AS sourceCount,
         (SELECT COUNT(*) FROM votes v WHERE v.card_id = c.id AND v.value = 1) AS upvotes,
         (SELECT COUNT(*) FROM votes v WHERE v.card_id = c.id AND v.value = -1) AS downvotes,
         COALESCE((SELECT v.value FROM votes v WHERE v.card_id = c.id AND v.user_id = ?), 0) AS myVote
       FROM card_topics ct JOIN cards c ON c.id = ct.card_id WHERE ct.topic_id = ? ORDER BY c.id`,
    )
    .all(userId ?? -1, topic.id) as any[];
  const edges = db
    .prepare(
      `SELECT e.id, e.from_card_id AS "from", e.to_card_id AS "to", e.relation, e.status,
         EXISTS (SELECT 1 FROM appeals a WHERE a.edge_id = e.id) AS appealed
       FROM edges e
       WHERE e.status IN ('pending', 'verified', 'in_review')
         AND e.from_card_id IN (SELECT card_id FROM card_topics WHERE topic_id = ?)
         AND e.to_card_id IN (SELECT card_id FROM card_topics WHERE topic_id = ?)`,
    )
    .all(topic.id, topic.id);
  const { followers } = db.prepare("SELECT COUNT(*) AS followers FROM follows WHERE topic_id = ?").get(topic.id) as any;
  const following = userId ? !!db.prepare("SELECT 1 FROM follows WHERE user_id = ? AND topic_id = ?").get(userId, topic.id) : false;
  const { id: _id, ...publicTopic } = topic;
  return { topic: publicTopic, followers, following, summary: summarizeTopic(cards, (edges as any[]).filter((e) => e.status === "verified")), cards, edges: (edges as any[]).map((e) => ({ ...e, appealed: !!e.appealed })) };
}

export function getCard(db: DB, id: number) {
  const card = db
    .prepare("SELECT id, kind, title, summary, body, event_at AS eventAt, verdict, created_at AS createdAt, created_by FROM cards WHERE id = ?")
    .get(id) as any;
  if (!card) return null;
  const claim = db.prepare("SELECT id, text, severity, status, last_verified_at AS lastVerifiedAt FROM claims WHERE card_id = ?").get(id) as any;
  const sources = db
    .prepare(
      `SELECT s.url, s.domain, s.title, cs.relation, cs.quote, cs.document_id AS documentId, d.name AS documentName, d.size_bytes AS documentSize,
         (SELECT v.result FROM verifications v WHERE v.claim_source_id = cs.id ORDER BY v.id DESC LIMIT 1) AS result,
         (SELECT v.rationale FROM verifications v WHERE v.claim_source_id = cs.id ORDER BY v.id DESC LIMIT 1) AS rationale,
         (SELECT v.tier FROM verifications v WHERE v.claim_source_id = cs.id ORDER BY v.id DESC LIMIT 1) AS tier
       FROM claim_sources cs JOIN sources s ON s.id = cs.source_id LEFT JOIN documents d ON d.id = cs.document_id WHERE cs.claim_id = ? ORDER BY cs.id`,
    )
    .all(claim.id);
  // Neighbours in either direction; relation text reads as "this neighbour <relation> this card".
  const linked = db
    .prepare(
      `SELECT c.id, c.kind, c.title, c.verdict, e.relation,
         (SELECT COUNT(*) FROM claims cl JOIN claim_sources cs ON cs.claim_id = cl.id WHERE cl.card_id = c.id) AS sourceCount
       FROM edges e JOIN cards c ON c.id = CASE WHEN e.from_card_id = ? THEN e.to_card_id ELSE e.from_card_id END
       WHERE e.status = 'verified' AND (e.from_card_id = ? OR e.to_card_id = ?)`,
    )
    .all(id, id, id);
  const topic = db
    .prepare("SELECT t.slug, t.title FROM card_topics ct JOIN topics t ON t.id = ct.topic_id WHERE ct.card_id = ? LIMIT 1")
    .get(id);
  const author = card.created_by ? (db.prepare("SELECT username FROM users WHERE id = ?").get(card.created_by) as any)?.username : null;
  const { body, created_by: _cb, ...rest } = card;
  return { card: { ...rest, ...parseJson(body), author }, claim, sources, linked, topic };
}

export function getProfile(db: DB, userId: number) {
  const user = db.prepare("SELECT id, username, email, created_at AS createdAt FROM users WHERE id = ?").get(userId);
  const submissions = db
    .prepare(
      `SELECT s.id, s.card_id AS cardId, s.title, s.kind, s.status, s.reason, s.created_at AS createdAt, t.title AS topic
       FROM submissions s LEFT JOIN topics t ON t.id = s.topic_id WHERE s.user_id = ? ORDER BY s.id DESC LIMIT 100`,
    )
    .all(userId);
  const follows = db
    .prepare("SELECT t.slug, t.title FROM follows f JOIN topics t ON t.id = f.topic_id WHERE f.user_id = ? ORDER BY t.title")
    .all(userId);
  return { user, submissions, follows };
}

export function search(db: DB, q: string) {
  const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  return {
    topics: listTopics(db, { filter: "all", q }),
    cards: db
      .prepare(
        `SELECT c.id, c.kind, c.title, c.verdict FROM cards c
         WHERE c.title LIKE ? ESCAPE '\\' OR c.summary LIKE ? ESCAPE '\\' LIMIT 20`,
      )
      .all(like, like),
    sources: db
      .prepare("SELECT title, url, domain FROM sources WHERE title LIKE ? ESCAPE '\\' OR domain LIKE ? ESCAPE '\\' LIMIT 20")
      .all(like, like),
  };
}
