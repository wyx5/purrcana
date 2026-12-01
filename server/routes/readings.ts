import { Hono } from 'hono';
import type { Context } from 'hono';
import { streamSSE } from 'hono/streaming';
import { customAlphabet } from 'nanoid';
import { db, now, plain } from '../db/client';
import { drawCards, getSpread } from '../lib/draw';
import { loadHistory } from '../lib/history';
import { interpretReading, isMockMode } from '../lib/deepseek';
import { interpretWithAgent, interpretWithAgentStream } from '../agent/interpret';
import { followUpStream } from '../agent/chat';
import { calcCost, getUsageToday, recordUsage } from '../lib/cost';
import { currentUserId, ensureUser, getUser } from '../lib/user';
import { listFollowups } from '../lib/followups';
import { PROMPT_VERSION } from '../prompts/interpret';
import type { InterpretInput, InterpretPayload } from '../prompts/interpret';
import type { DrawnCard } from '../../src/types';

const nano = customAlphabet('0123456789abcdefghijklmnopqrstuvwxyz', 12);

/**
 * 解读引擎：
 * - pipeline：代码预筛牌义 + 单次生成（默认，稳定、便宜）
 * - agent：LangChain createAgent，模型自己调工具查牌义（灵活，多几轮往返）
 * 没有 API Key 时强制走 pipeline，因为 agent 无法 mock。
 */
function resolveEngine(): 'agent' | 'pipeline' {
  if (isMockMode()) return 'pipeline';
  return process.env.INTERPRET_ENGINE === 'agent' ? 'agent' : 'pipeline';
}

export const readings = new Hono();

interface ReadingRow {
  id: string;
  user_id: string | null;
  thread_id: string | null;
  spread_id: string;
  question: string;
  seed: number;
  cards: string;
  memory_line: string | null;
  outcome: string | null;
  created_at: number;
}

interface InterpretationRow {
  id: string;
  reading_id: string;
  version: number;
  model: string;
  prompt_version: string;
  payload: string;
  raw: string | null;
  tokens_in: number;
  tokens_out: number;
  cost_cny: number;
  latency_ms: number;
  created_at: number;
}

/** 两个引擎共有的结果形状（agent 版多一个 toolCalls） */
interface AnyInterpretResult {
  payload: InterpretPayload;
  raw: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
  mocked: boolean;
  toolCalls?: number;
}

function toInterpretationDto(row: InterpretationRow) {
  return {
    id: row.id,
    version: row.version,
    model: row.model,
    promptVersion: row.prompt_version,
    payload: JSON.parse(row.payload),
    tokensIn: row.tokens_in,
    tokensOut: row.tokens_out,
    costCny: row.cost_cny,
    latencyMs: row.latency_ms,
    createdAt: row.created_at,
  };
}

// ---------- 解读：共用准备与落库 ----------

type InterpretPrep =
  | { kind: 'error'; res: Response }
  | { kind: 'cached'; dto: ReturnType<typeof toInterpretationDto> }
  | {
      kind: 'ready';
      userId: string;
      readingId: string;
      input: InterpretInput;
      version: number;
      engine: 'agent' | 'pipeline';
    };

