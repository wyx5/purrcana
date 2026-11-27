-- 用户层：账号（谁）+ 画像（关于他你知道什么）+ 数据归属（这条记录属于谁）
--
-- 为什么是重建表而不是 ALTER TABLE ADD COLUMN：
-- SQLite 的 ADD COLUMN 无法加 NOT NULL（有外键时连非空默认值都不允许），
-- 结果就是 user_id 可空——一条漏写 user_id 的记录会变成任何查询都看不见的孤儿。
-- 现在表里只有几行数据，重建的代价是零；等有几百行再改就麻烦了。
--
-- 本文件由 migrate.ts 在「外键关闭」的事务内执行，否则 DROP TABLE readings
-- 会触发 ON DELETE CASCADE，把 interpretations 一起删掉。

CREATE TABLE IF NOT EXISTS users (
  id              TEXT PRIMARY KEY,
  preferred_name  TEXT,                              -- 解读里怎么称呼，如「小满」
  birth_date      TEXT,                              -- YYYY-MM-DD
  zodiac          TEXT,                              -- 由生日推导，冗余存便于直接展示
  gender          TEXT,
  pronouns        TEXT,
  tone            TEXT NOT NULL DEFAULT 'gentle',     -- gentle / direct / mystical
  focus_areas     TEXT,                              -- JSON 数组：["relationship","career"]
  background      TEXT,                              -- 稳定背景：职业、城市、长期状况（不是当前困扰）
  timezone        TEXT NOT NULL DEFAULT 'Asia/Shanghai',
  is_default      INTEGER NOT NULL DEFAULT 0,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);

-- 默认用户必须先建：下面重建表时要在外键检查下引用它
INSERT OR IGNORE INTO users (id, tone, timezone, is_default, created_at, updated_at)
VALUES ('local', 'gentle', 'Asia/Shanghai', 1,
        CAST(strftime('%s','now') AS INTEGER) * 1000,
        CAST(strftime('%s','now') AS INTEGER) * 1000);

-- ---------- threads 重建 ----------
CREATE TABLE threads_new (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id),
  title       TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'open',
  created_at  INTEGER NOT NULL,
  last_at     INTEGER NOT NULL
);

INSERT INTO threads_new (id, user_id, title, status, created_at, last_at)
  SELECT id, 'local', title, status, created_at, last_at FROM threads;

DROP TABLE threads;
ALTER TABLE threads_new RENAME TO threads;

CREATE INDEX IF NOT EXISTS idx_threads_user_last ON threads(user_id, last_at DESC);

-- ---------- readings 重建 ----------
CREATE TABLE readings_new (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id),
  thread_id   TEXT REFERENCES threads(id) ON DELETE SET NULL,
  spread_id   TEXT NOT NULL,
  question    TEXT NOT NULL,
  seed        INTEGER NOT NULL,
  cards       TEXT NOT NULL,
  memory_line TEXT,
  outcome     TEXT,
  created_at  INTEGER NOT NULL
);

INSERT INTO readings_new
  (id, user_id, thread_id, spread_id, question, seed, cards, memory_line, outcome, created_at)
  SELECT id, 'local', thread_id, spread_id, question, seed, cards, memory_line, outcome, created_at
    FROM readings;

DROP TABLE readings;
ALTER TABLE readings_new RENAME TO readings;

CREATE INDEX IF NOT EXISTS idx_readings_created      ON readings(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_readings_thread       ON readings(thread_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_readings_user_created ON readings(user_id, created_at DESC);

-- ---------- daily_usage 重建 ----------
-- 原来是 PK(day)，多用户会共享同一份额度。这是计数器表，丢了不影响历史数据。
CREATE TABLE daily_usage_next (
  user_id   TEXT NOT NULL REFERENCES users(id),
  day       TEXT NOT NULL,
  calls     INTEGER NOT NULL DEFAULT 0,
  cost_cny  REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);

INSERT INTO daily_usage_next (user_id, day, calls, cost_cny)
  SELECT 'local', day, calls, cost_cny FROM daily_usage;

DROP TABLE daily_usage;
ALTER TABLE daily_usage_next RENAME TO daily_usage;
