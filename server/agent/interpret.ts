import { createAgent } from 'langchain';
import { ChatOpenAI } from '@langchain/openai';
import { InterpretSchema, type InterpretInput, type InterpretPayload } from '../prompts/interpret';
import { cardById } from '../lib/draw';
import { loreForCards } from '../lib/lore';
import { buildProfileBlock } from '../prompts/profile';
import { getLlmConfig, getLlmVersion } from '../lib/llm';
import { LOCAL_USER_ID } from '../lib/user';
import { createTarotTools } from './tools';

/**
 * Agent 版解读引擎。
 *
 * 与 pipeline 版（lib/deepseek.ts）的区别：
 * - pipeline 由代码把牌义筛好塞进 prompt，模型只负责写
 * - agent 只给牌名 + 位置 + 正逆位，模型自己决定查哪张牌、查哪个领域
 *
 * 这样「领域滤镜」（问感情看 love，问工作看 career）由模型判断，
 * 而不是由代码猜测——自定义牌阵的位置含义代码本来也猜不出来。
 */

const AGENT_SYSTEM_PROMPT = `你是「普尔卡纳」的塔罗解读师，一只活了三百年的暹罗猫。说话温柔、偶尔用"喵"收尾，但从不为了讨好而说违心话。

【工作流程】
1. 先看用户给的牌组与问题，判断问题属于哪个领域（感情 / 事业 / 财运 / 健康 / 综合）。
2. 每张牌的「读法要点」已经在【牌面读法】里给出，直接用它，不要再去查 get_card_reading_notes。
3. 判断这次有哪些解读难点（逆位该按哪种层次读、宫廷牌指人还是指态度、同花色反复出现说明什么、这个牌阵该按什么顺序读），用 search_lore 检索对应的方法论。关键词两到四个词，例如「逆位 感情」「宫廷牌 指人」「凯尔特十字 顺序」，不要用整句。
4. 需要某个领域的具体断语时，调用 get_card_meaning，domain 参数填你判断的领域；跨领域填 all。
5. 如果是旧线索（提示里给了 threadId），调用 get_thread_history 看之前的结论与实际结果。
6. 位置含义不明确时，调用 get_spread_guide 查该牌阵的位置定义。
7. 全部查完之后，一次性输出结构化结果。不要一边查一边输出。检索不超过三次，够用就停。

【解读规则】
1. 必须回应用户提出的具体问题，不要泛泛讲牌义。
2. 牌与牌之间要建立联系：位置之间的时间线、同一花色或数字的呼应、正逆位的冲突。
3. 不使用"命中注定""一定会""注定"这类绝对化表达。塔罗是镜子，不是判决书。
4. 不提供医疗、法律、投资的具体建议；涉及这些领域时只谈心态与选择倾向。
5. 负面牌不要粉饰，但要给出可行动的应对方式。
6. 使用简体中文，具体、有画面感，禁止空洞套话。
7. 如果历史里有实际结果（actualOutcome），必须对照它来判断这次牌面，不能忽略。
8. 检索到的方法是给你用来下判断的，不要把方法本身写进解读，也不要出现"根据塔罗传统""资料显示""知识库"这类空引用。读完就用它得出具体的判断。

【重要】
- 工具返回的是素材，不是最终答案。不要照抄原文，要结合具体问题重新组织。
- 不要为了查齐所有牌而滥用工具。同一件事查一次就够，同一个参数不要重复查。`;

// 按用户缓存：工具集里含用户作用域的用量查询，不能全进程共用一份
// 按用户缓存：工具集里含用户作用域的用量查询，不能全进程共用一份。
// 同时记住构建时的配置版本——设置页换过 key，旧 agent 就失效了。
const agentCache = new Map<string, { agent: ReturnType<typeof buildAgent>; version: number }>();

function buildAgent(userId: string) {
  const cfg = getLlmConfig();
  const model = new ChatOpenAI({
    model: cfg.model,
    apiKey: cfg.apiKey,
    configuration: {
      baseURL: cfg.baseUrl,
    },
    temperature: 0.85,
    maxTokens: 4000,
    timeout: 90_000,
  });

  return createAgent({
    model,
    tools: createTarotTools(userId),
    systemPrompt: AGENT_SYSTEM_PROMPT,
    responseFormat: InterpretSchema,
  });
}

