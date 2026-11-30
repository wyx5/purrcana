import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { db, now, plain } from '../db/client';

/**
 * 会话与口令。
 *
 * 两条原则：
 * 1. 口令用 scrypt 加盐哈希，不存明文，也不存可逆密文；
 * 2. 会话只在库里存 token 的 sha256。库文件泄露时，拿到的哈希无法反推出可用的 token。
 *
 * 没有引入 bcrypt/jsonwebtoken：node:crypto 自带的 scrypt 强度足够，
 * 而会话表比 JWT 多一个好处——退出登录是真的失效，不是等它过期。
 */

export const SESSION_COOKIE = 'purr_session';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 64;

function sha256(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const key = scryptSync(password.normalize('NFKC'), salt, KEY_LEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  return [
    'scrypt',
    SCRYPT_N,
    SCRYPT_R,
    SCRYPT_P,
    salt.toString('base64url'),
    key.toString('base64url'),
  ].join('$');
}

export function verifyPassword(password: string, stored: string | null | undefined): boolean {
  if (!stored) return false;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;

  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = Buffer.from(parts[4], 'base64url');
  const expected = Buffer.from(parts[5], 'base64url');
  if (!salt.length || !expected.length) return false;

  const actual = scryptSync(password.normalize('NFKC'), salt, expected.length, { N: n, r, p });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export interface SessionRow {
  token_hash: string;
  user_id: string;
  created_at: number;
  expires_at: number;
  last_seen_at: number;
}

export function createSession(userId: string): { token: string; expiresAt: number } {
  const token = randomBytes(32).toString('base64url');
  const ts = now();
  const expiresAt = ts + SESSION_TTL_MS;
  db.prepare(
    `INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(sha256(token), userId, ts, expiresAt, ts);
  return { token, expiresAt };
}

/** 校验 token；过期就顺手删掉。命中不刷新有效期——三十天是硬上限。 */
export function resolveSession(token: string): string | null {
  const hash = sha256(token);
  const row = plain<SessionRow | undefined>(
    db.prepare('SELECT * FROM sessions WHERE token_hash = ?').get(hash),
  );
  if (!row) return null;

  const ts = now();
  if (row.expires_at <= ts) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash);
    return null;
  }

  // last_seen 只用于排查，每分钟最多写一次，不给每个请求都加一次写
  if (ts - row.last_seen_at > 60_000) {
    db.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?').run(ts, hash);
  }
  return row.user_id;
}

export function destroySession(token: string): void {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
}

/** 改密码、删账号时把该用户所有设备上的登录一起踢掉 */
export function destroyUserSessions(userId: string, exceptToken?: string): void {
  if (exceptToken) {
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(
      userId,
      sha256(exceptToken),
    );
  } else {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }
}

export function purgeExpiredSessions(): number {
  const info = db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now());
  return Number(info.changes ?? 0);
}

export function cookieOptions(expiresAt: number) {
  return {
    httpOnly: true,
    sameSite: 'Lax' as const,
    path: '/',
    maxAge: Math.floor((expiresAt - now()) / 1000),
    // 局域网是 http。将来上公网（https）时把 COOKIE_SECURE 设成 1
    secure: process.env.COOKIE_SECURE === '1',
  };
}

export const CLEAR_COOKIE = {
  httpOnly: true,
  sameSite: 'Lax' as const,
  path: '/',
  maxAge: 0,
  secure: process.env.COOKIE_SECURE === '1',
};
