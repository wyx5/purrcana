# Purrcana · 普尔卡纳

**领域语料增强的 LLM 塔罗解读应用**

[![CI](https://github.com/wyx5/purrcana/actions/workflows/ci.yml/badge.svg)](https://github.com/wyx5/purrcana/actions/workflows/ci.yml)

![封面](public/art/cover.jpg)

78 张牌，每一张都是水彩插画。抽牌、洗牌、翻牌是可复现的；解读由 DeepSeek 生成，
但它不是凭空发挥——每张牌怎么读，先来自一套自建的 109 段语料库。

| 层 | 选型 |
|---|---|
| 前端 | Vue 3.5 · TypeScript 5.8 · Vite 6 · Pinia · Tailwind 3.4 |
| 后端 | Hono 4 · `node:sqlite`（WAL、版本化迁移）· zod 4 |
| 认证 | scrypt 加盐哈希 · 服务端会话表 · httpOnly Cookie |
| 模型 | DeepSeek Chat · openai SDK · LangChain `createAgent` · LangGraph `MemorySaver` |
| 检索 | SQLite FTS5 虚拟表 · 中文单字/双字 n-gram 切分 |
| 工程 | vue-tsc · tsx · GitHub Actions · Docker |

## 快速开始

```bash
npm install
npm run server   # 后端 8787
npm run dev      # 前端 5173
```

第一次打开会停在注册页。第一个账号自动成为管理员，并可继承单机时代的记录；
之后每个账号的牌阵、历史、额度互相独立。登录状态保持 30 天。

模型 Key 是全站共用的，只有管理员能改：登录后进 `设置` 填。

进 `画像` 可以填称呼、生日、平时在意的方向、长期背景和表达偏好。这些不参与抽牌，
只决定解读时怎么称呼你、用什么语气——填多少算多少，空着的字段不会被写进 prompt。

两个服务都监听 `0.0.0.0`，启动日志会打印本机的局域网地址——
手机连同一个 WiFi，直接打开 `http://192.168.x.x:5173` 就能用，不用再挤在本机浏览器里。

## 五个设计决定

**检索用 FTS5，不用向量库。**
语料是 109 段结构化文本，查询多是「逆位怎么读」「宫廷牌指人还是指态度」这类明确命题，
词法检索足够准，还能给出确切出处。为了这个体量引入第三方向量服务或本地 embedding 模型，
换来的模糊匹配收益抵不过成本。切词自己做：中文单字 + 相邻双字，查询侧剔除虚词，
AND 命中加权 ×1.35、标题命中 ×1.45，OR 兜底。

**抽牌必须可复现。**
服务端用 seed 抽牌并落库，同一 seed 重放同一副牌。历史记录里的牌永远还原得回来——
「随机」和「可审计」不冲突，抽牌随机，但结果可复现。

**解读与追问拆成两条链路。**
首轮解读按 `cardId` 精确注入牌面读法，确定性信息不交给关键词猜测；
追问走独立 agent + `MemorySaver`，记住这次抽了什么牌、前面说过什么。
两条链路共用同一套 prompt 装配与语料检索。

<img src="docs/assets/fan.webp" width="720" alt="扇形选牌">

**身份靠会话，不靠请求头。**
早期版本把「我是谁」存在 localStorage 里随 `X-User-Id` 头发出去，那不是认证，
是自报家门——改一下就能读别人的历史。现在服务端签发会话：口令用 scrypt 加盐哈希，
会话表只存 token 的 sha256，token 本身放在 httpOnly Cookie 里，前端拿不到也改不了。
鉴权收敛在 `currentUserId()` 一处：取不到会话就抛 401，由统一错误出口转成 JSON，
每个业务路由不用重复写「没登录怎么办」，也漏不掉。写全站配置（模型 Key）再加一层管理员判定。

**画像只写填过的字段。**
`users` 表里那几列（称呼、生日、关注方向、长期背景、语气）不会自动进 prompt——
`buildProfileBlock()` 逐项判断，空的直接跳过，整份都空就返回空串。原因很实际：
模型看到「背景：null」会当成事实用。背景一律标注成「参照」，并明写「不要当成
本次问题的前提」，否则三个月前那句「最近在换工作」会被硬套进今天问的别的事。
语气存的不是标签而是指令：`direct` 展开成「先给判断再给理由」——只给一个词，
模型只能猜你想要什么。

<img src="docs/assets/profile.webp" width="720" alt="画像页">

## 校验

```bash
npm run check
```

一条命令跑完 87 项：前端类型检查与构建、后端类型检查、语料检索 10 项、
Agent 调度 9 项、接口回归 68 项（含注册、登录、越权、退出、画像注入五类断言）。
CI 上每次推送自动执行。

接口回归用独立临时库，跑完自动清理，不碰主库。

## 项目结构

```
src/           前端：9 个页面、10 个组件、Pinia store、API 封装
server/
  routes/      25 个 REST 与 SSE 接口（含认证 5 个）
  agent/       LangChain agent：解读、追问、工具注册
  lib/         抽牌、语料检索、模型客户端、计费、会话与口令
  prompts/     解读与追问的 prompt 装配、画像块生成
  lore/        109 段解读语料（markdown，段头带元信息）
  db/          迁移脚本，靠 PRAGMA user_version 递增
scripts/       牌面素材管线、CDP 截图与调试脚本
docs/          ARCHITECTURE.md：数据模型、API 契约、prompt 结构
```

## 更多

架构、数据模型、prompt 设计、成本控制都在 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)。

牌面素材源图不在仓库里：78 张原图共 216 MB，经等比缩放、2:3 居中裁切与 WebP 编码
压到 8.85 MB 后放在 `public/cards/`，由 `npm run cards:build` 生成。