/** 解读前的全部校验与装配：归属、缓存、预算、牌阵数据 */
async function prepareInterpret(c: Context, force: boolean, id: string): Promise<InterpretPrep> {
  const userId = currentUserId(c);

  const reading = plain<ReadingRow | undefined>(
    db.prepare('SELECT * FROM readings WHERE id = ? AND user_id = ?').get(id, userId),
  );
  if (!reading) {
    return { kind: 'error', res: c.json({ error: '占卜记录不存在' }, 404) };
  }

  if (!force) {
    const existing = plain<InterpretationRow | undefined>(
      db
        .prepare('SELECT * FROM interpretations WHERE reading_id = ? ORDER BY version DESC LIMIT 1')
        .get(id),
    );
    if (existing) {
      return { kind: 'cached', dto: toInterpretationDto(existing) };
    }
  }

  const usage = getUsageToday(userId);
  if (usage.exceeded) {
    return { kind: 'error', res: c.json({ error: '今日额度已用完，明天再来喵', usage }, 429) };
  }

  const spread = getSpread(reading.spread_id);
  if (!spread) {
    return { kind: 'error', res: c.json({ error: '牌阵数据缺失' }, 500) };
  }

  const drawn = JSON.parse(reading.cards) as DrawnCard[];
  const history = loadHistory(reading.thread_id, reading.id);
  const versionRow = db
    .prepare('SELECT COALESCE(MAX(version), 0) AS v FROM interpretations WHERE reading_id = ?')
    .get(id) as { v: number };

  return {
    kind: 'ready',
    userId,
    readingId: id,
    input: {
      question: reading.question,
      spread,
      drawn,
      history,
      threadId: reading.thread_id,
      userId,
      profile: getUser(userId),
    },
    version: versionRow.v + 1,
    engine: resolveEngine(),
  };
}

