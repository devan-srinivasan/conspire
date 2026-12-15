import { createHash, randomBytes } from "node:crypto";
import type { DB } from "../db/index.js";
import { config } from "../config.js";
import type { Mailer } from "../lib/mailer.js";

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const RESEND_COOLDOWN_MS = 60_000;

/** Email a fresh single-use link. Only a hash of the token is stored. Returns false if rate-limited. */
export async function sendVerification(db: DB, mailer: Mailer, user: { id: number; email: string }): Promise<boolean> {
  const last = db.prepare("SELECT MAX(created_at) AS t FROM email_verifications WHERE user_id = ?").get(user.id) as { t: number | null };
  if (last.t && Date.now() - last.t < RESEND_COOLDOWN_MS) return false;
  const token = randomBytes(32).toString("base64url");
  const now = Date.now();
  db.prepare("DELETE FROM email_verifications WHERE user_id = ?").run(user.id);
  db.prepare("INSERT INTO email_verifications (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)").run(
    sha256(token), user.id, now, now + config.verifyHours * 3_600_000,
  );
  await mailer.send(
    user.email,
    "Confirm your Redstring email",
    `Confirm your email to finish creating your account:\n\n${config.appUrl}/verify?token=${token}\n\nThis link expires in ${config.verifyHours} hours. If you didn't sign up, ignore this email.`,
  );
  return true;
}

/** Consume a token and mark the email verified. Returns the user, or null if invalid/expired. */
export function consumeVerification(db: DB, token: string): { id: number; username: string } | null {
  const row = db.prepare("SELECT user_id FROM email_verifications WHERE token_hash = ? AND expires_at > ?").get(sha256(token), Date.now()) as
    | { user_id: number }
    | undefined;
  if (!row) return null;
  db.prepare("UPDATE users SET email_verified_at = CURRENT_TIMESTAMP WHERE id = ?").run(row.user_id);
  db.prepare("DELETE FROM email_verifications WHERE user_id = ?").run(row.user_id);
  return db.prepare("SELECT id, username FROM users WHERE id = ?").get(row.user_id) as { id: number; username: string };
}
