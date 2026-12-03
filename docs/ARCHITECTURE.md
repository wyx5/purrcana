# Purrcana · Agent 驱动的领域语料问答系统 架构方案

> 状态：已实现（schema v7，128 项断言）· 适用范围：本机与局域网，多账号
> 目标：把「静态牌义查询」升级为「基于问题与语境的检索增强生成」

---

## 1. 定位与约束

| 项 | 决策 |
|---|---|
| 使用者 | 注册登录，多账号，数据按 `user_id` 行级隔离 |
| 部署 | 本机或局域网：前端 5173 + 服务端 8787（Vite 代理）；亦可 Docker 单容器托管 |
| 数据库 | SQLite 单文件 `data/tarot.db`（WAL、`PRAGMA user_version` 版本化迁移） |
| 缓存 | 不引入 Redis；解读结果落库即为缓存 |
| 模型 | DeepSeek（`deepseek-chat` 默认），由 LangChain `createAgent` 编排 |
| Key | 全站共用，仅管理员可改，只存服务端，永不进前端 |

**明确不做**：付费、组织级多租户、语义缓存、向量数据库、K8s 部署。这个规模下它们是纯负债。

**核心变化**：早期 `InterpretationView.vue` 是把 11 张牌的 `upright.love` 等固定文案逐张摊开，牌与牌之间没有关系。现在由模型结合「问题 + 牌阵位置 + 牌的组合」生成一段连贯解读，一次调用产出一份结构化 JSON；追问则交给独立 agent 多轮检索语料。

---

## 2. 架构

```
┌─────────────────────────┐        ┌──────────────────────────┐
│  Vue SPA  :5173         │        │  Node / Hono  :8787      │
│  ─────────────────────  │  /api  │  ──────────────────────  │
│  抽牌页 · 解读页 · 历史 │ ─────► │  抽牌（seed）            │
│  不持有任何密钥         │        │  解读（调 DeepSeek）     │
└─────────────────────────┘        │  限额 · 幂等 · 落库      │
                                   └────────┬────────┬────────┘
                                            │        │
                                    ┌───────▼──┐  ┌──▼─────────────┐
                                    │ SQLite   │  │ DeepSeek API   │
                                    │ 一个文件 │  │ key 在 .env    │
                                    └──────────┘  └────────────────┘
```

### 目录结构

```
taluo/
├─ src/                      前端（现有，改动很小）
│  ├─ api/client.ts          新增：统一请求封装
│  ├─ stores/tarot.ts        改：drawCard 改为请求服务端
│  └─ views/                 改：解读页读结构化结果
├─ server/                   新增
│  ├─ index.ts               Hono 入口
│  ├─ routes/readings.ts     抽牌 / 解读 / 历史
│  ├─ lib/draw.ts            确定性抽牌
│  ├─ lib/deepseek.ts        模型调用 + JSON 校验
│  ├─ lib/cost.ts            token 计费与每日上限
│  ├─ lib/lore.ts            解读语料库：切词、索引、检索
│  ├─ lore/*.md              语料原文（方法 / 象征 / 78 张牌读法）
│  ├─ prompts/interpret.ts   prompt 模板
│  └─ db/
│     ├─ schema.sql
│     └─ client.ts           better-sqlite3
├─ data/tarot.db             数据库（git 忽略）
└─ .env.local                LLM_API_KEY 等（git 忽略）
```

**牌库复用**：服务端直接 `import '../src/data/tarotCards.ts'`（用 `tsx` 运行），不复制一份。78 张牌的数据只有一个真源，避免双份漂移。

---

## 3. 数据模型

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- 线索：把跨越数天的多次占卜串成一条时间线（"和他的关系""要不要换工作"）
CREATE TABLE threads (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,             -- 用户可见的线索名
  status      TEXT NOT NULL DEFAULT 'open',  -- open | closed
  created_at  INTEGER NOT NULL,
  last_at     INTEGER NOT NULL
);

-- 占卜会话：一次抽牌就是一条
CREATE TABLE readings (
  id          TEXT PRIMARY KEY,          -- nanoid(12)
  thread_id   TEXT REFERENCES threads(id) ON DELETE SET NULL,
  spread_id   TEXT NOT NULL,             -- single | three | yesno | celtic
  question    TEXT NOT NULL,
  seed        INTEGER NOT NULL,          -- 抽牌种子，可完整复现
  cards       TEXT NOT NULL,             -- JSON: [{cardId,positionIndex,isReversed}]
  memory_line TEXT,                      -- 一句话摘要，供下次解读时引用（见 6.1）
  outcome     TEXT,                      -- 事后回填：事情实际怎么发展了
  created_at  INTEGER NOT NULL
);
CREATE INDEX idx_readings_created ON readings(created_at DESC);
CREATE INDEX idx_readings_thread ON readings(thread_id, created_at DESC);

-- 解读结果：一次会话可有多版（换模型/换 prompt 后可重解）
CREATE TABLE interpretations (
  id              TEXT PRIMARY KEY,
  reading_id      TEXT NOT NULL REFERENCES readings(id) ON DELETE CASCADE,
  version         INTEGER NOT NULL DEFAULT 1,
  model           TEXT NOT NULL,
  prompt_version  TEXT NOT NULL,         -- 'v1' 'v2'，便于对比效果
  payload         TEXT NOT NULL,         -- 结构化 JSON（前端直接消费）
  raw             TEXT,                  -- 模型原始返回，排查用
  tokens_in       INTEGER NOT NULL DEFAULT 0,
  tokens_out      INTEGER NOT NULL DEFAULT 0,
  cost_cny        REAL NOT NULL DEFAULT 0,
  latency_ms      INTEGER NOT NULL DEFAULT 0,
  created_at      INTEGER NOT NULL,
  UNIQUE(reading_id, version)
);

-- 每日花费：防 bug 循环调用烧 key
CREATE TABLE daily_usage (
  day       TEXT PRIMARY KEY,            -- YYYY-MM-DD
  calls     INTEGER NOT NULL DEFAULT 0,
  cost_cny  REAL NOT NULL DEFAULT 0
);