/** 生成结果落库：写 interpretations、回填 memory_line、计费用 */
function persistInterpretation(
  readingId: string,
  userId: string,
  version: number,
  result: AnyInterpretResult,
): ReturnType<typeof toInterpretationDto> {
  const cost = result.mocked ? 0 : calcCost(result.tokensIn, result.tokensOut);
  const ts = now();
  const interpId = nano();

  db.prepare(
    `INSERT INTO interpretations
      (id, reading_id, version, model, prompt_version, payload, raw,
       tokens_in, tokens_out, cost_cny, latency_ms, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    interpId,
    readingId,
    version,
    result.model,
    PROMPT_VERSION,
    JSON.stringify(result.payload),
    result.raw,
    result.tokensIn,
    result.tokensOut,
    cost,
    result.latencyMs,
    ts,
  );

  // 把摘要、关键词、标签写回 readings：
  // 摘要供下次同线索解读时引用；关键词与标签供画像页聚合「最近在问什么」。
  // 冗余一份的原因是不想每次统计都去解 payload 里那份完整的解读 JSON。
  db.prepare(
    'UPDATE readings SET memory_line = ?, keywords = ?, tags = ? WHERE id = ? AND user_id = ?',
  ).run(
    result.payload.memory.line,
    JSON.stringify(result.payload.keywords ?? []),
    JSON.stringify(result.payload.memory.tags ?? []),
    readingId,
    userId,
  );

  if (!result.mocked) recordUsage(cost, userId);

  return {
    id: interpId,
    version,
    model: result.model,
    promptVersion: PROMPT_VERSION,
    payload: result.payload,
    tokensIn: result.tokensIn,
    tokensOut: result.tokensOut,
    costCny: Number(cost.toFixed(6)),
    latencyMs: result.latencyMs,
    createdAt: ts,
  };
}

// ---------- 解读端点 ----------

/** 生成解读（一次性 JSON）：幂等，已存在则直接返回 */
readings.post('/:id/interpret', async (c) => {
  const prep = await prepareInterpret(c, Boolean((await bodyOf(c)).force), c.req.param('id'));
  if (prep.kind === 'error') return prep.res;

  if (prep.kind === 'cached') {
    return c.json({ cached: true, interpretation: prep.dto });
  }

  const { userId, readingId, input, version, engine } = prep;

  let result: AnyInterpretResult;
  try {
    result =
      engine === 'agent'
        ? await interpretWithAgent(input)
        : await interpretReading(input);
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : '模型调用失败', engine },
      502,
    );
  }

  const dto = persistInterpretation(readingId, userId, version, result);

  return c.json({
    cached: false,
    mocked: result.mocked,
    engine,
    toolCalls: result.toolCalls ?? 0,
    interpretation: dto,
    usage: getUsageToday(userId),
  });
});

/** 生成解读（SSE 流式）：agent 引擎推送工具调用进度，pipeline 直接给结果 */
readings.post('/:id/interpret/stream', async (c) => {
  const body = await bodyOf(c);
  const prep = await prepareInterpret(c, Boolean(body.force), c.req.param('id'));
  if (prep.kind === 'error') return prep.res;

  return streamSSE(c, async (stream) => {
    // 命中缓存：不发进度，直接给结果
    if (prep.kind === 'cached') {
      await stream.writeSSE({
        event: 'done',
        data: JSON.stringify({ cached: true, interpretation: prep.dto }),
      });
      return;
    }

    const { userId, readingId, input, version, engine } = prep;

    try {
      if (engine === 'pipeline') {
        // pipeline 一次性生成，无过程事件可发
        const result = await interpretReading(input);
        const dto = persistInterpretation(readingId, userId, version, result);
        await stream.writeSSE({
          event: 'done',
          data: JSON.stringify({
            cached: false,
            mocked: result.mocked,
            engine,
            interpretation: dto,
            usage: getUsageToday(userId),
          }),
        });
        return;
      }

      for await (const ev of interpretWithAgentStream(input)) {
        if (ev.type === 'progress') {
          await stream.writeSSE({ event: 'progress', data: JSON.stringify(ev) });
          continue;
        }
        const dto = persistInterpretation(readingId, userId, version, ev.result);
        await stream.writeSSE({
          event: 'done',
          data: JSON.stringify({
            cached: false,
            mocked: false,
            engine,
            toolCalls: ev.result.toolCalls ?? 0,
            interpretation: dto,
            usage: getUsageToday(userId),
          }),
        });
      }
    } catch (err) {
      await stream.writeSSE({
        event: 'error',
        data: JSON.stringify({
          error: err instanceof Error ? err.message : '模型调用失败',
          engine,
        }),
      });
    }
  });
});

// ---------- 追问端点 ----------

interface LatestInterp {
  version: number;
  payload: InterpretPayload;
}

function latestInterpretation(readingId: string): LatestInterp | null {
  const row = plain<Pick<InterpretationRow, 'version' | 'payload'> | undefined>(
    db
      .prepare('SELECT version, payload FROM interpretations WHERE reading_id = ? ORDER BY version DESC LIMIT 1')
      .get(readingId),
  );
  return row ? { version: row.version, payload: JSON.parse(row.payload) } : null;
}

/** 组装追问的输入；校验失败时返回错误响应 */
async function prepareFollowup(
  c: Context,
  id: string,
): Promise<{ error: Response } | Parameters<typeof followUpStream>[0]> {
  const userId = currentUserId(c);
  const body = await bodyOf(c);
  const question = String(body.question ?? '').trim();

  const reading = plain<ReadingRow | undefined>(
    db.prepare('SELECT * FROM readings WHERE id = ? AND user_id = ?').get(id, userId),
  );
  if (!reading) return { error: c.json({ error: '占卜记录不存在' }, 404) };

  if (!question) return { error: c.json({ error: '追问内容不能为空' }, 400) };
  if (question.length > 500) return { error: c.json({ error: '追问最多 500 字' }, 400) };

  const usage = getUsageToday(userId);
  if (usage.exceeded) {
    return { error: c.json({ error: '今日额度已用完，明天再来喵', usage }, 429) };
  }

  const interp = latestInterpretation(id);
  if (!interp) return { error: c.json({ error: '请先生成解读，再进行追问' }, 400) };

  const spread = getSpread(reading.spread_id);
  if (!spread) return { error: c.json({ error: '牌阵数据缺失' }, 500) };

  return {
    readingId: id,
    userId,
    version: interp.version,
    question,
    context: {
      question: reading.question,
      spreadName: spread.name,
      cards: JSON.parse(reading.cards) as DrawnCard[],
      payload: interp.payload,
      profile: getUser(userId),
    },
  };
}

/** 追问历史（当前解读版本下的对话） */
readings.get('/:id/followups', (c) => {
  const userId = currentUserId(c);
  const id = c.req.param('id');

  const reading = plain<Pick<ReadingRow, 'id'> | undefined>(
    db.prepare('SELECT id FROM readings WHERE id = ? AND user_id = ?').get(id, userId),
  );
  if (!reading) return c.json({ error: '占卜记录不存在' }, 404);

  const interp = latestInterpretation(id);
  const version = interp?.version ?? 0;

  return c.json({
    version,
    items: version > 0 ? listFollowups(id, version) : [],
  });
});

/** 追问（一次性 JSON） */
readings.post('/:id/followups', async (c) => {
  const prep = await prepareFollowup(c, c.req.param('id'));
  if ('error' in prep) return prep.error;

  let final: { answer: string; tokensIn: number; tokensOut: number; costCny: number; mocked: boolean } | null = null;
  try {
    for await (const ev of followUpStream(prep)) {
      if (ev.type === 'done') final = ev;
    }
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : '模型调用失败' },
      502,
    );
  }

  if (!final) return c.json({ error: '没有获得回答' }, 502);

  return c.json({
    answer: final.answer,
    mocked: final.mocked,
    tokensIn: final.tokensIn,
    tokensOut: final.tokensOut,
    costCny: final.costCny,
    usage: getUsageToday(prep.userId),
  });
});

/** 追问（SSE 流式）：delta 为正文片段，done 为完整回答 */
readings.post('/:id/followups/stream', async (c) => {
  const prep = await prepareFollowup(c, c.req.param('id'));
  if ('error' in prep) return prep.error;

  return streamSSE(c, async (stream) => {
    try {
      for await (const ev of followUpStream(prep)) {
        if (ev.type === 'progress') {
          await stream.writeSSE({ event: 'progress', data: JSON.stringify(ev) });
        } else if (ev.type === 'delta') {
          await stream.writeSSE({ event: 'delta', data: JSON.stringify(ev) });
        } else {
          await stream.writeSSE({ event: 'done', data: JSON.stringify(ev) });
        }
      }
    } catch (err) {
      await stream.writeSSE({
        event: 'error',
        data: JSON.stringify({ error: err instanceof Error ? err.message : '模型调用失败' }),
      });
    }
  });
});

// ---------- 基础端点 ----------

async function bodyOf(c: Context): Promise<Record<string, unknown>> {
  return (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
}

/** 创建占卜：服务端抽牌并落库 */
readings.post('/', async (c) => {
  const userId = currentUserId(c);
  ensureUser(userId);

  const body = await bodyOf(c);
  const spreadId = String(body.spreadId ?? '');
  const question = String(body.question ?? '').trim() || '请给我指引';
  const threadId = body.threadId ? String(body.threadId) : null;

  const spread = getSpread(spreadId);
  if (!spread) return c.json({ error: `未知的牌阵: ${spreadId}` }, 400);
  if (question.length > 500) return c.json({ error: '问题最多 500 字' }, 400);

  if (threadId) {
    // 必须校验归属：否则传别人的 threadId 就能把占卜塞进别人的线索里
    const exists = db
      .prepare('SELECT id FROM threads WHERE id = ? AND user_id = ?')
      .get(threadId, userId);
    if (!exists) return c.json({ error: `线索不存在: ${threadId}` }, 400);
  }

  const id = nano();
  const seed = Math.floor(Math.random() * 2 ** 31);
  const drawn = drawCards(spread, seed);
  const ts = now();

  db.prepare(
    `INSERT INTO readings (id, user_id, thread_id, spread_id, question, seed, cards, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, userId, threadId, spreadId, question, seed, JSON.stringify(drawn), ts);

  if (threadId) {
    db.prepare('UPDATE threads SET last_at = ? WHERE id = ?').run(ts, threadId);
  }

  return c.json({
    id,
    seed,
    threadId,
    spread: { id: spread.id, name: spread.name, cardCount: spread.cardCount },
    question,
    cards: drawn,
    createdAt: ts,
  });
});

