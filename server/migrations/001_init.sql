-- Multi-tenant schema: every business table carries org_id; every query filters on it.

CREATE TABLE organisations (
  id            INTEGER PRIMARY KEY,
  slug          TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  primary_color TEXT NOT NULL DEFAULT '#0f766e',
  settings      TEXT NOT NULL DEFAULT '{}',          -- JSON: approval rules etc.
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE users (
  id            INTEGER PRIMARY KEY,
  org_id        INTEGER NOT NULL REFERENCES organisations(id),
  email         TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('designer','reviewer','marketing','sales')),
  department    TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE projects (
  id         INTEGER PRIMARY KEY,
  org_id     INTEGER NOT NULL REFERENCES organisations(id),
  name       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (org_id, name)
);

-- Immutable: versions are never overwritten or deleted (enforced by triggers below).
CREATE TABLE document_versions (
  id             INTEGER PRIMARY KEY,
  org_id         INTEGER NOT NULL REFERENCES organisations(id),
  project_id     INTEGER NOT NULL REFERENCES projects(id),
  version_number INTEGER NOT NULL,
  filename       TEXT NOT NULL,
  content        TEXT NOT NULL,
  content_sha256 TEXT NOT NULL,
  uploaded_by    INTEGER NOT NULL REFERENCES users(id),
  uploaded_at    TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (project_id, version_number)
);
CREATE TRIGGER document_versions_no_update BEFORE UPDATE ON document_versions
BEGIN SELECT RAISE(ABORT, 'document versions are immutable'); END;
CREATE TRIGGER document_versions_no_delete BEFORE DELETE ON document_versions
BEGIN SELECT RAISE(ABORT, 'document versions are immutable'); END;

-- One AI comparison run between two versions. ai_failed keeps the work so it can be retried.
CREATE TABLE comparisons (
  id                INTEGER PRIMARY KEY,
  org_id            INTEGER NOT NULL REFERENCES organisations(id),
  project_id        INTEGER NOT NULL REFERENCES projects(id),
  from_version_id   INTEGER NOT NULL REFERENCES document_versions(id),
  to_version_id     INTEGER NOT NULL REFERENCES document_versions(id),
  status            TEXT NOT NULL CHECK (status IN ('analysing','ai_failed','ready')),
  error             TEXT,
  model             TEXT,
  attempts          INTEGER NOT NULL DEFAULT 0,
  requested_by      INTEGER NOT NULL REFERENCES users(id),
  created_at        TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at        TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (from_version_id, to_version_id)
);

-- Every call to the AI provider, for cost tracking and daily caps.
CREATE TABLE ai_calls (
  id                INTEGER PRIMARY KEY,
  org_id            INTEGER NOT NULL REFERENCES organisations(id),
  comparison_id     INTEGER NOT NULL REFERENCES comparisons(id),
  ok                INTEGER NOT NULL,
  error             TEXT,
  latency_ms        INTEGER,
  prompt_tokens     INTEGER,
  completion_tokens INTEGER,
  created_at        TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE changes (
  id                INTEGER PRIMARY KEY,
  org_id            INTEGER NOT NULL REFERENCES organisations(id),
  project_id        INTEGER NOT NULL REFERENCES projects(id),
  comparison_id     INTEGER NOT NULL REFERENCES comparisons(id),
  field             TEXT NOT NULL,
  old_value         TEXT NOT NULL,
  new_value         TEXT NOT NULL,
  evidence_old      TEXT NOT NULL,
  evidence_new      TEXT NOT NULL,
  evidence_verified INTEGER NOT NULL,                -- 1 = both quotes found verbatim in the documents
  department        TEXT NOT NULL,
  suggested_action  TEXT NOT NULL,
  certainty         TEXT NOT NULL CHECK (certainty IN ('explicit','inferred','uncertain')),
  certainty_note    TEXT,
  status            TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  created_at        TEXT NOT NULL DEFAULT (datetime('now')),
  decided_at        TEXT
);
CREATE INDEX changes_org_status ON changes (org_id, status);

-- Append-only decision history.
CREATE TABLE decisions (
  id          INTEGER PRIMARY KEY,
  org_id      INTEGER NOT NULL REFERENCES organisations(id),
  change_id   INTEGER NOT NULL REFERENCES changes(id),
  reviewer_id INTEGER NOT NULL REFERENCES users(id),
  decision    TEXT NOT NULL CHECK (decision IN ('approved','rejected')),
  comment     TEXT NOT NULL DEFAULT '',
  decided_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TRIGGER decisions_no_update BEFORE UPDATE ON decisions
BEGIN SELECT RAISE(ABORT, 'decisions are append-only'); END;
CREATE TRIGGER decisions_no_delete BEFORE DELETE ON decisions
BEGIN SELECT RAISE(ABORT, 'decisions are append-only'); END;

CREATE TABLE alerts (
  id         INTEGER PRIMARY KEY,
  org_id     INTEGER NOT NULL REFERENCES organisations(id),
  change_id  INTEGER NOT NULL REFERENCES changes(id),
  department TEXT NOT NULL,
  message    TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE alert_reads (
  alert_id INTEGER NOT NULL REFERENCES alerts(id),
  user_id  INTEGER NOT NULL REFERENCES users(id),
  read_at  TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (alert_id, user_id)
);
