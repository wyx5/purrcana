import { Hono } from 'hono';
import { currentUserId, ensureUser, getUser, updateUser, type UserPatch } from '../lib/user';
import { focusDrift, getUserInsights, INSIGHT_BUCKETS } from '../lib/insights';

export const users = new Hono();

/** 当前用户画像（不存在则自动建） */
users.get('/me', (c) => {
  const { user, created } = ensureUser(currentUserId(c));
  return c.json({ user, created });
});

/**
 * 画像洞察：最近在问什么。
 *
 * 和 /me 分开是因为它要扫全表——画像页每次打开都算一遍没必要，
 * 前端可以只在切到「最近」那一栏时拉一次。
 */
users.get('/me/insights', (c) => {
  const { user } = ensureUser(currentUserId(c));
  const insights = getUserInsights(user.id);
  return c.json({
    insights,
    buckets: INSIGHT_BUCKETS,
    drift: focusDrift(user.focusAreas, insights.themes),
  });
});

/** 更新画像：只改传了的字段 */
users.patch('/me', async (c) => {
  const userId = currentUserId(c);
  ensureUser(userId);

  const body = await c.req.json().catch(() => ({}) as Record<string, unknown>);
  const patch: UserPatch = {};

  if ('preferredName' in body) {
    const v = body.preferredName;
    patch.preferredName = typeof v === 'string' && v.trim() ? v.trim().slice(0, 20) : null;
  }
  if ('birthDate' in body) {
    const v = body.birthDate;
    if (v === null || v === '') {
      patch.birthDate = null;
    } else if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
      const d = new Date(`${v}T00:00:00`);
      if (Number.isNaN(d.getTime())) return c.json({ error: '生日格式无效' }, 400);
      if (d.getTime() > Date.now()) return c.json({ error: '生日不能是未来' }, 400);
      patch.birthDate = v;
    } else {
      return c.json({ error: '生日格式应为 YYYY-MM-DD' }, 400);
    }
  }
  if ('gender' in body) {
    const v = body.gender;
    patch.gender = typeof v === 'string' && v.trim() ? v.trim().slice(0, 20) : null;
  }
  if ('tone' in body) {
    const v = body.tone;
    if (typeof v !== 'string' || !['gentle', 'direct', 'mystical'].includes(v)) {
      return c.json({ error: 'tone 只能是 gentle / direct / mystical' }, 400);
    }
    patch.tone = v;
  }
  if ('focusAreas' in body) {
    const v = body.focusAreas;
    if (!Array.isArray(v)) return c.json({ error: 'focusAreas 必须是数组' }, 400);
    patch.focusAreas = v.filter((x): x is string => typeof x === 'string');
  }
  if ('background' in body) {
    const v = body.background;
    patch.background = typeof v === 'string' && v.trim() ? v.trim().slice(0, 500) : null;
  }
  if ('timezone' in body) {
    const v = body.timezone;
    if (typeof v !== 'string' || !v.trim()) return c.json({ error: 'timezone 不能为空' }, 400);
    patch.timezone = v.trim().slice(0, 50);
  }

  const user = updateUser(userId, patch);
  if (!user) return c.json({ error: '用户不存在' }, 404);
  return c.json({ user });
});

/** 单个用户查询（将来做多用户时给管理用） */
users.get('/:id', (c) => {
  const user = getUser(c.req.param('id'));
  if (!user) return c.json({ error: '用户不存在' }, 404);
  return c.json({ user });
});
