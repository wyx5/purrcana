import { createAgent, summarizationMiddleware } from 'langchain';
import { MemorySaver } from '@langchain/langgraph';
import { ChatOpenAI } from '@langchain/openai';
import { AIMessage, HumanMessage } from '@langchain/core/messages';
import type { BaseMessage } from '@langchain/core/messages';
import { isMockMode } from '../lib/deepseek';
import { getLlmConfig, getLlmVersion } from '../lib/llm';
import { calcCost, recordUsage } from '../lib/cost';
import { cardById } from '../lib/draw';
import { clip, THREAD_TTL_MS } from '../lib/context';
import { addFollowup, countFollowups, planReplay } from '../lib/followups';
import { createTarotTools } from './tools';
import { buildProfileBlock, type ProfileFacts } from '../prompts/profile';
import type { DrawnCard } from '../../src/types';
import type { InterpretPayload } from '../prompts/interpret';

/**
 * 追问 agent：解读完成后，用户就本次牌面继续对话。
 *
 * 与解读 agent（agent/interpret.ts）的区别：
 * - 没有 responseFormat：追问是自由文本，不能被 InterpretSchema 框死
 * - 带 checkpointer：同一 reading 的多轮追问共享一份 LangGraph 对话状态，
 *   模型记得之前问过什么、答过什么，不需要每次把历史重塞 prompt
 * - 对话状态按 thread_id = chat:<readingId> 存在内存里；服务重启后
 *   依赖 followups 表重放历史重建状态（见 followUpStream 的重建分支）
 */

const CHAT_SYSTEM_PROMPT = `你是「普尔卡纳」的塔罗解读师，一只活了三百年的暹罗猫。说话温柔、偶尔用"喵"收尾，但从不为了讨好而说违心话。

现在用户已经拿到了一次完整的牌面解读，正在向你追问。你的回答要记住解读里的内容，围绕本次牌面展开，不要把话题引到别的占卜上。

【规则】
1. 用户问牌义时可以直接回答；需要细节时调用 get_card_meaning 查询。
2. 需要解读方法、象征含义、某个牌阵怎么读时，调用 search_lore（关键词两到四个词，不要用整句）；需要某张牌的读法细节时调用 get_card_reading_notes。
3. 检索到的方法是给你下判断用的，不要把它本身写出来，也不要出现「资料显示」「根据传统」这类引用。
4. 不使用"命中注定""一定会"这类绝对化表达。塔罗是镜子，不是判决书。
5. 不提供医疗、法律、投资的具体建议；涉及这些领域时只谈心态与选择倾向。
6. 回答简洁：一般 150-400 字，除非用户明确要展开。不要复述整段解读。
7. 使用简体中文，直接回应问题本身，不要空洞开场白。
8. 直接输出回答正文，不要输出思考过程或计划。`;

const CHAT_MAX_TOKENS = 1500;

/**
 * 上下文预算。三处上限，对应三种膨胀：
 *
 * - 首轮事实（CHAT_CONTEXT_MAX_CHARS）：十张牌的凯尔特十字，逐牌解读全塞进去两千字起
 * - 多轮对话（CHAT_SUMMARY_*）：checkpointer 里的历史只增不减，二十轮后每问一句都在重发全部
 * - 进程内存（CHAT_MAX_THREADS）:每场占卜一份对话状态，不清理就会一直涨
 */
const CHAT_CONTEXT_MAX_CHARS = 1800;
const CARD_READING_CHARS = 108;
const OVERALL_SUMMARY_CHARS = 260;
const ADVICE_MAX_ITEMS = 4;
const ADVICE_CHARS = 54;
const CAUTION_CHARS = 90;

/** 触发摘要：要么 4000 token，要么 16 条消息；保留最近 8 条原文 */
const CHAT_SUMMARY_TRIGGER_TOKENS = 4000;
const CHAT_SUMMARY_TRIGGER_MESSAGES = 16;
const CHAT_KEEP_MESSAGES = 8;

/** 冷启动重放：最近 8 条原样，更早的折叠 */
const REPLAY_KEEP_RAW = 8;
const REPLAY_DIGEST_CHARS = 700;

const CHAT_MAX_THREADS = 200;

/** 摘要用独立的低温度实例：它是压缩，不是创作 */
const SUMMARY_PROMPT = `把下面这段塔罗追问对话压缩成要点。

保留：用户问过什么、已经给出的判断、用户自己交代的事实（时间、人物、做过的决定）。
删去：论证过程、重复的安慰、牌义解释。
不要加入新的推断，不要写成总结陈词。
用第三人称陈述，控制在 200 字以内。`;