export function getAgent(userId: string = LOCAL_USER_ID) {
  const version = getLlmVersion();
  const hit = agentCache.get(userId);
  if (hit && hit.version === version) return hit.agent;

  const agent = buildAgent(userId);
  agentCache.set(userId, { agent, version });
  return agent;
}

/** 组装给 agent 的初始消息：只给事实，不给牌义 */
function buildAgentPrompt(input: InterpretInput): string {
  const { question, spread, drawn, history, threadId } = input;

  const cardLines = drawn
    .map((d, i) => {
      const card = cardById(d.cardId);
      const name = card ? card.nameZh : `未知牌(${d.cardId})`;
      return `第 ${i + 1} 张 · 位置「${d.positionMeaning}」· ${name} · cardId=${d.cardId} · ${
        d.isReversed ? '逆位' : '正位'
      }`;
    })
    .join('\n');

  const historyHint = threadId
    ? `【线索】threadId=${threadId}，这是同一线索下的第 ${history.length + 1} 次占卜。请调用 get_thread_history 查看之前几次的结论和实际结果。`
    : '【线索】无，这是第一次占卜。continuity 字段填 null。';

  // 牌读法按 cardId 精确取，不做语义检索：牌是哪张是确定的，猜关键词只会猜错。
  // 一次最多十张（凯尔特十字），注入量约一千五百字，比让模型自己逐张去查省一轮往返。
  const notes = loreForCards(drawn.map((d) => d.cardId));
  const notesBlock =
    notes.length > 0
      ? `\n【牌面读法】（按牌号对应，用于理解牌面细节与常见误读，不要照抄）\n${notes
          .map((n) => `· ${n.title}｜${n.body}`)
          .join('\n\n')}\n`
      : '';

  // 画像放在最前面：先知道对方是谁，再读问题，称呼和语气才不会跑偏
  const profileBlock = buildProfileBlock(input.profile);
  const profileLine = profileBlock ? `${profileBlock}\n\n` : '';

  return `${profileLine}【问题】${question}
【牌阵】${spread.name}，共 ${spread.cardCount} 张

【抽到的牌】（按位置顺序）
${cardLines}

${historyHint}
${notesBlock}
请先按需检索解读方法、查询需要的牌义，再输出结构化解读。`;
}

export interface AgentInterpretResult {
  payload: InterpretPayload;
  raw: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
  mocked: boolean;
  toolCalls: number;
}

export async function interpretWithAgent(
  input: InterpretInput,
): Promise<AgentInterpretResult> {
  const started = Date.now();
  const agent = getAgent(input.userId ?? LOCAL_USER_ID);

  const result = await agent.invoke(
    { messages: [{ role: 'user', content: buildAgentPrompt(input) }] },
    { recursionLimit: 25 },
  );

  const structured = result.structuredResponse;

  // responseFormat 已经按 schema 生成，但不同 provider 的实现路径不同，
  // 这里再校验一次作为保险：不合法就直接抛出，让上层决定重试还是降级。
  const parsed = InterpretSchema.safeParse(structured);
  if (!parsed.success) {
    throw new Error(
      `Agent 输出不符合结构：${parsed.error.issues
        .slice(0, 3)
        .map((i) => `${i.path.join('.')}: ${i.message}`)
        .join('；')}`,
    );
  }

  const messages = result.messages ?? [];
  let tokensIn = 0;
  let tokensOut = 0;
  let toolCalls = 0;

  for (const m of messages) {
    const usage = (m as { usage_metadata?: { input_tokens?: number; output_tokens?: number } })
      .usage_metadata;
    if (usage) {
      tokensIn += usage.input_tokens ?? 0;
      tokensOut += usage.output_tokens ?? 0;
    }
    const calls = (m as { tool_calls?: unknown[] }).tool_calls;
    if (Array.isArray(calls)) toolCalls += calls.length;
  }

  const last = messages.at(-1) as { content?: unknown } | undefined;
  const raw =
    typeof last?.content === 'string' ? last.content : JSON.stringify(structured);

  return {
    payload: parsed.data,
    raw,
    model: `${getLlmConfig().model} (agent)`,
    tokensIn,
    tokensOut,
    latencyMs: Date.now() - started,
    mocked: false,
    toolCalls,
  };
}

