import Database from "better-sqlite3";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "../config.js";

export type DB = Database.Database;

/** Open (and migrate) a database. Pass ":memory:" for tests. */
export function openDb(path = config.dbPath): DB {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(readFileSync(fileURLToPath(new URL("./schema.sql", import.meta.url)), "utf8"));
  // Older dev databases predate these columns.
  addColumn(db, "users", "email_verified_at", "TEXT");
  addColumn(db, "edges", "status", "TEXT NOT NULL DEFAULT 'verified'"); // pending | verified | in_review | rejected
  addColumn(db, "edges", "rationale", "TEXT NOT NULL DEFAULT ''");
  addColumn(db, "claim_sources", "document_id", "INTEGER REFERENCES documents(id)");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email COLLATE NOCASE)");
  return db;
}

function addColumn(db: DB, table: string, column: string, ddl: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
}