-- 追问（P3 才用，先建表不写逻辑）
CREATE TABLE messages (
  id          TEXT PRIMARY KEY,
  reading_id  TEXT NOT NULL REFERENCES readings(id) ON DELETE CASCADE,
  role        TEXT NOT NULL,             -- user | assistant
  content     TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
```

**为什么 readings 和 interpretations 分开**：牌是事实（不能变），解读是观点（可以重来）。分开后可以换模型重解、对比 prompt 版本、统计成本，而历史记录里的牌永远还原得回来。

### 3.1 用户层（schema v2）

> schema v3 追加 `followups` 表（追问对话记录，见 5.1 节），外键级联删除。
> schema v5 追加 `app_settings` 表（运行期可改的配置，目前是模型 key / 接口地址 / 模型名，见 5.2 节）。
> schema v6 给 `users` 加 `username` / `password_hash` / `is_admin`，追加 `sessions` 表（见 3.2 节）。
> schema v7 给 `readings` 加 `keywords` / `tags` 两列，追加 `followup_digests` 表（见 6.3、6.6 节）。

「每个用户维护自己的信息和数据」这句要求里，其实裹着三个不同的东西，混在一起会把结构做歪：

| 概念 | 回答的问题 | 落地 |
|---|---|---|
| 账号 | 你是谁 | `users.username` + `users.password_hash` + `sessions`（schema v6） |
| 画像 | 解牌需要知道你的哪些事 | `users` 表的画像字段 |
| 归属 | 这条记录属于谁 | `readings.user_id` / `threads.user_id`（NOT NULL） |

**不做「一人一个数据库」。** SQLite 是单写入者，多库要自己管连接、备份变成 N 个文件、迁移要在 N 个库上分别跑，跨用户的统计也做不了；上云之后（无状态部署）这条路直接走不通。正确做法是一张 `users` 表 + 业务表加 `user_id` + 复合索引，将来换 Postgres 也是同一套形状。

```sql
CREATE TABLE users (
  id              TEXT PRIMARY KEY,
  preferred_name  TEXT,          -- 解读里怎么称呼你
  birth_date      TEXT,          -- YYYY-MM-DD
  zodiac          TEXT,          -- 由生日推导，冗余存储
  gender          TEXT,
  tone            TEXT NOT NULL DEFAULT 'gentle',   -- gentle | direct | mystical
  focus_areas     TEXT,          -- JSON: ["relationship","career"]
  background      TEXT,          -- 稳定背景：职业、城市、长期状况
  timezone        TEXT NOT NULL DEFAULT 'Asia/Shanghai',
  is_default      INTEGER NOT NULL DEFAULT 0,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);

ALTER TABLE readings ADD COLUMN user_id ...;   -- 实际用重建表实现，见下
ALTER TABLE threads  ADD COLUMN user_id ...;
CREATE INDEX idx_readings_user_created ON readings(user_id, created_at DESC);
```

**画像只存慢变量。** `background` 写「在设计公司做产品」这种半年不变的事；「这周在纠结要不要分手」属于快变量，应该进 `threads`，不能进画像。混在一起会导致三年前的旧状况一直被带进今天的解读——这是记忆型产品最常见的污染源。

**为什么重建表而不是 ADD COLUMN。** SQLite 的 `ADD COLUMN` 加不了 `NOT NULL`（有外键时连非空默认值都不允许），结果 `user_id` 可空；一条漏写的记录会变成所有查询都看不见的孤儿。所以 002 迁移重建了 `threads` / `readings` / `daily_usage`，把 `user_id` 定为 `NOT NULL`。重建时必须临时关闭外键，否则 `DROP TABLE readings` 会通过 `ON DELETE CASCADE` 把 `interpretations` 一起删掉。

**迁移机制。** 之前 `schema.sql` 靠 `CREATE TABLE IF NOT EXISTS` 幂等执行，这条路加不了字段——表已存在时整段跳过，新列永远不会出现。现在改成 `server/db/migrations/NNN_*.sql` + `PRAGMA user_version`：

```
server/db/migrations/001_init.sql    初始五张表
server/db/migrations/002_users.sql   用户层 + 重建归属列
```

启动时自动补齐，版本记录在库里，`/api/health` 会返回 `schemaVersion`。

**额度和画像都要按用户隔离。** `daily_usage` 原来是 `PRIMARY KEY(day)`，多用户会共享同一份预算，一个人能把另一个人的额度吃光；现在是 `(user_id, day)`。Agent 的工具集也改成按用户构造（`createTarotTools(userId)`），否则 `get_usage_status` 会把别人的花费算给你。

---

### 3.2 认证：把「你是谁」从请求头换成会话

上一版把身份放在 localStorage 的 `meowcana_user_id` 里，随 `X-User-Id` 头发给服务端。行级隔离（`user_id` 列、复合索引）那时已经做好了，缺的是最后一步：**证明你是你**。任何人把那个头改成别人的 id，就能读走对方的全部记录。

v6 补上这一层：

```sql
ALTER TABLE users ADD COLUMN username      TEXT;
ALTER TABLE users ADD COLUMN password_hash TEXT;
ALTER TABLE users ADD COLUMN is_admin      INTEGER NOT NULL DEFAULT 0;

-- 部分索引：只有真正带用户名的才算账号，单机时代那条 local 占位行不参与唯一性
CREATE UNIQUE INDEX idx_users_username ON users(username) WHERE username IS NOT NULL;

CREATE TABLE sessions (
  token_hash   TEXT PRIMARY KEY,        -- sha256(token) 的十六进制，不是 token 本身
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL         -- 只在排查时用，每分钟最多写一次
);
```

几条取舍：

- **不引 bcrypt / jsonwebtoken。** `node:crypto` 的 `scrypt`（N=16384, r=8, p=1，64 字节 key）强度足够，比对用 `timingSafeEqual`。会话表比 JWT 多一个好处：退出登录是真的失效，不是等它过期。
- **库里不存 token。** 存 `sha256(token)`。库文件泄露时，拿到的哈希无法反推出能用的 token。
- **token 放 httpOnly Cookie**（`SameSite=Lax`，30 天）。前端拿不到，也不需要知道；`COOKIE_SECURE=1` 时自动加 `Secure`，上 HTTPS 只改这一个环境变量。
- **鉴权收敛到 `currentUserId(c)` 一处**：读不到会话就抛 `HTTPException(401)`，由 `app.onError` 转成 `{ error }`。所以每个业务路由都不写「没登录怎么办」，也就漏不掉。
- **失败计数防撞库**：同一用户名 10 分钟内错 8 次就锁到窗口结束。进程内存实现——局域网自用不需要 Redis。账号不存在时也跑一次哈希校验，抹平「用户名存不存在」的时间差。
- **首个注册账号继承历史**：单机时代所有记录挂在 `user_id = 'local'` 下，直接注册会让用户以为数据丢了。所以第一个账号注册时把 `readings` / `threads` / `daily_usage` 一并改挂过去、画像字段用 `COALESCE` 合并（不能直接赋值，否则会把刚填的称呼抹成 null），然后删掉那条 `local` 占位行。

**权限边界。** 业务数据按 `user_id` 隔离，谁登录谁说了算；模型 Key 属于整台服务、不属于某个账号，所以 `PUT /api/settings/llm` 和测试连接都要过 `requireAdmin()`，普通用户只读（服务端拒绝，前端同时把表单禁用）。

---

## 4. 抽牌算法（必须确定性）

前端 `Math.random` 抽的牌没法复现，历史回看会对不上。改为服务端用种子驱动：

```ts
// server/lib/draw.ts
function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function drawCards(spread: SpreadType, seed: number) {
  const rand = mulberry32(seed);
  const deck = allTarotCards.map((c) => c.id);

  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }

  return deck.slice(0, spread.cardCount).map((cardId, positionIndex) => ({
    cardId,
    positionIndex,
    isReversed: rand() < 0.3,   // 与洗牌共用一条随机流，保证同 seed 同结果
  }));
}
```

要点：`isReversed` 必须复用同一个 `rand` 实例，不能用新的 `Math.random()`，否则同 seed 抽出的正逆位会变化。

---

## 5. API 契约

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/auth/state` | 公开：有没有账号、我登没登录（登录页用它决定默认停在哪一栏） |
| POST | `/api/auth/register` | 注册并直接下发会话 cookie；首个账号成为管理员并继承历史数据 |
| POST | `/api/auth/login` | 登录；同用户名 10 分钟内错 8 次返回 429 |
| POST | `/api/auth/logout` | 退出：删库里的会话行 + 清 cookie，token 立即失效 |
| GET | `/api/auth/me` | 会话对应的用户；没会话 401 |
| POST | `/api/readings` | 创建占卜（服务端抽牌并落库，可挂到某个线索） |
| POST | `/api/readings/:id/interpret` | 生成解读，幂等；自动带上该线索的历史 |
| POST | `/api/readings/:id/interpret/stream` | 生成解读（SSE）：progress 事件推工具调用进度，done 推最终结果 |
| POST | `/api/readings/:id/followups` | 追问（一次性 JSON） |
| POST | `/api/readings/:id/followups/stream` | 追问（SSE）：delta 推正文片段，done 推完整回答 |
| GET | `/api/readings/:id/followups` | 当前解读版本下的追问历史 |
| GET | `/api/readings/:id` | 取会话 + 最新解读 |
| GET | `/api/readings` | 历史列表（分页） |
| GET | `/api/threads` | 线索列表（含最近一次结论、次数、最后时间） |
| POST | `/api/threads` | 新建线索 |
| PATCH | `/api/readings/:id/outcome` | 事后回填事情结果，供后续对照 |
| GET | `/api/usage/today` | 今日花费与剩余额度 |
| GET | `/api/settings/llm` | 当前模型配置（key 只回掩码） |
| PUT | `/api/settings/llm` | 保存 key / 接口地址 / 模型；字段缺省=不改，空串=清除 |
| POST | `/api/settings/llm/test` | 用当前配置发一次极小请求，验证连通 |
| GET | `/api/users/me` | 当前用户画像（不存在则自动建） |
| PATCH | `/api/users/me` | 更新画像：称呼、生日、语气、关注领域、背景 |
| GET | `/api/users/me/insights` | 画像洞察：方向分布、反复出现的词、最近几次、与勾选方向的偏差 |