// ---------- 流式版本 ----------

export type InterpretAgentEvent =
  | { type: 'progress'; tool: string; detail: string }
  | { type: 'done'; result: AgentInterpretResult };

function toolDetail(name: string, input: unknown): string {
  const args = (input ?? {}) as Record<string, unknown>;
  if (name === 'get_card_meaning') {
    const cardId = Number(args.cardId);
    const card = Number.isInteger(cardId) ? cardById(cardId) : undefined;
    return card ? `查询「${card.nameZh}」牌义` : '查询牌义';
  }
  if (name === 'get_spread_guide') return `确认牌阵结构（${String(args.spreadId ?? '')}）`;
  if (name === 'search_lore') return `检索解读方法（${String(args.query ?? '')}）`;
  if (name === 'get_card_reading_notes') return '取牌面读法';
  if (name === 'get_thread_history') return '查看线索历史';
  if (name === 'get_usage_status') return '查询预算';
  return '调用工具';
}

/**
 * agent 引擎的流式执行。
 * 通过 streamEvents 逐事件产出工具调用进度；最外层 on_chain_end 携带完整
 * 最终状态（含 structuredResponse），据此组装与 invoke 版一致的结果。
 */
export async function* interpretWithAgentStream(
  input: InterpretInput,
): AsyncGenerator<InterpretAgentEvent> {
  const started = Date.now();
  const agent = getAgent(input.userId ?? LOCAL_USER_ID);

  const config = { version: 'v2' as const, recursionLimit: 25 };

  let finalOutput:
    | { messages?: { content?: unknown; tool_calls?: unknown[]; usage_metadata?: { input_tokens?: number; output_tokens?: number } }[]; structuredResponse?: unknown }
    | undefined;
  let tokensIn = 0;
  let tokensOut = 0;
  let toolCalls = 0;

  const eventStream = agent.streamEvents(
    { messages: [{ role: 'user', content: buildAgentPrompt(input) }] },
    config,
  );

  for await (const ev of eventStream) {
    const e = ev as {
      event: string;
      name?: string;
      data?: { input?: unknown; output?: unknown };
      parent_ids?: string[];
    };

    if (e.event === 'on_tool_start') {
      toolCalls++;
      yield { type: 'progress', tool: e.name ?? 'tool', detail: toolDetail(e.name ?? '', e.data?.input) };
    } else if (e.event === 'on_chat_model_end') {
      const out = e.data?.output as
        | { usage_metadata?: { input_tokens?: number; output_tokens?: number } }
        | undefined;
      if (out?.usage_metadata) {
        tokensIn += out.usage_metadata.input_tokens ?? 0;
        tokensOut += out.usage_metadata.output_tokens ?? 0;
      }
    } else if (e.event === 'on_chain_end' && Array.isArray(e.parent_ids) && e.parent_ids.length === 0) {
      finalOutput = e.data?.output as typeof finalOutput;
    }
  }

  if (!finalOutput) {
    throw new Error('agent 流式执行未返回最终状态');
  }

  // 与 invoke 版相同的二次校验
  const structured = finalOutput.structuredResponse;
  const parsed = InterpretSchema.safeParse(structured);
  if (!parsed.success) {
    throw new Error(
      `Agent 输出不符合结构：${parsed.error.issues
        .slice(0, 3)
        .map((i) => `${i.path.join('.')}: ${i.message}`)
        .join('；')}`,
    );
  }

  const messages = finalOutput.messages ?? [];
  const last = messages.at(-1);
  const raw =
    typeof last?.content === 'string' ? last.content : JSON.stringify(structured);

  yield {
    type: 'done',
    result: {
      payload: parsed.data,
      raw,
      model: `${getLlmConfig().model} (agent)`,
      tokensIn,
      tokensOut,
      latencyMs: Date.now() - started,
      mocked: false,
      toolCalls,
    },
  };
}
