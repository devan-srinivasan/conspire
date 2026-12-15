-- Placeholder local database (SQLite). The shapes follow the build plan so a move to
-- Postgres is a driver swap: only db/index.ts and the SQL dialect details change.

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  email         TEXT UNIQUE COLLATE NOCASE, -- required, one account per address
  email_verified_at TEXT,                   -- null until the emailed link is used
  created_at    TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS email_verifications (
  token_hash TEXT PRIMARY KEY,              -- sha256 of the emailed token
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,              -- unix ms, for resend cooldown
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,              -- sha256 of the cookie value
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL               -- unix ms
);

CREATE TABLE IF NOT EXISTS topics (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  slug        TEXT NOT NULL UNIQUE,
  title       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_by  INTEGER REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS cards (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  kind       TEXT NOT NULL CHECK (kind IN ('fact','theory','event')),
  title      TEXT NOT NULL,
  summary    TEXT NOT NULL DEFAULT '',
  body       TEXT NOT NULL DEFAULT '{}',    -- JSON, e.g. {"arguments":[{"quote","rebuttal"}]}
  event_at   TEXT,                          -- ISO date or partial date (YYYY, YYYY-MM)
  verdict    TEXT NOT NULL DEFAULT 'pending', -- derived, see verification/status.ts
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS card_topics (
  topic_id INTEGER NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  card_id  INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  x REAL, y REAL,                           -- saved board position (null = auto layout)
  PRIMARY KEY (topic_id, card_id)
);

CREATE TABLE IF NOT EXISTS claims (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id          INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  text             TEXT NOT NULL,
  severity         TEXT NOT NULL DEFAULT 'low' CHECK (severity IN ('low','medium','high')),
  status           TEXT NOT NULL DEFAULT 'unreviewed',
  last_verified_at TEXT
);

CREATE TABLE IF NOT EXISTS sources (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  url    TEXT NOT NULL UNIQUE,
  domain TEXT NOT NULL,
  title  TEXT NOT NULL DEFAULT ''
);

-- Uploaded PDFs. Placeholder storage in the DB; a real deployment would use object storage.
CREATE TABLE IF NOT EXISTS documents (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  sha256      TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL DEFAULT '',
  size_bytes  INTEGER NOT NULL,
  data        BLOB NOT NULL,
  uploaded_by INTEGER REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS claim_sources (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  claim_id  INTEGER NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  source_id INTEGER NOT NULL REFERENCES sources(id),
  relation  TEXT NOT NULL CHECK (relation IN ('supports','contradicts','context')),
  quote     TEXT NOT NULL DEFAULT '',
  document_id INTEGER REFERENCES documents(id), -- optional uploaded PDF; `sources.url` is where it came from
  added_by  INTEGER REFERENCES users(id),
  UNIQUE (claim_id, source_id)
);

CREATE TABLE IF NOT EXISTS verifications (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  claim_source_id INTEGER NOT NULL REFERENCES claim_sources(id) ON DELETE CASCADE,
  tier            INTEGER NOT NULL,
  verifier        TEXT NOT NULL,
  result          TEXT NOT NULL CHECK (result IN ('pass','fail')),
  confidence      REAL NOT NULL,
  rationale       TEXT NOT NULL DEFAULT '',
  created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Sources the AI could not settle; a human reviewer works through these.
CREATE TABLE IF NOT EXISTS review_queue (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  claim_source_id INTEGER NOT NULL REFERENCES claim_sources(id) ON DELETE CASCADE,
  reason          TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
  created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS edges (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  from_card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  to_card_id   INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  relation     TEXT NOT NULL CHECK (relation IN ('supports','contradicts','caused','part_of','related')),
  created_by   INTEGER REFERENCES users(id),
  UNIQUE (from_card_id, to_card_id)
);

-- One up (+1) or down (-1) vote per user per card.
CREATE TABLE IF NOT EXISTS votes (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  value   INTEGER NOT NULL CHECK (value IN (-1, 1)),
  PRIMARY KEY (user_id, card_id)
);

-- Challenges to a string. Kept after the string is gone, so the edge is a plain number, not a foreign key.
CREATE TABLE IF NOT EXISTS appeals (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  edge_id    INTEGER NOT NULL,
  from_card_id INTEGER NOT NULL,
  to_card_id INTEGER NOT NULL,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason     TEXT NOT NULL,
  status     TEXT NOT NULL CHECK (status IN ('approved','rejected','in_review')),
  decision   TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- A user's uploads: each claim they submit, and what became of it.
CREATE TABLE IF NOT EXISTS submissions (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card_id    INTEGER REFERENCES cards(id) ON DELETE SET NULL,
  topic_id   INTEGER REFERENCES topics(id) ON DELETE SET NULL,
  title      TEXT NOT NULL,
  kind       TEXT NOT NULL,
  status     TEXT NOT NULL CHECK (status IN ('accepted','in_review','rejected')),
  reason     TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS follows (
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic_id INTEGER NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, topic_id)
);

CREATE INDEX IF NOT EXISTS idx_card_topics_card ON card_topics(card_id);
CREATE INDEX IF NOT EXISTS idx_claims_card ON claims(card_id);
CREATE INDEX IF NOT EXISTS idx_edges_from ON edges(from_card_id);
CREATE INDEX IF NOT EXISTS idx_edges_to ON edges(to_card_id);