/** 历史列表 */
readings.get('/', (c) => {
  const userId = currentUserId(c);
  const limit = Math.min(Number(c.req.query('limit') ?? 20), 100);
  const threadId = c.req.query('threadId');

  const rows = (
    threadId
      ? db
          .prepare(
            `SELECT id, user_id, thread_id, spread_id, question, seed, cards, memory_line, outcome, created_at
               FROM readings WHERE user_id = ? AND thread_id = ?
              ORDER BY created_at DESC LIMIT ?`,
          )
          .all(userId, threadId, limit)
      : db
          .prepare(
            `SELECT id, user_id, thread_id, spread_id, question, seed, cards, memory_line, outcome, created_at
               FROM readings WHERE user_id = ?
              ORDER BY created_at DESC LIMIT ?`,
          )
          .all(userId, limit)
  ) as unknown as ReadingRow[];

  return c.json({
    items: rows.map((r) => ({
      id: r.id,
      threadId: r.thread_id,
      spreadId: r.spread_id,
      question: r.question,
      seed: r.seed,
      cards: JSON.parse(r.cards),
      memoryLine: r.memory_line,
      outcome: r.outcome,
      createdAt: r.created_at,
      hasInterpretation: Boolean(
        db.prepare('SELECT 1 FROM interpretations WHERE reading_id = ? LIMIT 1').get(r.id),
      ),
    })),
  });
});

