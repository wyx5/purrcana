import { db, now } from '../db/client';

/**
 * 模型配置的唯一读取口。
 *
 * 优先级：设置页写进 app_settings 的值 > 环境变量 > 内置默认值。
 * 环境变量仍然有效，是为了让 CI、一次性脚本、以及「不想在界面里留 key」的用法都能跑。
 *
 * 缓存用 version 计数而不是直接清各模块的变量：key 换了之后要重建的不只是这里的对象，
 * 还有 OpenAI client（deepseek.ts）和两个 agent（agent/*.ts）。它们各自缓存，
 * 统一比对 version 就能在下次取用时自动失效，不依赖谁先谁后的调用顺序。
 */

export type KeySource = 'settings' | 'env' | 'none';

export interface LlmConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  /** key 从哪来的，界面要显示这个，否则用户分不清「我填的」和「.env 里的」 */
  keySource: KeySource;
  /** MOCK_LLM=1 时强制走模拟，即使配了 key —— 调试用 */
  mockForced: boolean;
}

const DEFAULT_BASE_URL = 'https://api.deepseek.com';
const DEFAULT_MODEL = 'deepseek-chat';

const KEY_API_KEY = 'llm_api_key';
const KEY_BASE_URL = 'llm_base_url';
const KEY_MODEL = 'llm_model';

let cached: LlmConfig | null = null;
let version = 0;

function readSetting(key: string): string | null {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
    | { value?: unknown }
    | undefined;
  const v = row?.value;
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

function writeSetting(key: string, value: string | null): void {
  if (value === null) {
    db.prepare('DELETE FROM app_settings WHERE key = ?').run(key);
    return;
  }
  db.prepare(
    `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  ).run(key, value, now());
}

function envTrim(name: string): string | null {
  const v = process.env[name];
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

export function getLlmConfig(): LlmConfig {
  if (cached) return cached;

  const dbKey = readSetting(KEY_API_KEY);
  const envKey = envTrim('LLM_API_KEY');

  cached = {
    apiKey: dbKey ?? envKey ?? '',
    baseUrl: readSetting(KEY_BASE_URL) ?? envTrim('LLM_BASE_URL') ?? DEFAULT_BASE_URL,
    model: readSetting(KEY_MODEL) ?? envTrim('LLM_MODEL') ?? DEFAULT_MODEL,
    keySource: dbKey ? 'settings' : envKey ? 'env' : 'none',
    mockForced: process.env.MOCK_LLM === '1',
  };
  return cached;
}

/** 每次写配置 +1，其他模块据此判断自己缓存的 client / agent 是否过期 */
export function getLlmVersion(): number {
  return version;
}

export function isMockMode(): boolean {
  const cfg = getLlmConfig();
  return !cfg.apiKey || cfg.mockForced;
}

/**
 * 只露头尾。界面里永远不回显完整 key：
 * 一旦回显，它就会进浏览器缓存、进截图、进别人从背后看到的屏幕。
 */
export function maskKey(key: string): string {
  if (!key) return '';
  if (key.length <= 12) return `${key.slice(0, 2)}${'*'.repeat(Math.max(key.length - 2, 0))}`;
  return `${key.slice(0, 5)}…${key.slice(-4)}`;
}

export interface LlmConfigPatch {
  /** undefined = 不动；空串 = 删除，退回环境变量 */
  apiKey?: string | null;
  baseUrl?: string | null;
  model?: string | null;
}

export function updateLlmConfig(patch: LlmConfigPatch): LlmConfig {
  if (patch.apiKey !== undefined) {
    writeSetting(KEY_API_KEY, patch.apiKey && patch.apiKey.trim() ? patch.apiKey.trim() : null);
  }
  if (patch.baseUrl !== undefined) {
    writeSetting(KEY_BASE_URL, patch.baseUrl && patch.baseUrl.trim() ? patch.baseUrl.trim() : null);
  }
  if (patch.model !== undefined) {
    writeSetting(KEY_MODEL, patch.model && patch.model.trim() ? patch.model.trim() : null);
  }

  cached = null;
  version += 1;
  return getLlmConfig();
}

/** 给接口用的对外形态：不含明文 key */
export function publicLlmConfig() {
  const cfg = getLlmConfig();
  return {
    configured: Boolean(cfg.apiKey),
    mock: isMockMode(),
    keySource: cfg.keySource,
    apiKeyMasked: maskKey(cfg.apiKey),
    baseUrl: cfg.baseUrl,
    model: cfg.model,
  };
}
