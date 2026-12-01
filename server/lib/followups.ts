import { db, now, plain } from '../db/client';
import { digestFollowups } from './context';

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
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
}

export function listFollowups(readingId: string, version: number): FollowupMessage[] {
  const rows = db
    .prepare(
      `SELECT id, role, content, created_at
         FROM followups
        WHERE reading_id = ? AND version = ?
        ORDER BY created_at ASC`,
    )
    .all(readingId, version) as { role: string; content: string; created_at: number; id: string }[];

  return rows.map((r) => ({
    id: r.id,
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

/** 折叠摘要的缓存条目 */
interface DigestRow {
  upto_id: string;
  covered: number;
  digest: string;
}

function readDigest(readingId: string, version: number): DigestRow | null {
  return (
    plain<DigestRow>(
      db
        .prepare(
          'SELECT upto_id, covered, digest FROM followup_digests WHERE reading_id = ? AND version = ?',
        )
        .get(readingId, version),
    ) ?? null
  );
}

function writeDigest(
  readingId: string,
  version: number,
  uptoId: string,
  covered: number,
  digest: string,
): void {
  db.prepare(
    `INSERT INTO followup_digests (reading_id, version, upto_id, covered, digest, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(reading_id, version) DO UPDATE SET
       upto_id = excluded.upto_id,
       covered = excluded.covered,
       digest  = excluded.digest,
       created_at = excluded.created_at`,
  ).run(readingId, version, uptoId, covered, digest, now());
}

export interface ReplayPlan {
  /** 较早对话的要点，没有折叠时为 null */
  digest: string | null;
  /** 保留原文最近的若干条 */
  messages: FollowupMessage[];
  /** 被折叠进摘要的条数，供日志与测试 */
  folded: number;
}

/**
 * 服务重启后重建对话：最近几条保留原文，更早的折叠成要点。
 *
 * 为什么不全量重放：一次重放五十轮问答，光输入就上万 token，
 * 而其中前四十几轮对「下一句怎么接」的贡献已经很小。
 * 又为什么不能直接截断丢掉：用户可能第三轮就说过「我其实已经决定要走了」，
 * 那句话后面每轮都在用——所以变成要点留着，而不是扔掉。
 */
export function planReplay(
  readingId: string,
  version: number,
  options: { keepRaw?: number; maxDigestChars?: number } = {},
): ReplayPlan {
  const { keepRaw = 8, maxDigestChars = 700 } = options;
  const all = listFollowups(readingId, version);

  if (all.length <= keepRaw) {
    return { digest: null, messages: all, folded: 0 };
  }

  const fold = all.slice(0, all.length - keepRaw);
  const messages = all.slice(all.length - keepRaw);
  const uptoId = fold[fold.length - 1].id;

  const cached = readDigest(readingId, version);
  if (cached && cached.upto_id === uptoId) {
    return { digest: cached.digest, messages, folded: cached.covered };
  }

  const digest = digestFollowups(fold, { maxChars: maxDigestChars });
  writeDigest(readingId, version, uptoId, fold.length, digest);
  return { digest, messages, folded: fold.length };
}

/** 删掉某场占卜的摘要缓存（占卜删除时随外键一起走，这里供测试用） */
export function clearDigest(readingId: string, version: number): void {
  db.prepare('DELETE FROM followup_digests WHERE reading_id = ? AND version = ?').run(
    readingId,
    version,
  );
}
