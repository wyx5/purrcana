import type {
  ApiInterpretation,
  ApiReading,
  ApiUser,
  DrawnCard,
  FollowupMessage,
  InsightPayload,
  InterpretPayload,
  UsageToday,
} from '../types';

// 身份不再存在 localStorage 里。
//
// 上一版把「我是谁」放在 meowcana_user_id 里、随每个请求发 X-User-Id 头，
// 那不是认证，是自报家门——改一改就能看别人的历史。
// 现在会话由服务端下发 httpOnly cookie，前端拿不到、改不了，也不需要知道。

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

// ---------- 认证 ----------

export interface AuthState {
  hasUsers: boolean;
  registrationOpen: boolean;
  user: ApiUser | null;
}

export function getAuthState() {
  return request<AuthState>('/auth/state');
}

export function register(input: { username: string; password: string; preferredName?: string }) {
  return request<{ user: ApiUser; adoptedReadings: number; isAdmin: boolean }>('/auth/register', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function login(input: { username: string; password: string }) {
  return request<{ user: ApiUser }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function logout() {
  return request<{ ok: boolean }>('/auth/logout', { method: 'POST' });
}

// ---------- 请求层 ----------

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      ...init,
      credentials: 'same-origin', // 会话 cookie 同源自动带上
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
    });
  } catch {
    throw new ApiError('连不上服务端，请确认 npm run server 已启动', 0);
  }

  const text = await res.text();
  const data = text ? JSON.parse(text) : null;

  if (!res.ok) {
    const msg = (data && typeof data === 'object' && 'error' in data)
      ? String((data as { error: unknown }).error)
      : `请求失败（${res.status}）`;
    throw new ApiError(msg, res.status);
  }
  return data as T;
}

// ---------- 接口 ----------

