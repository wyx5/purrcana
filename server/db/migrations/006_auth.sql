-- 账号认证：把「谁在用」从可伪造的请求头换成会话
--
-- 之前 currentUserId 读 x-user-id 头，谁都能填别人的 id。数据隔离（user_id 列、
-- 复合索引）那时候就已经做好了，缺的是「证明你是你」。这一版补上：
--   users 增加 username / password_hash / is_admin
--   sessions 存会话，只存 token 的 sha256，库被看到也无法直接冒用
--
-- 注意：ADD COLUMN 在 SQLite 里不能加 NOT NULL（无默认值时），
-- 所以这三列允许为空——历史上那条 local 记录没有账号密码，本来也登不进来。

ALTER TABLE users ADD COLUMN username      TEXT;
ALTER TABLE users ADD COLUMN password_hash TEXT;
ALTER TABLE users ADD COLUMN is_admin      INTEGER NOT NULL DEFAULT 0;

-- 部分索引：只有真正带用户名的才算账号，local 那条占位行不参与唯一性
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username
  ON users(username) WHERE username IS NOT NULL;

CREATE TABLE IF NOT EXISTS sessions (
  token_hash   TEXT PRIMARY KEY,                     -- sha256(token) 的十六进制
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_exp  ON sessions(expires_at);
