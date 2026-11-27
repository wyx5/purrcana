PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- 线索：把跨越数天的多次占卜串成一条时间线
CREATE TABLE IF NOT EXISTS threads (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'open',
  created_at  INTEGER NOT NULL,
  last_at     INTEGER NOT NULL
);

-- 占卜会话：一次抽牌就是一条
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

-- 解读结果：一次会话可有多版（换模型 / 换 prompt 后可重解）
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

-- 每日花费：防代码写错导致循环调用烧 key
CREATE TABLE IF NOT EXISTS daily_usage (
  day       TEXT PRIMARY KEY,
  calls     INTEGER NOT NULL DEFAULT 0,
  cost_cny  REAL NOT NULL DEFAULT 0
);

-- 会话内追问（P4 使用）
CREATE TABLE IF NOT EXISTS messages (
  id          TEXT PRIMARY KEY,
  reading_id  TEXT NOT NULL REFERENCES readings(id) ON DELETE CASCADE,
  role        TEXT NOT NULL,
  content     TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