**用户识别。** 身份只认 `purr_session` cookie：`currentUserId(c)` 解出 `user_id`，解不出来就 401。早期版本的 `x-user-id` 头已经去掉——它没有证明力，等于数据隔离没有锁。所有业务查询都带 `user_id` 条件，越权访问统一返回 404 而不是 403，避免泄露「这条记录存在」。模型配置的写操作额外要过 `requireAdmin()`。

**创建占卜**

```http
POST /api/readings
{ "spreadId": "three", "question": "我近期的感情运势如何？", "threadId": "th_8Kx2" }
```

`threadId` 为 `null` 时视为独立占卜，不参与任何历史串联。
```json
{
  "id": "V1StGXR8_Z5j",
  "seed": 1730821234567,
  "spread": { "id": "three", "name": "三张牌阵", "cardCount": 3 },
  "cards": [
    { "cardId": 45, "positionIndex": 0, "isReversed": false }
  ]
}
```

**生成解读**（幂等：已存在 v1 则直接返回，除非带 `force`）

```http
POST /api/readings/V1StGXR8_Z5j/interpret
{ "force": false, "model": "deepseek-chat" }
```
```json
{
  "cached": false,
  "interpretation": {
    "version": 1,
    "model": "deepseek-chat",
    "costCny": 0.012,
    "latencyMs": 8421,
    "payload": { "...见第 6 节..." }
  }
}
```

错误约定：`401` 无 key、`429` 超出每日限额（带 `retryAfter`）、`502` 模型返回非 JSON（自动重试 1 次后报错）。

**SSE 事件约定**（两个 stream 端点共用）

```
event: progress   data: {"type":"progress","tool":"get_card_meaning","detail":"查询「恋人」牌义"}
event: delta      data: {"type":"delta","text":"..."}        ← 仅追问端点
event: done       data: {...最终结果，与对应非流式端点的响应体一致}
event: error      data: {"error":"..."}
```

---

## 5.1 多轮追问（LangGraph Checkpointer）

解读完成后可对**本次牌面**继续追问。架构分三层：

1. **checkpointer（运行时记忆）**：追问 agent（`server/agent/chat.ts`，无 `responseFormat`，
   不被 InterpretSchema 框死）带 `MemorySaver`，`thread_id = chat:<readingId>:v<version>`。
   同一解读版本的多轮追问共享对话状态，模型记得问过什么。
2. **followups 表（持久记忆，schema v3）**：每轮问与答都落库。服务重启后内存状态丢失，
   下一次追问会走**重建路径**：注入牌面上下文 + 重放表内历史，对话无缝继续。
   重放不整段照搬——最近 8 条给原文，更早的折成要点（见 6.6）。