export function createReading(input: { spreadId: string; question: string; threadId?: string | null }) {
  return request<{ id: string; seed: number; cards: DrawnCard[]; createdAt: number }>('/readings', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function getReading(id: string) {
  return request<ApiReading & { interpretation: ApiInterpretation | null }>(`/readings/${id}`);
}

export function interpretReading(id: string, force = false) {
  return request<{
    cached: boolean;
    mocked: boolean;
    engine: string;
    interpretation: { payload: InterpretPayload; model: string; latencyMs: number; costCny: number };
    usage: UsageToday;
  }>(`/readings/${id}/interpret`, {
    method: 'POST',
    body: JSON.stringify({ force }),
  });
}

export function listReadings(limit = 50) {
  return request<{ items: ApiReading[] }>(`/readings?limit=${limit}`);
}

export function deleteReading(id: string) {
  return request<{ ok: boolean; id: string }>(`/readings/${id}`, { method: 'DELETE' });
}

export function clearReadings() {
  return request<{ ok: boolean; deleted: number }>('/readings', { method: 'DELETE' });
}

export function getMe() {
  return request<{ user: ApiUser; created: boolean }>('/users/me');
}

/** 画像洞察：聚合历次解读的关键词与标签，看最近在问什么 */
export function getInsights() {
  return request<InsightPayload>('/users/me/insights');
}

export function updateMe(patch: Record<string, unknown>) {
  return request<{ user: ApiUser }>('/users/me', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function getUsageToday() {
  return request<UsageToday>('/usage/today');
}

// ---------- 模型设置 ----------

export interface LlmSettings {
  configured: boolean;
  mock: boolean;
  keySource: 'settings' | 'env' | 'none';
  apiKeyMasked: string;
  baseUrl: string;
  model: string;
}

export function getLlmSettings() {
  return request<LlmSettings>('/settings/llm');
}

/** 字段不传 = 不改；传空串或 null = 清除该项，退回默认值 */
export function saveLlmSettings(patch: {
  apiKey?: string | null;
  baseUrl?: string | null;
  model?: string | null;
}) {
  return request<LlmSettings>('/settings/llm', {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}

export function testLlm() {
  return request<{
    ok: boolean;
    model?: string;
    latencyMs?: number;
    reply?: string;
    error?: string;
  }>('/settings/llm/test', { method: 'POST' });
}

// ---------- SSE 流式接口 ----------

export interface ProgressEvent {
  tool: string;
  detail: string;
}

export interface InterpretStreamDone {
  cached?: boolean;
  mocked?: boolean;
  engine?: string;
  toolCalls?: number;
  interpretation: {
    payload: InterpretPayload;
    model: string;
    latencyMs: number;
    costCny: number;
  };
  usage?: UsageToday;
}

export interface FollowupDone {
  answer: string;
  mocked: boolean;
  tokensIn: number;
  tokensOut: number;
  costCny: number;
}

/**
 * POST 方式的 SSE 读取。
 * Hono 的 writeSSE 输出 "event: x\ndata: {...}\n\n" 块；按空行切分逐块解析。
 */
async function ssePost(
  path: string,
  body: unknown,
  onEvent: (ev: { event: string; data: Record<string, unknown> }) => void,
): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError('连不上服务端，请确认 npm run server 已启动', 0);
  }

  if (!res.ok || !res.body) {
    let msg = `请求失败（${res.status}）`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data?.error) msg = data.error;
    } catch {
      /* 非 JSON 错误体，用默认消息 */
    }
    throw new ApiError(msg, res.status);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

    let idx: number;
    while ((idx = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, idx);
      buf = buf.slice(idx + 2);

      let event = 'message';
      const dataLines: string[] = [];
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
      }
      if (dataLines.length) {
        onEvent({ event, data: JSON.parse(dataLines.join('\n')) as Record<string, unknown> });
      }
    }
  }
}

/** 流式解读：onProgress 收工具调用进度，resolve 时返回最终结果 */
export function interpretStream(
  id: string,
  handlers: { onProgress?: (p: ProgressEvent) => void; onError?: (e: ApiError) => void } = {},
): Promise<InterpretStreamDone> {
  return new Promise((resolve, reject) => {
    let done: InterpretStreamDone | null = null;
    ssePost(`/readings/${id}/interpret/stream`, { force: false }, (ev) => {
      if (ev.event === 'progress') {
        handlers.onProgress?.(ev.data as unknown as ProgressEvent);
      } else if (ev.event === 'done') {
        done = ev.data as unknown as InterpretStreamDone;
      } else if (ev.event === 'error') {
        const msg = String((ev.data as { error?: string }).error ?? '解牌失败');
        handlers.onError?.(new ApiError(msg, 502));
        reject(new ApiError(msg, 502));
      }
    })
      .then(() => {
        if (done) resolve(done);
        else reject(new ApiError('解读流意外结束', 502));
      })
      .catch(reject);
  });
}

/** 追问历史 */
export function fetchFollowups(id: string) {
  return request<{ version: number; items: FollowupMessage[] }>(`/readings/${id}/followups`);
}

/** 流式追问：onDelta 收正文片段，resolve 时返回完整回答 */
export function sendFollowupStream(
  id: string,
  question: string,
  handlers: {
    onProgress?: (p: ProgressEvent) => void;
    onDelta?: (text: string) => void;
  } = {},
): Promise<FollowupDone> {
  return new Promise((resolve, reject) => {
    let done: FollowupDone | null = null;
    ssePost(`/readings/${id}/followups/stream`, { question }, (ev) => {
      if (ev.event === 'progress') {
        handlers.onProgress?.(ev.data as unknown as ProgressEvent);
      } else if (ev.event === 'delta') {
        handlers.onDelta?.(String((ev.data as { text?: string }).text ?? ''));
      } else if (ev.event === 'done') {
        done = ev.data as unknown as FollowupDone;
      } else if (ev.event === 'error') {
        reject(new ApiError(String((ev.data as { error?: string }).error ?? '追问失败'), 502));
      }
    })
      .then(() => {
        if (done) resolve(done);
        else reject(new ApiError('追问流意外结束', 502));
      })
      .catch(reject);
  });
}
