import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export type Db = Database.Database;

const schema = `
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS groups (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  currency   TEXT NOT NULL,
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- A member is a person in a group. They can be linked to a user account
-- (so that user can see the group) or just be a name, like "Sam (no app)".
CREATE TABLE IF NOT EXISTS members (
  id       INTEGER PRIMARY KEY,
  group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  name     TEXT NOT NULL,
  user_id  INTEGER REFERENCES users(id),
  UNIQUE (group_id, name COLLATE NOCASE),
  UNIQUE (group_id, user_id)
);

CREATE TABLE IF NOT EXISTS expenses (
  id          INTEGER PRIMARY KEY,
  group_id    INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  amount      INTEGER NOT NULL CHECK (amount > 0),
  paid_by     INTEGER NOT NULL REFERENCES members(id),
  split_type  TEXT NOT NULL CHECK (split_type IN ('equal', 'exact', 'percentage')),
  spent_on    TEXT NOT NULL,
  created_by  INTEGER NOT NULL REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS expense_shares (
  expense_id INTEGER NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
  member_id  INTEGER NOT NULL REFERENCES members(id),
  amount     INTEGER NOT NULL CHECK (amount >= 0),
  PRIMARY KEY (expense_id, member_id)
);

-- Money paid back between two members ("settling up").
CREATE TABLE IF NOT EXISTS payments (
  id             INTEGER PRIMARY KEY,
  group_id       INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  from_member_id INTEGER NOT NULL REFERENCES members(id),
  to_member_id   INTEGER NOT NULL REFERENCES members(id),
  amount         INTEGER NOT NULL CHECK (amount > 0),
  paid_on        TEXT NOT NULL,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (from_member_id <> to_member_id)
);

CREATE INDEX IF NOT EXISTS ix_members_user ON members(user_id);
CREATE INDEX IF NOT EXISTS ix_expenses_group ON expenses(group_id, spent_on);
CREATE INDEX IF NOT EXISTS ix_payments_group ON payments(group_id);
`;

/** Opens (and creates if needed) the database. Use ":memory:" for tests. */
export function openDatabase(path = ":memory:"): Db {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma("foreign_keys = ON");
  if (path !== ":memory:") db.pragma("journal_mode = WAL");
  db.exec(schema);
  return db;
}
