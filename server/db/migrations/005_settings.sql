-- 运行时可改的配置。
--
-- 为什么不继续只读环境变量：模型 key 属于「装好之后由使用者填一次」的东西，
-- 不该要求改 .env 再重启进程。放进来之后，界面写库、代码读库，env 退成兜底。
--
-- 单键单行，值统一存 TEXT：目前只有 llm_api_key / llm_base_url / llm_model 三项，
-- 数量少、彼此独立，不必为每种类型开一列。

CREATE TABLE IF NOT EXISTS app_settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  updated_at  INTEGER NOT NULL
);
