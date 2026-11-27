import type { Context } from 'hono';
import { db, now, plain } from '../db/client';

/** 单机自用的默认用户。以后接登录时，这里换成从会话里取。 */
export const LOCAL_USER_ID = process.env.LOCAL_USER_ID ?? 'local';

export interface UserRow {
  id: string;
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
  created_at: number;
  updated_at: number;
}

export interface UserDto {
  id: string;
  preferredName: string | null;
  birthDate: string | null;
  zodiac: string | null;
  gender: string | null;
  tone: string;
  focusAreas: string[];
  background: string | null;
  timezone: string;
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
    preferredName: row.preferred_name,
    birthDate: row.birth_date,
    zodiac: row.zodiac,
    gender: row.gender,
    tone: row.tone,
    focusAreas: row.focus_areas ? (JSON.parse(row.focus_areas) as string[]) : [],
    background: row.background,
    timezone: row.timezone,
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
 * 现在只认 LOCAL_USER_ID（单机自用）；留了 x-user-id 头作为将来的多用户入口。
 * 注意：这个头没有鉴权，能被随意伪造，只有在你信任调用方（localhost）时才算安全。
 */
export function currentUserId(c: Context): string {
  const header = c.req.header('x-user-id');
  return header && header.trim() ? header.trim() : LOCAL_USER_ID;
}

export const TONE_LABELS: Record<string, string> = {
  gentle: '温柔但诚实',
  direct: '直接、不绕弯',
  mystical: '神秘、意象化',
};
