import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS posts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  source_type  TEXT NOT NULL CHECK (source_type IN ('url','markdown')),
  source_url   TEXT,
  title        TEXT NOT NULL,
  content      TEXT NOT NULL,
  created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS variants (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id          INTEGER NOT NULL REFERENCES posts(id),
  platform         TEXT NOT NULL,
  text             TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'draft'
                   CHECK (status IN ('draft','approved','rejected','published')),
  origin           TEXT NOT NULL CHECK (origin IN ('generated','manual')),
  rejection_reason TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);

-- The durable job store: one row per calendar slot.
CREATE TABLE IF NOT EXISTS slots (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  variant_id      INTEGER NOT NULL REFERENCES variants(id),
  scheduled_at    TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  status          TEXT NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending','in_progress','published','failed','needs_review','cancelled')),
  next_attempt_at TEXT NOT NULL,
  attempts        INTEGER NOT NULL DEFAULT 0,
  locked_by       TEXT,
  locked_at       TEXT,
  note            TEXT,
  created_at      TEXT NOT NULL,
  UNIQUE (variant_id, scheduled_at)
);
CREATE INDEX IF NOT EXISTS slots_due ON slots (status, next_attempt_at);

-- Publish history: every attempt, whatever its result.
CREATE TABLE IF NOT EXISTS publish_attempts (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  slot_id         INTEGER NOT NULL REFERENCES slots(id),
  idempotency_key TEXT NOT NULL,
  adapter         TEXT,
  trigger         TEXT NOT NULL,
  status          TEXT NOT NULL
                  CHECK (status IN ('claimed','sending','success','failed','unknown',
                                    'interrupted','duplicate_skipped','blocked')),
  external_id     TEXT,
  url             TEXT,
  error           TEXT,
  started_at      TEXT NOT NULL,
  finished_at     TEXT
);

-- The exactly-once ledger: the primary key makes a second success impossible.
CREATE TABLE IF NOT EXISTS publications (
  idempotency_key TEXT PRIMARY KEY,
  slot_id         INTEGER NOT NULL REFERENCES slots(id),
  variant_id      INTEGER NOT NULL REFERENCES variants(id),
  adapter         TEXT NOT NULL,
  external_id     TEXT,
  url             TEXT,
  published_at    TEXT NOT NULL
);

-- Where the mock adapters record what they would have posted.
CREATE TABLE IF NOT EXISTS mock_posts (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  adapter         TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  text            TEXT NOT NULL,
  created_at      TEXT NOT NULL
);
`;

export function openDb(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  return db;
}

// Run fn inside one write transaction. fn must be synchronous.
export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export const now = () => new Date().toISOString();
