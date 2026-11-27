import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

/**
 * 极简迁移器：靠 PRAGMA user_version 记录已执行到第几号。
 *
 * 为什么不用 schema.sql + CREATE TABLE IF NOT EXISTS：
 * 那种写法只能建表，不能改表。一旦要给已有表加字段（比如加 user_id），
 * IF NOT EXISTS 会认为表已存在而整段跳过，新字段永远不会出现。
 */

export interface MigrationResult {
  applied: string[];
  version: number;
}

export function runMigrations(db: DatabaseSync, dir: string): MigrationResult {
  const files = readdirSync(dir)
    .filter((f) => /^\d{3}_[\w-]+\.sql$/.test(f))
    .sort();

  const row = db.prepare('PRAGMA user_version').get() as { user_version?: number } | undefined;
  const current = Number(row?.user_version ?? 0);

  const applied: string[] = [];
  let version = current;

  if (files.length === 0) return { applied, version };

  // 迁移期间必须关掉外键：SQLite 重建表的标准做法是先建新表、再 DROP 旧表、最后改名，
  // 而 DROP 父表在开启外键时会触发级联删除（例如删 readings 会连带清空 interpretations）。
  // PRAGMA foreign_keys 在事务内不生效，因此放在循环外，结束后立刻恢复。
  db.exec('PRAGMA foreign_keys = OFF');

  try {
    for (const file of files) {
      const v = Number(file.slice(0, 3));
      if (!Number.isFinite(v) || v <= current) continue;

      const sql = readFileSync(join(dir, file), 'utf8');
      db.exec('BEGIN');
      try {
        db.exec(sql);
        db.exec(`PRAGMA user_version = ${v}`);
        db.exec('COMMIT');
        applied.push(file);
        version = v;
        console.log(`[migrate] 已应用 ${file}`);
      } catch (err) {
        db.exec('ROLLBACK');
        throw new Error(`[migrate] ${file} 执行失败：${err instanceof Error ? err.message : err}`);
      }
    }
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }

  // 迁移结束后做一次完整性检查，外键断了要立刻知道，而不是等运行时查不到数据
  const violations = db.prepare('PRAGMA foreign_key_check').all();
  if (violations.length > 0) {
    throw new Error(`[migrate] 外键完整性检查未通过：${JSON.stringify(violations.slice(0, 3))}`);
  }

  return { applied, version };
}
