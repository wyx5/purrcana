-- 追问对话记录：解读完成后用户与解读师的继续对话。
-- 与解读版本绑定：重新生成解读（force）后开启新对话，旧追问保留但不参与上下文。
-- 服务重启导致内存中的 checkpointer 状态丢失时，用这里的历史重建对话。
CREATE TABLE followups (
  id TEXT PRIMARY KEY,
  reading_id TEXT NOT NULL REFERENCES readings(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version INTEGER NOT NULL DEFAULT 1,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_followups_reading ON followups(reading_id, version, created_at);