/** 单条详情：会话 + 最新解读 */
readings.get('/:id', (c) => {
  const userId = currentUserId(c);
  const id = c.req.param('id');
  const reading = plain<ReadingRow | undefined>(
    db.prepare('SELECT * FROM readings WHERE id = ? AND user_id = ?').get(id, userId),
  );
  if (!reading) return c.json({ error: '占卜记录不存在' }, 404);

  const interp = plain<InterpretationRow | undefined>(
    db
      .prepare('SELECT * FROM interpretations WHERE reading_id = ? ORDER BY version DESC LIMIT 1')
      .get(id),
  );

  return c.json({
    id: reading.id,
    threadId: reading.thread_id,
    spreadId: reading.spread_id,
    question: reading.question,
    seed: reading.seed,
    cards: JSON.parse(reading.cards),
    memoryLine: reading.memory_line,
    outcome: reading.outcome,
    createdAt: reading.created_at,
    interpretation: interp ? toInterpretationDto(interp) : null,
  });
});

/** 回填事情的实际结果 */
readings.patch('/:id/outcome', async (c) => {
  const userId = currentUserId(c);
  const id = c.req.param('id');
  const body = await bodyOf(c);
  const outcome = String(body.outcome ?? '').trim();

  const reading = db
    .prepare('SELECT id FROM readings WHERE id = ? AND user_id = ?')
    .get(id, userId);
  if (!reading) return c.json({ error: '占卜记录不存在' }, 404);

  db.prepare('UPDATE readings SET outcome = ? WHERE id = ?').run(outcome || null, id);
  return c.json({ ok: true, id, outcome });
});

/** 删除单条（解读、追问由外键级联删除；线索保留） */
readings.delete('/:id', (c) => {
  const userId = currentUserId(c);
  const id = c.req.param('id');

  const exists = db
    .prepare('SELECT id FROM readings WHERE id = ? AND user_id = ?')
    .get(id, userId);
  if (!exists) return c.json({ error: '占卜记录不存在' }, 404);

  db.prepare('DELETE FROM readings WHERE id = ?').run(id);
  return c.json({ ok: true, id });
});

/** 清空当前用户的全部占卜记录（线索不动） */
readings.delete('/', (c) => {
  const userId = currentUserId(c);
  const info = db.prepare('DELETE FROM readings WHERE user_id = ?').run(userId);
  return c.json({ ok: true, deleted: Number(info.changes) });
});
