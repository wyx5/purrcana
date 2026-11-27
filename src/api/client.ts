import type {
  ApiInterpretation,
  ApiReading,
  ApiUser,
  DrawnCard,
  FollowupMessage,
  InterpretPayload,
  UsageToday,
} from '../types';

// 这两个键名沿用旧站名 meowcana：本地存的是设备身份和过往解读的归属，
// 改了键名等于换一台新设备，历史记录会全部读不出来。站名换了，键名不动。
const USER_KEY = 'meowcana_user_id';
const PROFILE_KEY = 'meowcana_profiles';
const DEFAULT_USER = 'local';

export interface LocalProfile {
  id: string;
  name: string;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

// ---------- 本机身份 ----------
// 单机阶段用「谁在用」来区分数据，服务端靠 X-User-Id 识别。
// 注意：这不是认证，任何人改这个 id 都能冒充别人，服务只监听 localhost 时才安全。
// 接真正的登录后，这里换成从 cookie/session 读取，其余代码不用动。

export function getUserId(): string {
  try {
    return localStorage.getItem(USER_KEY) || DEFAULT_USER;
  } catch {
    return DEFAULT_USER;
  }
}

export function setUserId(id: string): void {
  localStorage.setItem(USER_KEY, id);
}

export function listProfiles(): LocalProfile[] {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    const arr = raw ? (JSON.parse(raw) as LocalProfile[]) : [];
    if (!arr.some((p) => p.id === DEFAULT_USER)) {
      arr.unshift({ id: DEFAULT_USER, name: '我' });
    }
    return arr;
  } catch {
    return [{ id: DEFAULT_USER, name: '我' }];
  }
}

export function saveProfiles(profiles: LocalProfile[]): void {
  localStorage.setItem(PROFILE_KEY, JSON.stringify(profiles));
}

// ---------- 请求层 ----------

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        'X-User-Id': getUserId(),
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
      headers: {
        'Content-Type': 'application/json',
        'X-User-Id': getUserId(),
      },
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