3. **追问与解读版本绑定**：`force` 重新解读会产生新 version，追问自动开启新对话；
   删除占卜时追问记录级联清除。

首轮追问会注入一条上下文消息（问题、牌阵、逐牌解读要点），让模型基于已给出的解读回答，
而不是重新发挥。这条消息按字数裁剪过：十一张牌的凯尔特十字也压在一千八百字以内。
多轮对话超过阈值时由 `summarizationMiddleware` 折成摘要，不然第五十轮会把前四十九轮重发一遍。
追问计费与解读共用每日额度。

---

## 5.2 模型配置（`/api/settings/llm`）

Key 属于「装好之后由使用者填一次」的东西，不该要求改 `.env` 再重启。所以配置从只读环境变量
变成一张表，界面（`/settings`）写库、代码读库，环境变量退成兜底。

**优先级**：`app_settings` > 环境变量 > 内置默认（`https://api.deepseek.com` / `deepseek-chat`）。
保留环境变量这一层，是为了让 CI、一次性脚本、以及不想把 key 留在库里的用法都能跑。

```sql
CREATE TABLE app_settings (
  key        TEXT PRIMARY KEY,   -- llm_api_key | llm_base_url | llm_model
  value      TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
```

**改完要立刻生效，靠的是版本号而不是清缓存。** `server/lib/llm.ts` 每次写入给 `version` 加一，
三处缓存各自记下构建时的版本：

| 缓存位置 | 内容 | 处理 |
|---|---|---|
| `lib/deepseek.ts` | `OpenAI` client | 版本不符则重建 |
| `agent/interpret.ts` | 解读 agent | 版本不符则重建 |
| `agent/chat.ts` | 追问 agent | 重建 agent，但**复用旧 `MemorySaver`**，否则正在进行的对话会丢上文 |

比「写入方去挨个清各模块变量」可靠：读取方自己比对，不依赖谁先谁后。

**边界**

- `GET` 只回掩码（`sk-ab…7890`），表单里的 key 输入框永远留空，明文不会再出现在页面上。
- 「清除」必须显式传空串或 `null`；字段缺省代表不改。前端把留空当「保持原样」，避免点保存误删。
- 写操作要过 `requireAdmin()`：key 属于整台服务，不属于某个账号。普通用户读得到状态（知道现在能不能正常解牌），但改不了，前端同时把表单禁用。
- 「测试连接」用当前已保存的配置发 `max_tokens: 8` 的请求，SDK 的原始报错按状态码翻译成
  「该改什么」（401 → key 无效、404 → 地址或模型名不对、429 → 额度用尽）。

---

## 6. Prompt 与输出结构

### 输出 JSON Schema

```json
{
  "overall": {
    "headline": "一句话定调",
    "summary": "200-400 字整体解读，必须回应用户的具体问题",
    "energy": "rising | stable | declining"
  },
  "per_card": [
    {
      "index": 0,
      "position": "过去",
      "card": "星币王后",
      "reversed": false,
      "reading": "这张牌在这个位置的含义，150-250 字",
      "link": "它与前一张、后一张的呼应或冲突"
    }
  ],
  "continuity": {
    "has_history": true,
    "trend": "continuation | turning | repeating | improving | worsening",
    "note": "与上次『关系在结束』相比，本次出现星星牌，说明……（无历史时此字段为 null）"
  },
  "advice": ["3 条可执行建议，具体到能立刻做的事"],
  "caution": "1-2 句风险提示，不吓人但不回避",
  "keywords": ["三个关键词"],
  "memory": {
    "line": "100 字以内：这次问了什么、牌面走向、给了什么核心建议。写给下次的自己看",
    "tags": ["感情", "等待"]
  }
}
```

`memory.line` 是**给下一次解读读的**，不是给用户看的。它由模型顺手生成，服务端取出后存进 `readings.memory_line`。这是整个跨会话上下文能成立的基础——后面每次解读只带这一句话，而不是带整篇解读原文。

前端解析时用 Zod 校验，缺字段直接判失败重试，避免把半个 JSON 渲染成空白页。

### System Prompt（`server/prompts/interpret.ts`）

```
你是「普尔卡纳」的塔罗解读师，一只活了三百年的暹罗猫，说话温柔、偶尔用"喵"收尾，
但从不为了讨好而说违心话。

解读规则：
1. 必须回应用户提出的具体问题，不要泛泛讲牌义。
2. 牌与牌之间要建立联系：位置之间的时间线、同一花色/数字的呼应、正逆位的冲突。
3. 不使用"命中注定""一定会""注定"这类绝对化表达；塔罗是镜子不是判决书。
4. 不提供医疗、法律、投资的具体建议，涉及这些领域时只谈心态与选择倾向。
5. 负面牌不要粉饰，但给出可行动的应对方式。
6. 语言为简体中文，具体、有画面感，禁止空洞套话。

输出要求：
- 只输出一个 JSON 对象，不要 markdown 代码块，不要任何解释性文字。
- JSON 结构必须严格符合下面给出的 json 示例，字段名不得增删改。
```

### User Prompt

```
【问题】{question}
【牌阵】{spread.name}，共 {n} 张，各位置含义：{positions}

【抽到的牌】
第 1 张 · 位置「过去」· 星币王后（正位）
关键词：丰盛、务实、照顾
牌义参考：{card.upright.general}
（其余牌同格式）

请按以下 json 结构输出：
{schema 示例，与第 6 节一致}
```

**只塞本次抽到的牌，不塞全部 78 张**。全量牌库约 3 万 token，既贵又会让模型抓不住重点。

### DeepSeek 调用要点

- Base URL：`https://api.deepseek.com`，兼容 OpenAI SDK，直接用 `openai` 包改 `baseURL`
- 模型：`deepseek-chat`（默认，快）；`deepseek-reasoner`（可选，组合推理更细但慢且贵）
- JSON 模式：`response_format: { type: 'json_object' }`，且 prompt 内**必须**出现 "json" 字样并给出示例，否则会返回散文
- `temperature: 0.85`（解牌需要一点文学性，但太高会跑题）
- 超时 60s，失败重试 1 次（JSON 解析失败也应重试，而不是直接把错抛给用户）

### 6.1 上下文与记忆（跨会话关联）

先区分两件事，它们的实现完全不同：

