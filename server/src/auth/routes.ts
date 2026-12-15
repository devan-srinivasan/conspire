import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import type { DB } from "../db/index.js";
import { HttpError, parse } from "../lib/http.js";
import { hashPassword, verifyPassword } from "../lib/password.js";
import type { Mailer } from "../lib/mailer.js";
import { endSession, startSession } from "./sessions.js";
import { consumeVerification, sendVerification } from "./verification.js";

const credentials = z.object({
  username: z.string().regex(/^[a-zA-Z0-9_]{3,20}$/, "Username must be 3-20 letters, numbers or underscores"),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
});
const signup = credentials.extend({
  email: z.string().trim().toLowerCase().email("Enter a valid email address").max(254),
});
const login = z.object({ username: z.string().max(40), password: z.string().max(128) });

// Throwaway hash so unknown usernames cost the same time as wrong passwords.
const dummyHash = hashPassword("not-a-real-password");

export function authRoutes(db: DB, mailer: Mailer) {
  const router = Router();
  router.use(rateLimit({ windowMs: 15 * 60_000, limit: 30, standardHeaders: true, legacyHeaders: false }));

  // Stricter than the general limit: signup and resend are what bots hammer.
  const strict = rateLimit({ windowMs: 60 * 60_000, limit: 10, standardHeaders: true, legacyHeaders: false });

  router.get("/session", (req, res) => res.json({ user: req.user ?? null }));

  // Creates an unverified account and emails a link. No session until the email is confirmed.
  router.post("/signup", strict, async (req, res) => {
    const { username, password, email } = parse(signup, req.body);
    if (db.prepare("SELECT 1 FROM users WHERE username = ?").get(username)) throw new HttpError(409, "That username is taken");
    if (db.prepare("SELECT 1 FROM users WHERE email = ?").get(email)) throw new HttpError(409, "That email already has an account");
    const hash = await hashPassword(password);
    const { lastInsertRowid } = db
      .prepare("INSERT INTO users (username, password_hash, email) VALUES (?, ?, ?)")
      .run(username, hash, email);
    await sendVerification(db, mailer, { id: Number(lastInsertRowid), email });
    res.status(201).json({ verify: true });
  });

  router.post("/verify", async (req, res) => {
    const { token } = parse(z.object({ token: z.string().min(10).max(100) }), req.body);
    const user = consumeVerification(db, token);
    if (!user) throw new HttpError(400, "This link is invalid or has expired. Request a new one.");
    startSession(db, res, user.id);
    res.json({ user });
  });

  // Always answers 204 so it can't be used to discover which usernames exist.
  router.post("/resend", strict, async (req, res) => {
    const { username } = parse(z.object({ username: z.string().max(40) }), req.body);
    const u = db.prepare("SELECT id, email FROM users WHERE username = ? AND email_verified_at IS NULL AND email IS NOT NULL").get(username) as
      | { id: number; email: string }
      | undefined;
    if (u) await sendVerification(db, mailer, u);
    res.status(204).end();
  });

  router.post("/login", async (req, res) => {
    const { username, password } = parse(login, req.body);
    const row = db.prepare("SELECT id, username, password_hash, email_verified_at FROM users WHERE username = ?").get(username) as
      | { id: number; username: string; password_hash: string; email_verified_at: string | null }
      | undefined;
    const ok = await verifyPassword(password, row?.password_hash ?? (await dummyHash));
    if (!row || !ok) throw new HttpError(401, "Wrong username or password");
    if (!row.email_verified_at) throw new HttpError(403, "Confirm your email first. Check your inbox for the link.");
    startSession(db, res, row.id);
    res.json({ user: { id: row.id, username: row.username } });
  });

  router.post("/logout", (req, res) => {
    endSession(db, req, res);
    res.status(204).end();
  });

  return router;
}
