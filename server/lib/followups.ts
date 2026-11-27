import { db, now, plain } from '../db/client';

/** 追问对话的存取。解读版本（version）把对话与某一次解读结果绑定。 */

export interface FollowupRow {
  id: string;
  reading_id: string;
  user_id: string;
  version: number;
  role: 'user' | 'assistant';
  content: string;
  created_at: number;
}

export interface FollowupMessage {
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
}

export function listFollowups(readingId: string, version: number): FollowupMessage[] {
  const rows = db
    .prepare(
      `SELECT role, content, created_at
         FROM followups
        WHERE reading_id = ? AND version = ?
        ORDER BY created_at ASC`,
    )
    .all(readingId, version) as { role: string; content: string; created_at: number }[];

  return rows.map((r) => ({
    role: r.role === 'user' ? 'user' : 'assistant',
    content: r.content,
    createdAt: r.created_at,
  }));
}

export function countFollowups(readingId: string, version: number): number {
  const row = plain<{ n: number }>(
    db
      .prepare('SELECT COUNT(*) AS n FROM followups WHERE reading_id = ? AND version = ?')
      .get(readingId, version),
  );
  return row?.n ?? 0;
}

export function addFollowup(
  id: string,
  readingId: string,
  userId: string,
  version: number,
  role: 'user' | 'assistant',
  content: string,
): void {
  db.prepare(
    `INSERT INTO followups (id, reading_id, user_id, version, role, content, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, readingId, userId, version, role, content, now());
}