| 类型 | 场景 | 存储 | 难度 |
|---|---|---|---|
| 会话内上下文 | 抽完牌追问「那我该主动联系他吗」 | `messages` 表，按 reading 挂 | 简单，P3 |
| 跨会话记忆 | 这周问感情，下周又问感情，牌不同但事是同一件 | `threads` + `memory_line` | 较难，P2 |

用户说「问题是有关联的」指的是第二种。它的难点不在于存储，而在于**怎么把历史塞进 prompt 而不炸预算**。

**关键取舍：只传摘要，不传原文。**

一次解读正文 1000-1200 字，5 次历史就是 6000 字，约 4000 token，输入成本直接翻倍，而且模型容易被大段旧文本带跑。改成每次只存 60-100 字的 `memory_line`，5 条也就 300 字、200 token 左右，几乎无感。

**注入模板**

```
【线索：和他的关系】（第 3 次占卜）
2026-10-12｜问：我和他还有可能吗？｜牌：圣杯三 / 宝剑二 / 星星｜结论：有转机但需要等
2026-11-01｜问：他最近很冷淡，是不是没戏了？｜牌：死神 / 月亮｜结论：关系正在结束
上一次距今 5 天。

请判断本次牌面相对这条线索的历史，是延续、转折、反复还是恶化，
把观察写进 continuity 字段；若这条线索此前只有 0-1 次，continuity 填 null。
```

**线索怎么归属**

不要交给模型判断——多一次调用、还可能判错。自用场景下最可靠的是**创建占卜时点一下**：前端给一个选择，「新问题」或「继续：和他的关系（第 2 次）」，下拉列出最近 5 条开放线索。零成本、零误判。

**`outcome` 回填是隐藏的高价值字段**

过几天在历史页对某次占卜点一句「结果其实是……」，写进 `readings.outcome`。下次同线索解读时把已回填的结果一并带上，模型就能说「上次建议你等，你等了，这次牌面显示……」。

这给了塔罗一个反馈闭环：长期能看出哪些建议真正奏效、哪些牌阵对自己更准。这是纯静态牌义永远做不到的事。

### 6.2 用户画像：只写填过的字段

`users` 表在 v2 就带了画像列（称呼、生日、星座、语气、关注方向、长期背景），但在此之前它们只被存下来、在账号浮标上显示，**解读时一眼都没看过**。存了不用等于没存。

现在三条链路共用 `server/prompts/profile.ts` 的 `buildProfileBlock()`：

| 入口 | 插入位置 | 作用 |
|---|---|---|
| pipeline 解读 | `buildUserPrompt()` 开头 | 决定称呼、语气、切入角度 |
| agent 解读 | `buildAgentPrompt()` 开头 | 同上 |
| 追问 | `buildContextMessage()` 首轮 | 多轮里只出现一次，之后由 checkpointer 带着 |

两条约束，都是踩过的坑：

1. **空字段一个字都不写。** 模型看到「背景：null」会当事实用；整份画像为空时函数直接返回空串，prompt 上不多一个字节。语气有默认值 `gentle`，所以不能拿它当「填过画像」的证据——否则每个新账号都会多出一段没有信息量的话。
2. **背景是参照，不是前提。** 块尾固定写「不要当成这次问题的前提，也不要主动提起他没有问的事」。少了这句，模型会把三个月前那句「最近在换工作」硬套进今天问的「要不要和家里人和解」。

语气存的是指令而不是标签：`direct` 展开成「先给判断再给理由，少铺垫」。只存一个词，模型只能猜它该怎么体现。

画像不参与 agent 构造，是每条消息现查现拼的，所以改画像不必重建 agent、也不影响 `MemorySaver` 里正在进行的对话——下一轮追问就会用上新称呼。

### 6.3 画像洞察：从记录里反推「你最近在问什么」

画像页的下半截和上半截方向相反：上面是用户自己填的自我描述，下面是从历次解读里算出来的实际关注。

数据来源是模型每次解读时自己写的两个字段——`keywords`（3-6 个词）和 `memory.tags`（分类标签）。v7 把这两项从 `interpretations.payload` 抄进 `readings` 的两列，理由是**聚合不该去解大 JSON**：一份 payload 是完整的解读正文，几百到两千字，为统计几个词去 `json_extract` 是纯粹的浪费。

三层处理：

1. **清洗**（`normalizeTag`）：去引号书名号、压缩空白、丢掉长度超过 12 的句子，以及一张噪声词表（「测试」「模拟」「占位」）。最后这条是必要的——mock 模式下模型返回的 keywords 全是这类词，不过滤的话画像页会被假数据填满。
2. **归桶**（`bucketOf`）：五个固定方向（感情／工作／钱与现实／身心／成长）各配一组词，命中即归类；一个标签命中多个方向时取**最长匹配词**，长的更具体。归不进去就返回 `null`，不硬塞进最接近的桶。
3. **计数**（`getUserInsights`）：同一场解读里「感情／恋爱／前任」三个近义词只记一次，否则措辞啰嗦的那次会被重复加权。占比的分母是**有有效标签的记录数**，不是方向命中总数——一条记录可能同时落到两个方向，各项加起来会超过 100%，说的是「有多少条记录提到过这个方向」，这才是用户能对上号的数字。

`focusDrift()` 拿画像里勾的方向和实际分布作对比，只在其中一个方向占比 ≥35% 时才提示。这种事自己意识不到：勾了「工作」，八条记录里五条在问感情，页面直接把这句话写出来。

`GET /api/users/me/insights` 一次返回 `insights` / `buckets` / `drift` 三块，前端不用自己维护那五个方向的文案。

### 6.4 两种解读引擎（均已实现）

同一套输出结构，两种生成方式，用 `INTERPRET_ENGINE` 切换。

| | `pipeline`（默认） | `agent` |
|---|---|---|
| 实现 | `server/lib/deepseek.ts` | `server/agent/interpret.ts` |
| 谁筛牌义 | 代码（只塞 `keywords` + `general`） | 模型自己调 `get_card_meaning` |
| 领域滤镜 | 未实现，全靠 `general` | 模型按问题判断该查 love 还是 career |
| LLM 调用次数 | 1 次 | 1 次 + N 次工具循环 |
| 成本 | 1x | 约 1.5-3x |
| 失败模式 | JSON 不合法 → 重试 1 次 | 调用链任一步出错 → 整体失败 |
| 可 mock | 是 | 否（无 key 时强制回落 pipeline） |

