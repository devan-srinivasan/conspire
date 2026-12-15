import type { ErrorRequestHandler } from "express";
import { ZodError, type ZodTypeAny, z } from "zod";

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Parse untrusted input with a zod schema; failures become a 400. */
export function parse<T extends ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new HttpError(400, result.error.issues.map((i) => i.message).join("; "));
  }
  return result.data;
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) return void res.status(err.status).json({ error: err.message });
  if (err instanceof ZodError) return void res.status(400).json({ error: "Invalid input" });
  if (err?.type === "entity.too.large") return void res.status(413).json({ error: "Too large" });
  if (err instanceof SyntaxError) return void res.status(400).json({ error: "Invalid JSON" });
  console.error(err); // never leak internals to the client
  res.status(500).json({ error: "Something went wrong" });
};

export const slugify = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "topic";
