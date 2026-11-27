-- 初始结构（等价于原 schema.sql，不含 PRAGMA，PRAGMA 由 client.ts 负责）

CREATE TABLE IF NOT EXISTS threads (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'open',
  created_at  INTEGER NOT NULL,
  last_at     INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS readings (
  id          TEXT PRIMARY KEY,
  thread_id   TEXT REFERENCES threads(id) ON DELETE SET NULL,
  spread_id   TEXT NOT NULL,
  question    TEXT NOT NULL,
  seed        INTEGER NOT NULL,
  cards       TEXT NOT NULL,
  memory_line TEXT,
  outcome     TEXT,
  created_at  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_readings_created ON readings(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_readings_thread  ON readings(thread_id, created_at DESC);

CREATE TABLE IF NOT EXISTS interpretations (
  id              TEXT PRIMARY KEY,
  reading_id      TEXT NOT NULL REFERENCES readings(id) ON DELETE CASCADE,
  version         INTEGER NOT NULL DEFAULT 1,
  model           TEXT NOT NULL,
  prompt_version  TEXT NOT NULL,
  payload         TEXT NOT NULL,
  raw             TEXT,
  tokens_in       INTEGER NOT NULL DEFAULT 0,
  tokens_out      INTEGER NOT NULL DEFAULT 0,
  cost_cny        REAL NOT NULL DEFAULT 0,
  latency_ms      INTEGER NOT NULL DEFAULT 0,
  created_at      INTEGER NOT NULL,
  UNIQUE(reading_id, version)
);

CREATE TABLE IF NOT EXISTS daily_usage (
  day       TEXT PRIMARY KEY,
  calls     INTEGER NOT NULL DEFAULT 0,
  cost_cny  REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS messages (
  id          TEXT PRIMARY KEY,
  reading_id  TEXT NOT NULL REFERENCES readings(id) ON DELETE CASCADE,
  role        TEXT NOT NULL,
  content     TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