**为什么保留两套**：agent 的收益在于「模型自己判断该查什么」，这在自定义牌阵上尤其明显——位置含义是用户自由输入的（「他妈妈对我的看法」），代码没法预先映射到领域，但模型读到这句话就知道该查 `love` 或 `general`。代价是多轮往返和不可预测的调用次数。

**LangChain v1 的关键事实**（2026 年现状，与多数旧教程不同）：

- `createAgent` 是唯一推荐入口，旧版 `AgentExecutor` / `createReactAgent` 已废弃
- 它**跑在 LangGraph 上**，所以 checkpoint、流式、人工中断是内置能力，不需要单独用 LangGraph 写图
- `responseFormat` 传 zod schema，结果在 `result.structuredResponse`，主循环内生成，不额外多一次调用
- 旧功能（chains、retrievers）已移到 `@langchain/classic`，不属于核心包

**工具设计的一条硬规则**

工具参数校验失败时**不要靠 zod 的 `max` 拦截**——那样会抛 `ToolInputParsingException`，模型看不到错误原因，无法自我纠正，整条调用链直接挂掉。正确做法是 schema 放宽，在函数体内校验并**返回可读的错误字符串**：

```ts
if (cardId < 0 || cardId > 77) return `错误：cardId 必须是 0-77，收到的是 ${cardId}`;
```

模型读到这句话会自己改用正确参数重试。这一条在 `server/scripts/agent-check.ts` 里有对应测试。

**什么时候该切到 agent**

不是「想更智能」就切。真正的触发条件是：所需素材大到无法全量塞 prompt，必须让模型自己决定查什么。现在语料库 109 段（见 6.5），pipeline 只预注入本次相关的那几条读法，一次调用就能覆盖。agent 的价值在自定义牌阵——位置含义是用户自由输入的（「他妈妈对我的看法」），代码没法预先映射到领域，模型读到就知道该查哪个。

### 6.5 解读语料库（RAG 落在这层）

**牌义不进语料库。** 78 张牌的结论是结构化小数据，`get_card_meaning` 按 id 精确查比向量检索准得多——模型问「愚者逆位在感情里」，向量会返回三条「看着像」的错牌，tool 直接命中一条。

语料库存的是「怎么读」：方法论 16 段、象征体系 15 段、78 张牌的读法要点，共 109 段，都在 `server/lore/*.md`（markdown，段头用 `<!-- slug: x | title: y | cards: 0 -->` 标记）。

| 层 | 内容 | 取法 |
|---|---|---|
| `method` | 逆位四读、位置优先于牌义、宫廷牌指人还是指态度、花色比例、数字阶段、凯尔特十字读序、感情/事业/财务/健康的落点边界、建议怎么写 | 按问题检索 |
| `symbol` | 四元素、大阿卡那三阶、愚者之旅、占星对应、画面里的颜色/动物/植物、高塔死神恶魔的分辨 | 按问题检索 |
| `card` | 每张牌的读法要点：画面细节、最常见误读、具体落点 | 按 `cardId` 精确取 |

**为什么不用向量检索**

DeepSeek 没有 embedding 接口，另起一套本地 onnx 模型要背 90MB 权重和首次启动下载。语料只有 109 段，SQLite FTS5 的 bm25 在这个量级上排序足够，且零新依赖。

真正要解决的是中文分词：`unicode61` 把整段中文当一个词，`trigram` 又要求查询至少三个字符——「逆位」「感情」这类两字词直接查不到。所以入库和查询都自己切：**单字 + 相邻双字**，英文数字保留整词，交给 `unicode61` 按空格切。查询侧再剔除虚词组成的跨词 gram（「在感」「么读」），否则这些 gram 的 IDF 极高，会把排序带偏。

**检索策略**（`server/lib/lore.ts`）

AND 与 OR 两路都查再合并：全部词同时命中的结果 ×1.35，标题里出现关键词的再 ×1.45。只走 AND 会因为跨词 gram 整条漏掉（「该不该」被切成「该不」「不该」），只走 OR 会被长句里的噪声词带偏。

**三条注入路径**

- **pipeline**（`buildUserPrompt`）：按 `cardId` 预取读法要点，塞进每张牌的「读法要点」字段。没有工具，只能预注入。
- **agent**（`buildAgentPrompt`）：同样预注入牌读法——牌是哪张是确定的，让模型猜关键词只会猜错；另给 `search_lore` 工具按需检索方法论。`search_lore` 只在 method/symbol 里检索，牌读法有专用精确取法。
- **追问**（`agent/chat.ts`）：`search_lore` 与 `get_card_reading_notes` 都开着，用户问到某种读法时现查。

注入量：三张牌约 220 字读法要点，整条 prompt 约 1.2k 字（含 schema 示例）。凯尔特十字十张约 750 字，仍然划算。

**自检与重建**

- `npm run lore:check`：校验 78 张牌全覆盖、slug 不重复、10 条典型查询能否命中该命中的段落。改语料必跑。
- 启动时 `syncLore()` 全量重建索引（109 段插入毫秒级），语料写坏了直接抛错，不带病启动。
- `/api/health` 返回 `lore: { chunks, byKind }`。

### 6.6 上下文预算：三种膨胀，三处治理

解读的输入是有上限的——牌最多十一张，语料按牌号精确取，问题就那么一句。**追问没有上限**：聊到第五十轮，每一轮都在重发前面四十九轮。不管的话迟早撞墙，轻则变贵变慢，重则请求被直接拒掉。

三处膨胀分开治，各管一段：

| 位置 | 膨胀来源 | 手段 | 上限 |
|---|---|---|---|
| 首轮注入 | 逐牌解读按张数线性增长 | `clip()` 按句末标点裁剪 | 整段 1800 字，超了每张再压到 70 字 |
| 多轮对话 | checkpointer 里的历史只增不减 | `summarizationMiddleware`（LangChain 内置） | 4000 token 或 16 条消息触发，保留最近 8 条 |
| 服务重启重放 | `followups` 表全量重放 | 最近 8 条原文 + 更早的抽取式摘要 | 摘要 700 字，落 `followup_digests` 表缓存 |

**首轮注入**裁的是三处：逐牌 `reading`（108 字）、整体 `summary`（260 字）、`caution`（90 字），建议只取前 4 条。凯尔特十字十一张牌原样塞进来单这一段就两千多字，而模型要回答的往往是「现在该不该动」，不需要每张牌的完整论述。

