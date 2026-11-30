import { Hono } from 'hono';
import { publicLlmConfig, updateLlmConfig, type LlmConfigPatch } from '../lib/llm';
import { probeModel } from '../lib/deepseek';
import { currentUserId, requireAdmin } from '../lib/user';

export const settings = new Hono();

/**
 * 模型配置是全站共用的，不属于某个用户：
 * 读——登录后都能看（只回掩码）；
 * 写——只有管理员。否则任何人都能换掉大家的 Key，或者把它清空。
 */
settings.get('/llm', (c) => {
  currentUserId(c);
  return c.json(publicLlmConfig());
});

/**
 * 保存配置。
 *
 * 字段缺省 = 不改。「清空」必须显式传空串或 null——
 * 否则前端表单里留空（想保留原 key）会误删，这种事一次就够让人不敢再点保存。
 */
settings.put('/llm', async (c) => {
  requireAdmin(c);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const patch: LlmConfigPatch = {};

  if ('apiKey' in body) {
    const v = body.apiKey;
    if (v === null || v === '') {
      patch.apiKey = null;
    } else if (typeof v === 'string') {
      const key = v.trim();
      if (key.length < 8) return c.json({ error: 'API Key 太短，看起来不完整' }, 400);
      if (key.length > 300) return c.json({ error: 'API Key 过长' }, 400);
      if (/\s/.test(key)) return c.json({ error: 'API Key 里不应有空格或换行' }, 400);
      patch.apiKey = key;
    } else {
      return c.json({ error: 'apiKey 必须是字符串' }, 400);
    }
  }

  if ('baseUrl' in body) {
    const v = body.baseUrl;
    if (v === null || v === '') {
      patch.baseUrl = null;
    } else if (typeof v === 'string') {
      const url = v.trim().replace(/\/+$/, '');
      if (!/^https?:\/\/[^\s]+$/i.test(url)) {
        return c.json({ error: '接口地址需要以 http:// 或 https:// 开头' }, 400);
      }
      if (url.length > 300) return c.json({ error: '接口地址过长' }, 400);
      patch.baseUrl = url;
    } else {
      return c.json({ error: 'baseUrl 必须是字符串' }, 400);
    }
  }

  if ('model' in body) {
    const v = body.model;
    if (v === null || v === '') {
      patch.model = null;
    } else if (typeof v === 'string') {
      const name = v.trim();
      if (!name) return c.json({ error: '模型名不能为空' }, 400);
      if (name.length > 100) return c.json({ error: '模型名过长' }, 400);
      patch.model = name;
    } else {
      return c.json({ error: 'model 必须是字符串' }, 400);
    }
  }

  updateLlmConfig(patch);
  return c.json(publicLlmConfig());
});

/** 测试连接：用当前已保存的配置发一次极小的请求 */
settings.post('/llm/test', async (c) => {
  requireAdmin(c);
  try {
    const result = await probeModel();
    return c.json({ ok: true, ...result });
  } catch (err) {
    return c.json({ ok: false, error: friendlyLlmError(err) });
  }
});

/**
 * SDK 的原始报错对使用者没有意义（"400 This model's maximum context..." 之类），
 * 按状态码翻译成「接下来该改什么」。
 */
function friendlyLlmError(err: unknown): string {
  const e = err as { status?: number; message?: string; code?: string; cause?: { code?: string } };
  const status = e?.status;
  const code = e?.code ?? e?.cause?.code;
  const raw = e?.message ?? String(err);

  if (status === 401 || status === 403) return 'API Key 无效或没有权限，请检查是否复制完整';
  if (status === 402) return '账户余额不足，请到服务商后台充值';
  if (status === 404) return '接口地址或模型名不正确（404）';
  if (status === 429) return '请求太频繁或额度已用尽（429）';
  if (status && status >= 500) return `服务商暂时不可用（${status}）`;
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return '域名解析失败，检查接口地址是否写错';
  if (code === 'ECONNREFUSED' || code === 'ETIMEDOUT' || code === 'UND_ERR_CONNECT_TIMEOUT') {
    return '连不上接口地址，检查网络或代理设置';
  }
  return raw.length > 240 ? `${raw.slice(0, 240)}…` : raw;
}
