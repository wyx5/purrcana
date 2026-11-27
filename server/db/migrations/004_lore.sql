-- 解读语料库：把「怎么读」这类知识从 system prompt 里搬出来，按需检索。
--
-- kind 的三种：
--   method  方法论（逆位四读、位置优先、凯尔特十位怎么排读序……）
--   symbol  象征体系（四元素、数字阶段、占星对应、画面里的动植色……）
--   card    单张牌的读法要点（与 tarotCards.ts 的「牌义」不同：那里是结论，这里是过程）
--
-- body 存 markdown 原文；grams 是入库时切好的检索索引串（单字 + 双字 + 英文整词），
-- 交给 lore_fts 的 unicode61 分词器按空格切。中文没有空格，SQLite 自带的 trigram
-- 分词器要求查询至少 3 个字符，「逆位」「感情」这类两字词会直接查不到，所以自己切。
CREATE TABLE lore_chunks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('method', 'symbol', 'card')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  card_id INTEGER,
  source TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX idx_lore_card ON lore_chunks(card_id);
CREATE INDEX idx_lore_kind ON lore_chunks(kind);

CREATE VIRTUAL TABLE lore_fts USING fts5(
  slug UNINDEXED,
  title,
  grams,
  tokenize = 'unicode61'
);
