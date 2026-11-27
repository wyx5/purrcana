import { Hono } from 'hono';
import { customAlphabet } from 'nanoid';
import { db, now, plain } from '../db/client';
import { currentUserId } from '../lib/user';

const nano = customAlphabet('0123456789abcdefghijklmnopqrstuvwxyz', 10);

export const threads = new Hono();

interface ThreadRow {
  id: string;
  user_id: string | null;
  title: string;
  status: string;
  created_at: number;
  last_at: number;
}

/** 线索列表：带次数与最近一条摘要，只返回当前用户的 */
threads.get('/', (c) => {
  const userId = currentUserId(c);

  const rows = db
    .prepare(
      `SELECT t.id, t.title, t.status, t.created_at, t.last_at,
              (SELECT COUNT(*) FROM readings r WHERE r.thread_id = t.id) AS count,
              (SELECT r.memory_line FROM readings r
                WHERE r.thread_id = t.id AND r.memory_line IS NOT NULL
                ORDER BY r.created_at DESC LIMIT 1) AS last_memory
         FROM threads t
        WHERE t.user_id = ?
        ORDER BY t.status = 'open' DESC, t.last_at DESC`,
    )
    .all(userId) as unknown as (ThreadRow & { count: number; last_memory: string | null })[];

  return c.json({
    items: rows.map((r) => ({
      id: r.id,
      title: r.title,
      status: r.status,
      createdAt: r.created_at,
      lastAt: r.last_at,
      count: r.count,
      lastMemory: r.last_memory,
    })),
  });
});

/** 新建线索 */
threads.post('/', async (c) => {
  const userId = currentUserId(c);
  const body = await c.req.json().catch(() => ({}) as Record<string, unknown>);
  const title = String(body.title ?? '').trim();
  if (!title) return c.json({ error: '线索标题不能为空' }, 400);
  if (title.length > 60) return c.json({ error: '线索标题不能超过 60 字' }, 400);

  const id = `th_${nano()}`;
  const ts = now();
  db.prepare(
    'INSERT INTO threads (id, user_id, title, status, created_at, last_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(id, userId, title, 'open', ts, ts);

  return c.json({ id, title, status: 'open', createdAt: ts, lastAt: ts }, 201);
});

/** 重命名 / 关闭线索 */
threads.patch('/:id', async (c) => {
  const userId = currentUserId(c);
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => ({}) as Record<string, unknown>);

  const exists = db.prepare('SELECT id FROM threads WHERE id = ? AND user_id = ?').get(id, userId);
  if (!exists) return c.json({ error: '线索不存在' }, 404);

  if (typeof body.title === 'string' && body.title.trim()) {
    db.prepare('UPDATE threads SET title = ? WHERE id = ?').run(body.title.trim(), id);
  }
  if (typeof body.status === 'string' && ['open', 'closed'].includes(body.status)) {
    db.prepare('UPDATE threads SET status = ? WHERE id = ?').run(body.status, id);
  }

  const row = plain<ThreadRow>(db.prepare('SELECT * FROM threads WHERE id = ?').get(id));
  return c.json(row);
});
