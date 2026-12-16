import express, { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import type { DB } from "../db/index.js";
import { config } from "../config.js";
import { requireUser } from "../auth/sessions.js";
import { HttpError, parse, slugify } from "../lib/http.js";
import { submitAppeal } from "../appeals/index.js";
import { addSource, createCard } from "../services/cards.js";
import { MAX_PDF_BYTES, looksLikePdf, storeDocument } from "../services/documents.js";
import { tieFact } from "../services/ties.js";
import { getCard, getProfile, getTopic, listTopics, search } from "../services/queries.js";

const httpUrl = z.string().trim().max(2000).url().refine((u) => /^https?:\/\//i.test(u), "Links must start with http:// or https://");
const text = (max: number) => z.string().trim().max(max);

const sourceSchema = z.object({
  url: httpUrl,
  title: text(200).optional(),
  relation: z.enum(["supports", "contradicts", "context"]),
  quote: text(1000).optional(),
  documentId: z.number().int().positive().optional(),
});
const newLink = z.object({ cardId: z.number().int().positive(), relation: z.enum(["supports", "contradicts"]) });
const newVote = z.object({ value: z.union([z.literal(1), z.literal(-1), z.literal(0)]) }); // 0 takes the vote back
const newAppeal = z.object({ reason: text(500).min(5, "Tell us briefly why this string is wrong") });
const newTopic = z.object({ title: text(80).min(3), description: text(300).default("") });
const newCard = z.object({
  kind: z.enum(["fact", "theory", "event"]),
  title: text(200).min(5),
  summary: text(500).optional(),
  eventAt: z.string().regex(/^\d{4}(-\d{2}(-\d{2})?)?$/, "Use YYYY, YYYY-MM or YYYY-MM-DD").optional().or(z.literal("").transform(() => undefined)),
  source: sourceSchema,
});

const id = (v: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new HttpError(404, "Not found");
  return n;
};

export function apiRoutes(db: DB) {
  const router = Router();
  const topicId = (slug: string) => {
    const row = db.prepare("SELECT id FROM topics WHERE slug = ?").get(slug) as { id: number } | undefined;
    if (!row) throw new HttpError(404, "Topic not found");
    return row.id;
  };
  // Writes are costlier than reads: cap them per IP.
  const writeLimit = rateLimit({ windowMs: 60_000, limit: config.writesPerMinute, standardHeaders: true, legacyHeaders: false });

  // ---- Reads (public) ----
  router.get("/topics", (req, res) => {
    const q = parse(z.object({ q: text(100).optional(), filter: z.enum(["all", "trending", "recent", "following"]).default("all") }), req.query);
    res.json(listTopics(db, { ...q, userId: req.user?.id }));
  });

  router.get("/topics/:slug", (req, res) => {
    const data = getTopic(db, String(req.params.slug), req.user?.id);
    if (!data) throw new HttpError(404, "Topic not found");
    res.json(data);
  });

  router.get("/cards/:id", (req, res) => {
    const data = getCard(db, id(String(req.params.id)));
    if (!data) throw new HttpError(404, "Card not found");
    res.json(data);
  });

  // Uploaded PDFs are only ever served as downloads, never rendered in our origin.
  router.get("/documents/:id", (req, res) => {
    const doc = db
      .prepare("SELECT name, data FROM documents WHERE id = ? AND id IN (SELECT document_id FROM claim_sources)")
      .get(id(String(req.params.id))) as { name: string; data: Buffer } | undefined;
    if (!doc) throw new HttpError(404, "Document not found");
    res.set({ "Content-Type": "application/pdf", "Content-Disposition": "attachment; filename=\"source.pdf\"", "X-Content-Type-Options": "nosniff" });
    res.send(doc.data);
  });

  router.get("/search", (req, res) => {
    const { q } = parse(z.object({ q: text(100).min(1) }), req.query);
    res.json(search(db, q));
  });

  // ---- Writes (signed in) ----
  router.use(requireUser, writeLimit);

  router.post("/topics", (req, res) => {
    const { title, description } = parse(newTopic, req.body);
    let slug = slugify(title);
    if (db.prepare("SELECT 1 FROM topics WHERE slug = ?").get(slug)) slug += `-${Date.now().toString(36)}`;
    db.prepare("INSERT INTO topics (slug, title, description, created_by) VALUES (?, ?, ?, ?)").run(slug, title, description, req.user!.id);
    res.status(201).json({ slug });
  });

  router.put("/topics/:slug/follow", (req, res) => {
    db.prepare("INSERT OR IGNORE INTO follows (user_id, topic_id) VALUES (?, ?)").run(req.user!.id, topicId(String(req.params.slug)));
    res.status(204).end();
  });
  router.delete("/topics/:slug/follow", (req, res) => {
    db.prepare("DELETE FROM follows WHERE user_id = ? AND topic_id = ?").run(req.user!.id, topicId(String(req.params.slug)));
    res.status(204).end();
  });

  // Step one of citing a PDF: upload the bytes, then cite the returned id (with the page it came from).
  router.post("/documents", express.raw({ type: "application/pdf", limit: MAX_PDF_BYTES }), (req, res) => {
    const data = req.body;
    if (!Buffer.isBuffer(data) || !looksLikePdf(data)) throw new HttpError(400, "That file isn't a valid PDF (max 10 MB)");
    const { name } = parse(z.object({ name: text(200).default("") }), req.query);
    res.status(201).json({ id: storeDocument(db, data, name, req.user!.id) });
  });

  // Tie an existing fact to this card with a string. Only facts can be picked as evidence. Cheap rules
  // answer at once; the verifier then runs in the background while the string shows as pending.
  router.post("/cards/:id/links", (req, res) => {
    const { cardId: factId, relation } = parse(newLink, req.body);
    const tie = tieFact(db, { factId, cardId: id(String(req.params.id)), relation }, req.user!.id);
    tie.settled.catch((e) => console.error(e));
    res.status(202).json({ id: tie.id, status: "pending" });
  });

  // How a string you tied came out (poll while it is pending). Only its author can read the reason.
  router.get("/edges/:id", (req, res) => {
    const edge = db.prepare("SELECT status, rationale FROM edges WHERE id = ? AND created_by = ?").get(id(String(req.params.id)), req.user!.id);
    if (!edge) throw new HttpError(404, "Not found");
    res.json(edge);
  });

  router.put("/cards/:id/vote", (req, res) => {
    const cardId = id(String(req.params.id)), { value } = parse(newVote, req.body);
    if (!db.prepare("SELECT 1 FROM cards WHERE id = ?").get(cardId)) throw new HttpError(404, "Card not found");
    if (value === 0) db.prepare("DELETE FROM votes WHERE user_id = ? AND card_id = ?").run(req.user!.id, cardId);
    else db.prepare("INSERT INTO votes (user_id, card_id, value) VALUES (?, ?, ?) ON CONFLICT (user_id, card_id) DO UPDATE SET value = excluded.value").run(req.user!.id, cardId, value);
    res.json(db.prepare("SELECT COALESCE(SUM(value = 1), 0) AS upvotes, COALESCE(SUM(value = -1), 0) AS downvotes FROM votes WHERE card_id = ?").get(cardId));
  });

  // Challenge a string. The appeal system triages it (today: auto-approve, which removes the string).
  router.post("/edges/:id/appeals", async (req, res) => {
    const { reason } = parse(newAppeal, req.body);
    res.status(201).json(await submitAppeal(db, id(String(req.params.id)), req.user!.id, reason));
  });

  router.post("/topics/:slug/cards", async (req, res) => {
    const input = parse(newCard, req.body);
    const tid = topicId(String(req.params.slug));
    const { cardId, outcome } = await createCard(db, { ...input, topicId: tid, userId: req.user!.id });
    const status = outcome?.passed === false ? "rejected" : outcome?.inReview ? "in_review" : "accepted";
    db.prepare("INSERT INTO submissions (user_id, card_id, topic_id, title, kind, status, reason) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
      req.user!.id, cardId, tid, input.title, input.kind, status, status === "rejected" ? outcome!.rationale : null,
    );
    res.status(201).json({ id: cardId, status });
  });

  router.post("/cards/:id/sources", async (req, res) => {
    const claim = db.prepare("SELECT id FROM claims WHERE card_id = ?").get(id(String(req.params.id))) as { id: number } | undefined;
    if (!claim) throw new HttpError(404, "Card not found");
    try {
      const outcome = await addSource(db, claim.id, req.user!.id, parse(sourceSchema, req.body));
      res.status(201).json({ passed: outcome.passed, inReview: !!outcome.inReview, rationale: outcome.rationale });
    } catch (e: any) {
      if (e?.code === "SQLITE_CONSTRAINT_UNIQUE") throw new HttpError(409, "That source is already cited on this card");
      throw e;
    }
  });

  router.get("/me", (req, res) => res.json(getProfile(db, req.user!.id)));

  return router;
}
