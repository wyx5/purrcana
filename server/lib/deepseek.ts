import OpenAI from 'openai';
import {
  InterpretSchema,
  SYSTEM_PROMPT,
  buildUserPrompt,
  type InterpretInput,
  type InterpretPayload,
} from '../prompts/interpret';
import { getLlmConfig, getLlmVersion, isMockMode } from './llm';

export { isMockMode };

export interface InterpretResult {
  payload: InterpretPayload;
  raw: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
  mocked: boolean;
}

let client: OpenAI | null = null;
let clientVersion = -1;

/**
 * client 不能一直复用：设置页改过 key / baseURL 之后，
 * 旧 client 仍然握着旧凭据。用 version 比对，变了就重建。
 */
function getClient(): OpenAI {
  const cfg = getLlmConfig();
  if (!client || clientVersion !== getLlmVersion()) {
    client = new OpenAI({
      // 没有 key 时不能传空串，SDK 构造会直接抛错；给个占位让它把 401 带回来，
      // 错误信息比「构造失败」清楚得多
      apiKey: cfg.apiKey || 'not-configured',
      baseURL: cfg.baseUrl,
      timeout: 60_000,
      maxRetries: 0, // 重试由我们自己控制，避免 SDK 与业务重试叠加
    });
    clientVersion = getLlmVersion();
  }
  return client;
}

/** 设置页的「测试连接」：发一次极小的请求，只验证凭据通不通 */
export async function probeModel(): Promise<{ model: string; latencyMs: number; reply: string }> {
  const cfg = getLlmConfig();
  if (!cfg.apiKey) throw new Error('还没有填 API Key');

  const started = Date.now();
  const res = await getClient().chat.completions.create({
    model: cfg.model,
    messages: [{ role: 'user', content: '回复一个字：好' }],
    max_tokens: 8,
    temperature: 0,
  });

  return {
    model: res.model || cfg.model,
    latencyMs: Date.now() - started,
    reply: (res.choices[0]?.message?.content ?? '').trim(),
  };
}

function mockPayload(input: InterpretInput): InterpretPayload {
  const names = input.drawn.map((_, i) => i);
  return {
    overall: {
      headline: '【模拟输出】牌面整体平稳，宜观察',
      summary:
        '这是 MOCK 模式生成的占位解读，用于在没有配置 API Key 的情况下验证「抽牌 → 解读 → 落库 → 前端渲染」整条链路是否通畅。配好 key 之后这里会换成模型真实生成的内容。',
      energy: 'stable',
    },
    per_card: names.map((i) => ({
      index: i,
      position: input.drawn[i].positionMeaning,
      card: `第${i + 1}张`,
      reversed: input.drawn[i].isReversed,
      reading: `【模拟】这是第 ${i + 1} 张牌在该位置的占位解读文本，用于验证结构化渲染。`,
      link: '【模拟】与前一张牌形成呼应。',
    })),
    continuity: input.history.length
      ? { has_history: true, trend: 'continuation', note: '【模拟】与上次相比延续了原有走向。' }
      : null,
    advice: ['【模拟】建议一', '【模拟】建议二', '【模拟】建议三'],
    caution: '【模拟】注意这只是占位内容，不代表真实解读结论。',
    keywords: ['模拟', '占位', '测试'],
    memory: {
      line: `【模拟】用户询问「${input.question.slice(0, 30)}」，牌面平稳。`,
      tags: ['测试'],
    },
  };
}

export async function interpretReading(input: InterpretInput): Promise<InterpretResult> {
  const model = getLlmConfig().model;
  const started = Date.now();

  if (isMockMode()) {
    const payload = mockPayload(input);
    return {
      payload,
      raw: JSON.stringify(payload),
      model: 'mock',
      tokensIn: 0,
      tokensOut: 0,
      latencyMs: Date.now() - started,
      mocked: true,
    };
  }

  const base: { role: 'system' | 'user'; content: string }[] = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: buildUserPrompt(input) },
  ];
  const retryHint = {
    role: 'user' as const,
    content: '上一次输出不是合法 JSON，或缺少必填字段。请重新只输出一个完整的 json 对象，不要任何解释文字。',
  };

  let lastError: unknown;

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await getClient().chat.completions.create({
        model,
        messages: attempt === 1 ? base : [...base, retryHint],
        response_format: { type: 'json_object' },
        temperature: 0.85,
        max_tokens: 4000,
      });

      const raw = res.choices[0]?.message?.content ?? '';
      const parsed = InterpretSchema.parse(JSON.parse(raw));

      return {
        payload: parsed,
        raw,
        model,
        tokensIn: res.usage?.prompt_tokens ?? 0,
        tokensOut: res.usage?.completion_tokens ?? 0,
        latencyMs: Date.now() - started,
        mocked: false,
      };
    } catch (err) {
      lastError = err;
    }
  }

  throw new Error(
    `模型输出无法解析为合法 JSON（已重试 1 次）：${lastError instanceof Error ? lastError.message : String(lastError)}`,
  );
}