**多轮对话**交给 `summarizationMiddleware`，不自己写：它已经在 LangGraph 的状态流里，摘要结果会跟着 checkpoint 一起存，程序重启后仍然生效。摘要用一个独立的低温度模型实例（`temperature: 0`）——它是压缩原文，不该有发挥空间。触发条件是「4000 token 且 ≥4 条」或「≥16 条」，两个条件取或，避免某一条超长消息绕过阈值。

**冷启动重放**不用模型，因为这件事发生在服务重启后，首要目标是别再慢一倍、别再花一次钱。`digestFollowups()` 是抽取式的：保留每一轮的问题与结论首句，丢掉论证过程——需要细节时模型会重新调工具查，比留一堆形容词有用。

分配策略是**先保证覆盖、再保证长度**，这一点值得单独说。常见的做法是按预算取最近 N 轮，但那样会把开头整段扔掉；而用户往往在第一轮就交代了关键事实（「其实我已经决定了」），后面每轮都建立在那句话上。所以预算够时每一轮都留一句短要点（问题 45%、回答 45%），轮次多到每轮分不到 26 字时，才从最早开始丢，并在摘要开头写明「更早的 N 轮已省略」。

摘要落 `followup_digests`（主键 `reading_id + version`，`upto_id` 记录覆盖到哪一条），同一区间复用缓存。对话继续推进时区间会变、要重算，但一次重放只发生一次，纯字符串操作是毫秒级，缓存的意义在于同一份历史不必被反复折叠。

**内存也得清。** `MemorySaver` 在进程内存里攒完整对话状态，一个人抽一百次牌就有一百份常驻，而其中九十分可能几个月不会再打开。`sweepThreads()` 在每次追问时顺手跑一遍：先按两小时空闲超时清，再按 200 份上限兜底。清掉不等于丢对话——`followups` 表还在，下次追问会从表里重放。实测 `deleteThread()` 确实清空 `storage` 里对应的 entry。

---

## 7. 成本与限额

```
cost = tokens_in/1e6 × PRICE_IN + tokens_out/1e6 × PRICE_OUT
```

单价放 `.env.local`，按厂商账单校准，不写死在代码里：

```
LLM_API_KEY=sk-xxxx
LLM_BASE_URL=https://api.deepseek.com
LLM_MODEL=deepseek-chat
PRICE_IN_PER_M=2
PRICE_OUT_PER_M=8
DAILY_BUDGET_CNY=2
```

按一次解读输入约 3k、输出约 2k tokens 估算，单次成本在**一分钱量级**，一天抽十次也就一毛多。所以限额的作用不是省钱，是**兜底防事故**——代码写错导致的重试风暴、循环调用，几分钟就能烧掉几十块。

超过 `DAILY_BUDGET_CNY` 直接返回 429，并在前端提示「今日额度已用完，明天再来喵」。

---

## 8. 关于缓存（说清楚预期）

**结论：不做结果缓存。**

塔罗的牌组组合是组合爆炸的：三张牌阵有 C(78,3) × 2³ ≈ 60 万种，凯尔特十字更是天文数字。再叠加每个人措辞不同的问题，「同牌组 + 同问题」的重复率极低，做哈希缓存的命中率不会超过 5%，属于典型的自我安慰型优化。

真正有效的三件事，按性价比排序：

1. **解读结果落库**：回看历史直接读 `interpretations`，零成本零延迟。这已经覆盖了 90% 的「重复请求」场景。
2. **幂等**：`UNIQUE(reading_id, version)` + 请求前查一次，防止手滑连点、刷新页面导致重复调用。
3. **Prompt 前缀稳定**：system prompt 与牌阵定义固定不变，部分厂商会对稳定前缀做上下文缓存，这部分收益是白捡的，但不需要我们额外写代码，只要别把时间戳之类的动态内容拼进 system。

如果 P3 之后真的发现某类问题高频重复（比如「今年事业」），再单独给这一类做语义缓存，届时引入 embedding 也不迟。

---

## 9. 前端接入点

**已完成（P1）**，实际改动：

| 文件 | 改动 |
|---|---|
| `vite.config.ts` | `server.proxy['/api'] → 127.0.0.1:8787`，前端只写相对路径；`host: '0.0.0.0'` 让局域网设备连得上 |
| `src/api/client.ts` | **新增**：fetch 封装、错误归一化、接口方法；会话靠 `credentials: 'same-origin'` 自动带 cookie，不再注入任何身份头 |
| `src/types/index.ts` | **新增** `InterpretPayload` / `ApiReading` / `ApiUser` / `UsageToday` |
| `src/stores/user.ts` | **新增**：会话状态、登录/注册/退出、画像更新；不再维护「本地档案列表」 |
| `src/router/index.ts` | **新增**：全局守卫，未登录跳 `/login` 并带上 `next` 回跳地址 |
| `src/stores/tarot.ts` | 抽牌改服务端：`startDivination()` → `POST /api/readings`；`drawCard()` 变为「揭示已抽好的牌」；`saveToHistory()` 删除（服务端已落库）；`history` 改 `ApiReading[]`，新增 `refreshHistory()` |
| `src/views/DivinationView.vue` | `startDivination` 改 async、按钮加 loading/disabled、错误提示 |
| `src/views/InterpretationView.vue` | 挂载时 `POST /:id/interpret`；新增整体解读、关键词、与上次的联系、建议/提醒区块；单牌区显示 AI 解读，静态牌义折叠保留 |
| `src/views/HistoryView.vue` | 数据源换 `GET /api/readings`；删除/清空走 API；新增加载与错误态 |
| `src/views/LoginView.vue` | **新增**：登录 / 注册双栏，注册时二次确认密码；建立后清空上一位用户留在内存里的牌阵与历史 |
| `src/components/UserSwitcher.vue` | **重写**：原来的「本机档案切换」换成账号面板——看我是谁、改称呼、退出登录 |
| `server/routes/readings.ts` | 新增 `DELETE /:id` 与 `DELETE /`（清空），均按 user_id 过滤 |

`TarotCard.vue`、`CardDeck.vue`、`TarotCat.vue`、牌库数据**一行未动**。

**一个容易忽略的点**：服务端现在一次抽完整个牌阵，但 UX 仍是「点一次翻一张」。二者的差值在 `serverCards`（服务端返回的全副牌）与 `drawnCards`（已揭示的牌）——动画节奏留在前端，随机与落库在服务端。

