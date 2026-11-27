import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runMigrations } from './migrate';

const here = dirname(fileURLToPath(import.meta.url));
const dbPath = process.env.DB_PATH ?? join(here, '../../data/tarot.db');

mkdirSync(dirname(dbPath), { recursive: true });

export const db = new DatabaseSync(dbPath);
export const dbFile = dbPath;

// PRAGMA 必须在事务外执行，所以放在迁移之前，不写进 .sql
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

/** 启动即迁移，已是最新版本时什么都不做 */
export const migration = runMigrations(db, join(here, 'migrations'));

export const now = () => Date.now();

export function today(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** node:sqlite 返回的是 null 原型对象，转成普通对象便于 JSON 序列化 */
export function plain<T>(row: unknown): T {
  return row == null ? (row as T) : ({ ...(row as object) } as T);
}
