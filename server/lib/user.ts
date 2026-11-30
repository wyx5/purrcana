import type { Context } from 'hono';
import { getCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import { db, now, plain } from '../db/client';
import { SESSION_COOKIE, resolveSession } from './auth';

/** 单机时代遗留的默认用户。现在只作为「首次注册时继承历史数据」的来源，不再作为身份。 */
export const LOCAL_USER_ID = process.env.LOCAL_USER_ID ?? 'local';

export interface UserRow {
  id: string;
  username: string | null;
  password_hash: string | null;
  preferred_name: string | null;
  birth_date: string | null;
  zodiac: string | null;
  gender: string | null;
  pronouns: string | null;
  tone: string;
  focus_areas: string | null;
  background: string | null;
  timezone: string;
  is_default: number;
  is_admin: number;
  created_at: number;
  updated_at: number;
}

export interface UserDto {
  id: string;
  username: string | null;
  preferredName: string | null;
  birthDate: string | null;
  zodiac: string | null;
  gender: string | null;
  tone: string;
  focusAreas: string[];
  background: string | null;
  timezone: string;
  isAdmin: boolean;
  createdAt: number;
  updatedAt: number;
}

const TONES = new Set(['gentle', 'direct', 'mystical']);
const FOCUS = new Set(['relationship', 'career', 'finance', 'health', 'growth']);

/** 由生日推星座。不做时区校正，生日只精确到天。 */
export function zodiacOf(birthDate: string | null | undefined): string | null {
  if (!birthDate) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDate);
  if (!m) return null;
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  // 每月星座切换日
  const edges = [20, 19, 21, 20, 21, 22, 23, 23, 23, 24, 23, 22];
  const signs = [
    '摩羯座', '水瓶座', '双鱼座', '白羊座', '金牛座', '双子座',
    '巨蟹座', '狮子座', '处女座', '天秤座', '天蝎座', '射手座', '摩羯座',
  ];
  return signs[day < edges[month - 1] ? month - 1 : month];
}

function toDto(row: UserRow): UserDto {
  return {
    id: row.id,
    username: row.username,
    preferredName: row.preferred_name,
    birthDate: row.birth_date,
    zodiac: row.zodiac,
    gender: row.gender,
    tone: row.tone,
    focusAreas: row.focus_areas ? (JSON.parse(row.focus_areas) as string[]) : [],
    background: row.background,
    timezone: row.timezone,
    isAdmin: row.is_admin === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function getUser(id: string): UserDto | null {
  const row = plain<UserRow | undefined>(db.prepare('SELECT * FROM users WHERE id = ?').get(id));
  return row ? toDto(row) : null;
}

/** 不存在则建一个空画像。返回是否新建。 */
export function ensureUser(id: string): { user: UserDto; created: boolean } {
  const existing = getUser(id);
  if (existing) return { user: existing, created: false };

  const ts = now();
  db.prepare(
    `INSERT INTO users (id, tone, timezone, is_default, created_at, updated_at)
     VALUES (?, 'gentle', 'Asia/Shanghai', ?, ?, ?)`,
  ).run(id, id === LOCAL_USER_ID ? 1 : 0, ts, ts);

  return { user: getUser(id)!, created: true };
}

export interface UserPatch {
  preferredName?: string | null;
  birthDate?: string | null;
  gender?: string | null;
  tone?: string;
  focusAreas?: string[];
  background?: string | null;
  timezone?: string;
}

/** 只更新传了的字段；birthDate 变化时同步重算 zodiac */
export function updateUser(id: string, patch: UserPatch): UserDto | null {
  const current = plain<UserRow | undefined>(db.prepare('SELECT * FROM users WHERE id = ?').get(id));
  if (!current) return null;

  const next = {
    preferred_name: patch.preferredName !== undefined ? patch.preferredName : current.preferred_name,
    birth_date: patch.birthDate !== undefined ? patch.birthDate : current.birth_date,
    zodiac: current.zodiac,
    gender: patch.gender !== undefined ? patch.gender : current.gender,
    tone: patch.tone !== undefined ? patch.tone : current.tone,
    focus_areas:
      patch.focusAreas !== undefined
        ? JSON.stringify(patch.focusAreas.filter((f) => FOCUS.has(f)))
        : current.focus_areas,
    background: patch.background !== undefined ? patch.background : current.background,
    timezone: patch.timezone !== undefined ? patch.timezone : current.timezone,
  };

  if (patch.birthDate !== undefined) next.zodiac = zodiacOf(patch.birthDate);
  if (patch.tone !== undefined && !TONES.has(patch.tone)) next.tone = current.tone;

  db.prepare(
    `UPDATE users
        SET preferred_name = ?, birth_date = ?, zodiac = ?, gender = ?,
            tone = ?, focus_areas = ?, background = ?, timezone = ?, updated_at = ?
      WHERE id = ?`,
  ).run(
    next.preferred_name,
    next.birth_date,
    next.zodiac,
    next.gender,
    next.tone,
    next.focus_areas,
    next.background,
    next.timezone,
    now(),
    id,
  );

  return getUser(id);
}

/**
 * 从请求里取用户。
 *
 * 身份只认会话 cookie。之前那个 x-user-id 头已经去掉——它没有任何证明力，
 * 谁都能填成别人的 id，等于数据隔离没有锁。
 *
 * 取不到就抛 401，由 app.onError 统一转成 { error }。这样每个业务路由
 * 都不用重复写「没登录怎么办」，也漏不掉。
 */
export function currentUserId(c: Context): string {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) throw new HTTPException(401, { message: '未登录' });

  const userId = resolveSession(token);
  if (!userId) throw new HTTPException(401, { message: '登录已过期，请重新登录' });

  return userId;
}

/** 可选身份：登录了就返回 id，没登录返回 null。公开页面用它，不抛错。 */
export function optionalUserId(c: Context): string | null {
  const token = getCookie(c, SESSION_COOKIE);
  return token ? resolveSession(token) : null;
}

export function isAdmin(userId: string): boolean {
  const row = plain<{ is_admin: number } | undefined>(
    db.prepare('SELECT is_admin FROM users WHERE id = ?').get(userId),
  );
  return row?.is_admin === 1;
}

/** 全局配置（模型 Key）只有管理员能改，普通用户只读 */
export function requireAdmin(c: Context): string {
  const userId = currentUserId(c);
  if (!isAdmin(userId)) throw new HTTPException(403, { message: '只有管理员能修改这项设置' });
  return userId;
}

export const TONE_LABELS: Record<string, string> = {
  gentle: '温柔但诚实',
  direct: '直接、不绕弯',
  mystical: '神秘、意象化',
};