**尚未做**：线索（threads）选择器、`outcome` 回填入口。

---

### 9.1 牌面素材

78 张插画源图放在 `picture/`（按批次分目录 `batch01` / `batch03-cups` … `batch06-pentacles`，文件名前缀就是牌号 `00`–`77`），大小 216 MB，不参与运行时。

```bash
npm run cards:build
```

`scripts/build-cards.mjs` 做三件事：等比缩放、居中裁成 2:3、编码 WebP（q82），输出 `public/cards/00.webp … 77.webp`。单张 57–156 KB，整副 8.85 MB，单张均 116 KB。

只做这三件事。不调色、不做画面修补、不重绘——源图画的是什么，牌面上就是什么，右下角的水印也原样留着。

裁切量：66 张源图本身就是 2:3，零裁切；12 张尺寸不齐（如圣杯女王 1024×1501），居中裁掉 0.1%–2.3%。

**路径只定义一处**：`src/utils/cardImage.ts` 的 `cardFaceUrl(cardId)`，`TarotCard.vue` 与 `DivinationView.vue` 共用。

- 文件名用补零牌号，不用 `nameEn` 拼路径——英文名带空格和介词（`The High Priestess`），拼出来不可靠，也容易漏改。
- 抽牌是「服务端一次性抽完整副、前端逐张揭示」。`preloadCardFaces()` 在进入揭示步骤前把整副牌的图拉进缓存，翻牌那一刻才不会先白一下再出现。
- 逆位只旋转 `<img>` 180°，`.card-foot` 里的牌名与正逆位标记保持正着读。字体排版版时代整张牌旋转会让牌名倒转，插画没有这个约束——画面倒过来才是塔罗的标准视觉语言。
- `public/cards/back.jpg` 是牌背，与牌面分开维护。

---

### 9.2 扇形牌堆（`src/components/CardFan.vue`）

抽牌步骤不是点一沓牌堆，而是把整副牌绕一个远心摊开成扇形，用户自己挑。桌面铺 78 张，窄屏减到 26 张——78 张挤在 390px 里每张只剩 4px，手指没法点。

**点击判定不绑在牌上**。每张牌只露出约 10px 的边缘，靠肉眼看准点的是哪一张并不现实。改成整个容器收一次指针事件，把指针位置折成「偏离中轴多少度」，再取角度最近的槽位。手机和鼠标走同一套逻辑。

三个必须踩准的几何点：

- **容器尺寸要按旋转后的投影算**。牌是转过角度的，最外侧那张旋转 47° 后水平和垂直都会外扩。只按牌中心的极坐标算宽度，边缘会顶出容器，扇形看着贴边。
- **判定坐标系用扇形自身的矩形**，不能用外层 `flex` 居中容器的。容器比扇形宽，「鼠标在正中间」会被算成偏右十几度。
- **transform 拆两层**：外层管位置和角度（展开、抽走），内层管「被抽出来」的抬升。混在一层会让展开动画和 hover 抬升互相覆盖。

**「挑哪一张」的语义**：用户挑的是位置，不是牌。牌面由服务端确定性抽好并落库（`serverCards`），点任意位置取的都是 `serverCards[currentPosition]`。挑的动作给了仪式感，随机与可复现留在服务端——这两个诉求本来就冲突，分开放才都成立。

抽走的那一张在扇形里留空（`opacity: 0`），牌阵对应位置同时出现背面并在 400ms 后翻开，所以点是「抽出→落位→翻开」的连续动作。

---

## 10. 实施阶段

| 阶段 | 内容 | 验收标准 | 状态 |
|---|---|---|---|
| **P0** | 服务端骨架、SQLite 建表（含 `threads`）、抽牌接口、解读接口（非流式，输出含 `memory`/`continuity` 字段） | 命令行能打通「抽牌→解读→存库」，解读内容明显强于静态牌义 | 已完成（smoke 21 项通过） |
| **P0.5** | LangChain agent 引擎：4 个工具（牌义/牌阵/线索历史/用量）、`createAgent` + `responseFormat`、引擎开关 | 工具数据源可靠，agent 可构造 | 已完成（agent-check 9 项通过，真实调用待填 key） |
| **P1** | 前端接线：抽牌走 API、解读页渲染结构化结果、历史页读库 | 浏览器里完整跑通，刷新不丢 | **已完成**（e2e 实测：抽牌→解读→历史，控制台 0 错误；档案切换 3→0→3） |
| **P2** | **跨会话记忆**：线索列表、创建占卜时选择线索、历史摘要注入 prompt、`continuity` 渲染 | 同一线索下第二次占卜，解读能主动提到上一次的结论 | 待做 |
| **P3** | SSE 流式输出、每日限额、重试与兜底 | 首字 2 秒内出现，不再干等 10 秒 | 待做 |
| **P4** | 会话内追问（`messages`）、`outcome` 结果回填、塔罗知识库 RAG | 能追问「那我该主动联系他吗」，且历史里能看到事后验证 | 待做 |

P0 先做非流式是对的：**先验证「解得准不准」，再优化「出得快不快」**。如果 prompt 效果不好，流式做得再顺也没意义。

P0.5 是并行支线，不阻断 P1：agent 引擎与 pipeline 共用同一套输出结构和数据表，前端不需要知道后端用的是哪个。**先做 P1 把前端接上**，agent 路径等有真实 key 后再实测对比。

P2 之所以排在流式前面：跨会话记忆是产品质感的分水岭（有记忆才像「一直在陪你」，没有就是个一次性工具），而流式只影响等待体验。不过表结构在 P0 就全建好，P2 只写逻辑，不返工。

---

## 11. 待确认

1. 是否需要 `deepseek-reasoner` 做「深度解读」开关（更慢更贵，但组合推理更细）？
2. 素材上传后，牌面图与 AI 解读的视觉层次怎么排（现在解读页是左侧大图 + 右文，加 AI 段落后可能需要重排版式）。
3. 历史记录本地已有一批 localStorage 数据，是否需要一次性迁移进 SQLite（旧记录没有 seed，只能按 `drawnCards` 里的 cardId 直接落库，无法复现抽牌过程）。
4. 线索的创建方式：创建占卜时手选（推荐，零误判），还是让模型根据问题自动归入已有线索（多一次调用）？
