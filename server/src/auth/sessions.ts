import { createHash, randomBytes } from "node:crypto";
import type { CookieOptions, Request, RequestHandler, Response } from "express";
import type { DB } from "../db/index.js";
import { config } from "../config.js";
import { HttpError } from "../lib/http.js";

export interface AuthUser {
  id: number;
  username: string;
}

declare module "express-serve-static-core" {
  interface Request {
    user?: AuthUser;
  }
}

const COOKIE = "rs_session";
const DAY_MS = 86_400_000;
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

const cookieOptions: CookieOptions = {
  httpOnly: true, // not readable by page scripts
  sameSite: "lax", // not sent on cross-site POSTs
  secure: config.isProd,
  path: "/",
};

/** Create a session and set the cookie. Only a hash of the token is stored. */
export function startSession(db: DB, res: Response, userId: number) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = Date.now() + config.sessionDays * DAY_MS;
  db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").run(sha256(token), userId, expiresAt);
  res.cookie(COOKIE, token, { ...cookieOptions, maxAge: config.sessionDays * DAY_MS });
}

export function endSession(db: DB, req: Request, res: Response) {
  const token = req.cookies?.[COOKIE];
  if (typeof token === "string") db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256(token));
  res.clearCookie(COOKIE, cookieOptions);
}

/** Attach req.user when a valid session cookie is present. Never rejects. */
export const loadUser = (db: DB): RequestHandler => (req, _res, next) => {
  const token = req.cookies?.[COOKIE];
  if (typeof token === "string") {
    const row = db
      .prepare(
        `SELECT u.id, u.username FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.expires_at > ?`,
      )
      .get(sha256(token), Date.now()) as AuthUser | undefined;
    if (row) req.user = row;
  }
  next();
};

export const requireUser: RequestHandler = (req, _res, next) => {
  if (!req.user) throw new HttpError(401, "Sign in required");
  next();
};

/** Defence in depth next to SameSite: reject state-changing requests from other origins. */
export const sameOriginOnly: RequestHandler = (req, _res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origin = req.get("origin");
  if (origin && new URL(origin).host !== req.get("host") && !config.webOrigins.includes(origin)) {
    throw new HttpError(403, "Cross-origin request blocked");
  }
  next();
};