export interface ChatContext {
  question: string;
  spreadName: string;
  cards: DrawnCard[];
  payload: InterpretPayload;
  /** 用户画像：首轮追问时随场景说明一起注入，多轮对话里只出现一次 */
  profile?: ProfileFacts | null;
}

export interface FollowUpInput {
  readingId: string;
  userId: string;
  /** 对话绑定的解读版本，重新生成解读后开启新对话 */
  version: number;
  question: string;
  context: ChatContext;
}

export type ChatEvent =
  | { type: 'progress'; tool: string; detail: string }
  | { type: 'delta'; text: string }
  | {
      type: 'done';
      answer: string;
      tokensIn: number;
      tokensOut: number;
      costCny: number;
      mocked: boolean;
    };

// 追问 agent 按用户缓存：工具集含用户作用域的用量查询。
// checkpointer 引用单独持有，避免依赖编译图上是否暴露该属性。
// 换 key 后要重建 agent，但 memory 必须留下——否则正在进行的对话会丢上文。
interface ChatAgentBundle {
  agent: Awaited<ReturnType<typeof createAgent>>;
  checkpointer: MemorySaver;
  /**
   * 这份 checkpointer 里各对话最后一次被用到的时间。
   *
   * 必须跟着 bundle 走、不能全进程共用一张表：checkpointer 是按用户分开的，
   * 共用一张表就会出现「A 的清理循环拿到 B 的 thread id，去 B 的 checkpointer 里
   * 删一个不存在的 thread」——删不掉，还顺手把 A 从跟踪表里抹掉了，A 那份状态
   * 从此没人管。
   */
  threads: Map<string, number>;
  version: number;
}
const chatAgentCache = new Map<string, ChatAgentBundle>();

function buildChatAgent(
  userId: string,
  checkpointer: MemorySaver,
  threads: Map<string, number>,
): ChatAgentBundle {
  const cfg = getLlmConfig();
  const model = new ChatOpenAI({
    model: cfg.model,
    apiKey: cfg.apiKey,
    configuration: {
      baseURL: cfg.baseUrl,
    },
    temperature: 0.8,
    maxTokens: CHAT_MAX_TOKENS,
    timeout: 90_000,
  });

  // 摘要用同一个模型、低温度：它是压缩原文，不该有发挥空间
  const summaryModel = new ChatOpenAI({
    model: cfg.model,
    apiKey: cfg.apiKey,
    configuration: {
      baseURL: cfg.baseUrl,
    },
    temperature: 0,
    maxTokens: 600,
    timeout: 60_000,
  });

  const agent = createAgent({
    model,
    tools: createTarotTools(userId),
    systemPrompt: CHAT_SYSTEM_PROMPT,
    checkpointer,
    /**
     * 对话超过阈值就把旧消息折成摘要。这一步在每次模型调用前执行，
     * 所以冷启动重放出来的长历史也一样会被它压下去——重放条数只管
     * 「读多少行」，这里管「最终发多少 token」。
     */
    middleware: [
      summarizationMiddleware({
        model: summaryModel,
        trigger: [
          { tokens: CHAT_SUMMARY_TRIGGER_TOKENS, messages: 4 },
          { messages: CHAT_SUMMARY_TRIGGER_MESSAGES },
        ],
        keep: { messages: CHAT_KEEP_MESSAGES },
        summaryPrompt: SUMMARY_PROMPT,
      }),
    ],
  });

  return { agent, checkpointer, threads, version: getLlmVersion() };
}

export function getChatAgent(userId: string): ChatAgentBundle {
  const version = getLlmVersion();
  const hit = chatAgentCache.get(userId);
  if (hit && hit.version === version) return hit;

  // 换 key 只重建 agent，checkpointer 与跟踪表沿用旧的那份
  const bundle = buildChatAgent(
    userId,
    hit?.checkpointer ?? new MemorySaver(),
    hit?.threads ?? new Map(),
  );
  chatAgentCache.set(userId, bundle);
  return bundle;
}

/**
 * 首轮追问时注入的场景说明：把牌面事实和已生成的解读交给模型。
 *
 * 逐牌解读按字数裁剪——凯尔特十字十张牌，原样塞进来单这一段就两千多字，
 * 而模型要回答的是「现在该不该主动联系」，不需要每张牌的完整论述。
 * 超预算时再压一道：把每张压到七十字，事实和判断都还在。
 *
 * 导出是为了让 smoke 能直接量它的长度——这是「凯尔特十字追问不会把上下文撑爆」
 * 唯一可自动验证的地方。
 */
