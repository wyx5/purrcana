import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import { db, now, plain } from '../db/client';
import {
  CLEAR_COOKIE,
  SESSION_COOKIE,
  cookieOptions,
  createSession,
  destroySession,
  hashPassword,
  verifyPassword,
} from '../lib/auth';
import { LOCAL_USER_ID, currentUserId, ensureUser, getUser } from '../lib/user';

export const auth = new Hono();

/**
 * 账号策略：用户名 + 密码，开放注册。
 * 用户名限 3–20 位字母/数字/下划线/汉字，密码至少 8 位。
 */
const credentials = z.object({
  username: z
    .string()
    .trim()
    .min(3, '用户名至少 3 位')
    .max(20, '用户名最多 20 位')
    .regex(/^[a-zA-Z0-9_\u4e00-\u9fa5]+$/, '用户名只能用字母、数字、下划线和汉字'),
  password: z.string().min(8, '密码至少 8 位').max(72, '密码最长 72 位'),
  preferredName: z.string().trim().max(20).optional(),
});

/**
 * 登录失败计数。进程内存实现，重启即清零——
 * 这是给局域网自用的，不需要 Redis 那一套。
 */
const attempts = new Map<string, { count: number; resetAt: number }>();
const MAX_ATTEMPTS = 8;
const WINDOW_MS = 10 * 60 * 1000;

function tooManyAttempts(key: string): boolean {
  const rec = attempts.get(key);
  if (!rec) return false;
  if (rec.resetAt <= Date.now()) {
    attempts.delete(key);
    return false;
  }
  return rec.count >= MAX_ATTEMPTS;
}

function noteFailure(key: string): void {
  const rec = attempts.get(key);
  const ts = Date.now();
  if (!rec || rec.resetAt <= ts) {
    attempts.set(key, { count: 1, resetAt: ts + WINDOW_MS });
  } else {
    rec.count += 1;
  }
}

function clearFailures(key: string): void {
  attempts.delete(key);
}

function accountCount(): number {
  const row = plain<{ c: number } | undefined>(
    db.prepare('SELECT COUNT(*) AS c FROM users WHERE username IS NOT NULL').get(),
  );
  return Number(row?.c ?? 0);
}

/**
 * 第一个注册的账号继承单机时代的数据。
 *
 * 之前所有记录都挂在 user_id = 'local' 下。如果不迁移，注册完会发现历史全空，
 * 看起来像数据丢了。这里把 threads / readings / daily_usage 一并改挂到新账号，
 * 画像字段也复制过去，然后把那条 local 占位行删掉。
 */
interface LegacyUser {
  preferred_name: string | null;
  birth_date: string | null;
  zodiac: string | null;
  gender: string | null;
  pronouns: string | null;
  tone: string;
  focus_areas: string | null;
  background: string | null;
}

function adoptLegacyData(newUserId: string): number {
  const legacy = plain<LegacyUser | undefined>(
    db.prepare('SELECT * FROM users WHERE id = ?').get(LOCAL_USER_ID),
  );
  if (!legacy) return 0;

  const info = db
    .prepare('UPDATE readings SET user_id = ? WHERE user_id = ?')
    .run(newUserId, LOCAL_USER_ID);
  db.prepare('UPDATE threads SET user_id = ? WHERE user_id = ?').run(newUserId, LOCAL_USER_ID);
  db.prepare('UPDATE daily_usage SET user_id = ? WHERE user_id = ?').run(newUserId, LOCAL_USER_ID);

  // 用 COALESCE 而不是直接赋值：注册时已经把用户名填成了默认称呼，
  // 单机时代那条 local 行这些字段基本是空的，直接覆盖会把刚填的称呼抹成 null。
  db.prepare(
    `UPDATE users
        SET preferred_name = COALESCE(?, preferred_name),
            birth_date     = COALESCE(?, birth_date),
            zodiac         = COALESCE(?, zodiac),
            gender         = COALESCE(?, gender),
            pronouns       = COALESCE(?, pronouns),
            tone           = COALESCE(?, tone),
            focus_areas    = COALESCE(?, focus_areas),
            background     = COALESCE(?, background)
      WHERE id = ?`,
  ).run(
    legacy.preferred_name ?? null,
    legacy.birth_date ?? null,
    legacy.zodiac ?? null,
    legacy.gender ?? null,
    legacy.pronouns ?? null,
    legacy.tone ?? null,
    legacy.focus_areas ?? null,
    legacy.background ?? null,
    newUserId,
  );

  // 迁移完就没人引用它了，删掉免得以后有人把它当成一个真实用户
  try {
    db.prepare('DELETE FROM users WHERE id = ?').run(LOCAL_USER_ID);
  } catch {
    /* 还有外键引用就留着，不影响使用 */
  }

  return Number(info.changes ?? 0);
}

