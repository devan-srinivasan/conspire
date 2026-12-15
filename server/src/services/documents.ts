import { createHash } from "node:crypto";
import type { DB } from "../db/index.js";

export const MAX_PDF_BYTES = 10 * 1024 * 1024;

/** Cheap structural check: PDF header up front and an end marker near the tail. */
export function looksLikePdf(data: Buffer): boolean {
  return data.length > 16 && data.subarray(0, 5).toString("latin1") === "%PDF-" && data.subarray(-1024).toString("latin1").includes("%%EOF");
}

export const sha256Hex = (data: Buffer) => createHash("sha256").update(data).digest("hex");

/** Store a PDF (deduplicated by content hash) and return its id. */
export function storeDocument(db: DB, data: Buffer, name: string, userId: number): number {
  const hash = sha256Hex(data);
  db.prepare("INSERT OR IGNORE INTO documents (sha256, name, size_bytes, data, uploaded_by) VALUES (?, ?, ?, ?, ?)").run(
    hash, name, data.length, data, userId,
  );
  return (db.prepare("SELECT id FROM documents WHERE sha256 = ?").get(hash) as { id: number }).id;
}

/** A document may be attached only by the person who uploaded it, and only once it exists. */
export const ownsDocument = (db: DB, documentId: number, userId: number | null) =>
  !!db.prepare("SELECT 1 FROM documents WHERE id = ? AND uploaded_by IS ?").get(documentId, userId);