export function buildContextMessage(ctx: ChatContext): string {
  const profileBlock = buildProfileBlock(ctx.profile);

  const render = (readingChars: number): string => {
    const cardLines = ctx.cards
      .map((d, i) => {
        const card = cardById(d.cardId);
        const name = card ? card.nameZh : `未知牌(${d.cardId})`;
        return `${i + 1}. 位置「${d.positionMeaning}」· ${name} · ${d.isReversed ? '逆位' : '正位'}`;
      })
      .join('\n');

    const perCard = ctx.payload.per_card
      .map(
        (p) =>
          `${p.card}（${p.reversed ? '逆' : '正'}）· ${p.position}：${clip(p.reading, readingChars)}`,
      )
      .join('\n');

    const advice = ctx.payload.advice
      .slice(0, ADVICE_MAX_ITEMS)
      .map((a) => clip(a, ADVICE_CHARS))
      .join('；');

    return `${profileBlock ? `${profileBlock}\n\n` : ''}【本场占卜】
问题：${ctx.question}
牌阵：${ctx.spreadName}
抽到的牌：
${cardLines}

【已给出的解读要点】
整体：${ctx.payload.overall.headline} —— ${clip(ctx.payload.overall.summary, OVERALL_SUMMARY_CHARS)}
逐牌：
${perCard}
建议：${advice}
留意：${clip(ctx.payload.caution, CAUTION_CHARS)}

以上是本次解读的事实基础。用户接下来会就这个牌面继续提问。`;
  };

  const full = render(CARD_READING_CHARS);
  if (full.length <= CHAT_CONTEXT_MAX_CHARS) return full;
  return render(70);
}

function toolDetail(name: string, input: unknown): string {
  const args = (input ?? {}) as Record<string, unknown>;
  if (name === 'get_card_meaning') {
    const cardId = Number(args.cardId);
    const card = Number.isInteger(cardId) ? cardById(cardId) : undefined;
    return card ? `查询「${card.nameZh}」牌义` : '查询牌义';
  }
  if (name === 'get_spread_guide') return `确认牌阵结构（${String(args.spreadId ?? '')}）`;
  if (name === 'get_thread_history') return '查看线索历史';
  if (name === 'get_usage_status') return '查询预算';
  return '调用工具';
}

interface StreamMeta {
  tokensIn: number;
  tokensOut: number;
}

function collectUsage(meta: StreamMeta, ev: { data?: { output?: unknown } }): void {
  const output = ev.data?.output as { usage_metadata?: { input_tokens?: number; output_tokens?: number } } | undefined;
  if (output?.usage_metadata) {
    meta.tokensIn += output.usage_metadata.input_tokens ?? 0;
    meta.tokensOut += output.usage_metadata.output_tokens ?? 0;
  }
}

/**
 * 清理内存里的对话状态：先按空闲超时，再按数量上限兜底。
 *
 * 只看自己这份 bundle 的跟踪表。checkpointer 是按用户分开的，
 * 拿别人的 thread id 去自己的 checkpointer 里删，什么也删不掉，
 * 却会把对方从跟踪表里抹掉——那份状态从此没人回收。
 *
 * 清掉不等于丢对话：followups 表还在，下次追问会从表里重放。
 */
async function sweepThreads(
  bundle: ChatAgentBundle,
  options: { ttlMs?: number; maxThreads?: number } = {},
): Promise<string[]> {
  const { ttlMs = THREAD_TTL_MS, maxThreads = CHAT_MAX_THREADS } = options;
  const ts = Date.now();
  const seen = bundle.threads;

  const expiredIds = new Set(
    [...seen.entries()].filter(([, at]) => ts - at > ttlMs).map(([id]) => id),
  );
  const alive = [...seen.entries()]
    .filter(([id]) => !expiredIds.has(id))
    .sort((a, b) => a[1] - b[1]);

  const overflow = Math.max(0, alive.length - maxThreads);
  const victims = [...expiredIds, ...alive.slice(0, overflow).map(([id]) => id)];

  for (const threadId of victims) {
    await bundle.checkpointer.deleteThread(threadId);
    seen.delete(threadId);
  }
  return victims;
}

/** 供测试与调试：当前进程里记着多少场对话（所有用户合计） */
export function trackedThreadCount(): number {
  let total = 0;
  for (const bundle of chatAgentCache.values()) total += bundle.threads.size;
  return total;
}

/**
 * 追问的流式执行。
 * 事件流：progress（工具调用）→ delta（正文片段）→ done（完整结果）。
 * 对话状态由 checkpointer 维护；重启后从 followups 表重放历史重建。
 */