/** 公开：登录页需要知道要不要展示「第一次使用，先注册」的提示 */
auth.get('/state', (c) => {
  const token = getCookie(c, SESSION_COOKIE);
  const userId = token ? currentUserIdSafe(c) : null;
  return c.json({
    hasUsers: accountCount() > 0,
    registrationOpen: true,
    user: userId ? getUser(userId) : null,
  });
});

/** 手动解析一次，避免 /state 在 cookie 失效时抛 401 —— 它本身就是用来问「我登没登录」的 */
function currentUserIdSafe(c: Parameters<typeof currentUserId>[0]): string | null {
  try {
    return currentUserId(c);
  } catch {
    return null;
  }
}

auth.post('/register', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = credentials.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? '参数不合法' }, 400);
  }

  const { username, password, preferredName } = parsed.data;
  const exists = plain<{ id: string } | undefined>(
    db.prepare('SELECT id FROM users WHERE username = ?').get(username),
  );
  if (exists) return c.json({ error: '这个用户名已经有人用了' }, 409);

  const isFirst = accountCount() === 0;
  const id = `u_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  const ts = now();

  try {
    db.prepare(
      `INSERT INTO users (id, username, password_hash, preferred_name, tone, timezone, is_admin, is_default, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'gentle', 'Asia/Shanghai', ?, 0, ?, ?)`,
    ).run(
      id,
      username,
      hashPassword(password),
      preferredName?.trim() || username,
      isFirst ? 1 : 0,
      ts,
      ts,
    );
  } catch {
    return c.json({ error: '注册失败，用户名可能已被占用' }, 409);
  }

  const adopted = isFirst ? adoptLegacyData(id) : 0;

  const { token, expiresAt } = createSession(id);
  setCookie(c, SESSION_COOKIE, token, cookieOptions(expiresAt));

  ensureUser(id);
  return c.json({ user: getUser(id), adoptedReadings: adopted, isAdmin: isFirst }, 201);
});

/** 一个固定的假哈希，只在账号不存在时用来消耗同等时间，抹平「用户名存不存在」的时间差 */
const DUMMY_HASH = hashPassword(`dummy-${'x'.repeat(16)}`);

auth.post('/login', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = credentials.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: '用户名或密码不正确' }, 400);
  }

  const { username, password } = parsed.data;
  const key = username.toLowerCase();
  if (tooManyAttempts(key)) {
    return c.json({ error: '失败次数太多，请十分钟后再试' }, 429);
  }

  const row = plain<{ id: string; password_hash: string | null } | undefined>(
    db.prepare('SELECT id, password_hash FROM users WHERE username = ?').get(username),
  );

  // 用户不存在时也跑一次哈希校验，避免用响应时间判断用户名是否存在
  const ok = verifyPassword(password, row?.password_hash ?? DUMMY_HASH);
  if (!row || !ok) {
    noteFailure(key);
    return c.json({ error: '用户名或密码不正确' }, 401);
  }

  clearFailures(key);
  const { token, expiresAt } = createSession(row.id);
  setCookie(c, SESSION_COOKIE, token, cookieOptions(expiresAt));
  ensureUser(row.id);

  return c.json({ user: getUser(row.id) });
});

auth.post('/logout', (c) => {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) destroySession(token);
  deleteCookie(c, SESSION_COOKIE, CLEAR_COOKIE);
  return c.json({ ok: true });
});

auth.get('/me', (c) => {
  const userId = currentUserId(c);
  return c.json({ user: getUser(userId) });
});