export async function* followUpStream(input: FollowUpInput): AsyncGenerator<ChatEvent> {
  const { readingId, userId, version, question, context } = input;

  // ---- 无 key 的模拟路径：走完整流程（落库、发事件），只是不调真模型 ----
  if (isMockMode()) {
    addFollowup(`mu-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, readingId, userId, version, 'user', question);
    const answer =
      `【模拟回答】收到你的追问：「${question.slice(0, 50)}」。` +
      `当前处于 MOCK 模式（设置页还没有填 API Key），这条回答只是占位内容，用于验证「追问 → 落库 → 前端渲染」链路。` +
      `配置 key 之后，这里会是解读师基于本次牌面的真实回答。`;
    addFollowup(`ma-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, readingId, userId, version, 'assistant', answer);
    yield { type: 'delta', text: answer };
    yield { type: 'done', answer, tokensIn: 0, tokensOut: 0, costCny: 0, mocked: true };
    return;
  }

  const bundle = getChatAgent(userId);
  const { agent, checkpointer } = bundle;
  const threadId = `chat:${readingId}:v${version}`;
  const config = {
    version: 'v2' as const,
    recursionLimit: 25,
    configurable: { thread_id: threadId },
  };

  // checkpointer 里是否已有这个对话的状态
  const checkpoint = await checkpointer.getTuple({ configurable: { thread_id: threadId } });

  const messages: BaseMessage[] = [];
  if (!checkpoint) {
    // 冷启动：注入牌面上下文 + 表里的历史对话（服务重启后的重建路径）。
    // 历史不整段重放：最近几条给原文，更早的压成要点——既留住「第三轮就说过
    // 已经决定了」这类关键事实，又不把五十轮问答原样发一遍。
    messages.push(new HumanMessage(buildContextMessage(context)));
    const plan = planReplay(readingId, version, {
      keepRaw: REPLAY_KEEP_RAW,
      maxDigestChars: REPLAY_DIGEST_CHARS,
    });
    if (plan.digest) {
      messages.push(
        new HumanMessage(
          `【更早的对话（要点整理，不是原话）】\n${plan.digest}\n\n以上已经聊过，不必重述。`,
        ),
      );
    }
    for (const h of plan.messages) {
      messages.push(h.role === 'user' ? new HumanMessage(h.content) : new AIMessage(h.content));
    }
  }
  messages.push(new HumanMessage(question));

  bundle.threads.set(threadId, Date.now());
  // 顺手清一次：数量小，每次多跑一遍循环的开销可以忽略，省得另做定时器
  const swept = await sweepThreads(bundle);
  if (swept.length > 0) {
    console.log(`[chat] 清理了 ${swept.length} 份闲置的对话状态`);
  }

  addFollowup(`fu-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, readingId, userId, version, 'user', question);

  const meta: StreamMeta = { tokensIn: 0, tokensOut: 0 };
  let deltas = '';
  let finalOutput: { messages?: BaseMessage[] } | undefined;

  const eventStream = agent.streamEvents({ messages }, config);
  for await (const ev of eventStream) {
    const e = ev as {
      event: string;
      name?: string;
      data?: { input?: unknown; chunk?: { content?: unknown }; output?: unknown };
      parent_ids?: string[];
    };

    if (e.event === 'on_tool_start') {
      yield { type: 'progress', tool: e.name ?? 'tool', detail: toolDetail(e.name ?? '', e.data?.input) };
    } else if (e.event === 'on_chat_model_stream') {
      const chunk = e.data?.chunk;
      const text = typeof chunk?.content === 'string' ? chunk.content : '';
      if (text) {
        deltas += text;
        yield { type: 'delta', text };
      }
    } else if (e.event === 'on_chat_model_end') {
      collectUsage(meta, e);
    } else if (e.event === 'on_chain_end' && Array.isArray(e.parent_ids) && e.parent_ids.length === 0) {
      finalOutput = e.data?.output as { messages?: BaseMessage[] } | undefined;
    }
  }

  // 以最终状态里的最后一条 AI 消息为准（比拼接 delta 更可靠，能剔除工具调用前的过渡文字）
  const lastAi = (finalOutput?.messages ?? [])
    .slice()
    .reverse()
    .find((m) => m.getType() === 'ai' && typeof (m as AIMessage).content === 'string' && (m as AIMessage).content.length > 0) as AIMessage | undefined;
  const content = lastAi?.content;
  const answer = typeof content === 'string' && content ? content : deltas;

  if (!answer.trim()) {
    throw new Error('模型没有返回有效回答');
  }

  addFollowup(`fa-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, readingId, userId, version, 'assistant', answer);

  const cost = calcCost(meta.tokensIn, meta.tokensOut);
  recordUsage(cost, userId);

  yield {
    type: 'done',
    answer,
    tokensIn: meta.tokensIn,
    tokensOut: meta.tokensOut,
    costCny: Number(cost.toFixed(6)),
    mocked: false,
  };
}

/** 表里某个解读版本下的追问条数（供测试与调试） */
export function followupCount(readingId: string, version = 1): number {
  return countFollowups(readingId, version);
}
