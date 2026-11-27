import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, now, plain } from '../db/client';

/**
 * 解读语料库。
 *
 * 语料是 markdown，放在 server/lore/ 下，启动时整体重建索引——两百来段插入是毫秒级，
 * 比维护哈希或文件 mtime 省事，也不会出现「改了文件但库还是旧的」这种问题。
 */

const here = dirname(fileURLToPath(import.meta.url));
const loreDir = join(here, '../lore');

export type LoreKind = 'method' | 'symbol' | 'card';

export interface LoreChunk {
  slug: string;
  kind: LoreKind;
  title: string;
  body: string;
  cardId: number | null;
  source: string;
}

export interface LoreHit extends LoreChunk {
  score: number;
}

/** 段头：<!-- slug: xxx | title: yyy | cards: 0,1 --> */
const HEADER = /<!--\s*slug:\s*([\w-]+)\s*\|\s*title:\s*([^|>]+?)\s*(?:\|\s*cards:\s*([\d,\s]+))?\s*-->/g;

const CJK = /[\u4e00-\u9fff]/;

/**
 * 中文没有空格，SQLite 的 unicode61 会把整段中文当一个词，trigram 又要求查询至少三个字符，
 * 「逆位」「感情」这种两字词用 trigram 直接查不到。所以入库和查询都自己切：
 * 单字 + 相邻双字，英文数字保留整词。双字足够表达中文里的绝大多数实词。
 */
export function toGrams(text: string): string {
  const segs = text.toLowerCase().match(/[\u4e00-\u9fff]+|[a-z0-9]+/g) ?? [];
  const out = new Set<string>();
  for (const seg of segs) {
    if (CJK.test(seg)) {
      for (const ch of seg) out.add(ch);
      for (let i = 0; i + 1 < seg.length; i++) out.add(seg.slice(i, i + 2));
    } else {
      out.add(seg);
    }
  }
  return [...out].join(' ');
}

/** 查询侧要剔除的虚词：它们组成的双字词（「在感」「么读」）是跨词切出来的噪声，IDF 极高，会带偏排序 */
const STOP = new Set(['的', '了', '在', '是', '么', '怎', '吗', '呢', '吧', '啊', '呀', '哦']);

function matchTerms(query: string): string[] {
  const segs = query.toLowerCase().match(/[\u4e00-\u9fff]+|[a-z0-9]+/g) ?? [];
  const out = new Set<string>();
  for (const seg of segs) {
    if (CJK.test(seg)) {
      if (seg.length === 1 && !STOP.has(seg)) out.add(seg);
      for (let i = 0; i + 1 < seg.length; i++) {
        const g = seg.slice(i, i + 2);
        if (!STOP.has(g[0]) && !STOP.has(g[1])) out.add(g);
      }
    } else if (seg.length >= 2) {
      out.add(seg);
    }
  }
  return [...out];
}

function kindOfFile(name: string): LoreKind {
  if (name.startsWith('method')) return 'method';
  if (name.startsWith('symbol')) return 'symbol';
  return 'card';
}

export function parseLoreFiles(): LoreChunk[] {
  const out: LoreChunk[] = [];
  const files = readdirSync(loreDir).filter((f) => f.endsWith('.md')).sort();

  for (const file of files) {
    const raw = readFileSync(join(loreDir, file), 'utf8');
    const headers = [...raw.matchAll(HEADER)];
    if (headers.length === 0) throw new Error(`[lore] ${file} 里没有找到段头`);

    headers.forEach((m, i) => {
      const start = (m.index ?? 0) + m[0].length;
      const end = i + 1 < headers.length ? (headers[i + 1].index ?? raw.length) : raw.length;
      const body = raw.slice(start, end).trim();
      const slug = m[1];
      const title = (m[2] ?? '').trim();
      if (body.length < 10) throw new Error(`[lore] ${file} 的 ${slug} 正文过短`);

      const ids = (m[3] ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map(Number);

      if (ids.length === 0) {
        out.push({ slug, kind: kindOfFile(file), title, body, cardId: null, source: file });
        return;
      }
      // 一段覆盖多张牌时，按牌拆成多条，各自带 card_id
      for (const id of ids) {
        out.push({
          slug: ids.length > 1 ? `${slug}-${id}` : slug,
          kind: 'card',
          title,
          body,
          cardId: id,
          source: file,
        });
      }
    });
  }
  return out;
}

export interface SyncResult {
  chunks: number;
  cards: number;
}

/** 全量重建语料索引。校验不通过直接抛错，宁可启动失败也不要带着坏语料跑。 */
export function syncLore(): SyncResult {
  const chunks = parseLoreFiles();
  if (chunks.length === 0) throw new Error('[lore] 语料目录为空');

  const seen = new Set<string>();
  for (const c of chunks) {
    if (seen.has(c.slug)) throw new Error(`[lore] slug 重复：${c.slug}（${c.source}）`);
    seen.add(c.slug);
  }

  const ins = db.prepare(
    `INSERT INTO lore_chunks (slug, kind, title, body, card_id, source, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const insFts = db.prepare('INSERT INTO lore_fts (slug, title, grams) VALUES (?, ?, ?)');
  const t = now();

  db.exec('BEGIN');
  try {
    db.exec('DELETE FROM lore_chunks');
    db.exec('DELETE FROM lore_fts');
    for (const c of chunks) {
      ins.run(c.slug, c.kind, c.title, c.body, c.cardId, c.source, t);
      insFts.run(c.slug, c.title, toGrams(`${c.title} ${c.title} ${c.body}`));
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return { chunks: chunks.length, cards: chunks.filter((c) => c.cardId != null).length };
}

export interface SearchOptions {
  query: string;
  limit?: number;
  /** 只在这两类里检索；牌读法有专门的精确取法（loreForCards），不走检索 */
  kind?: 'method' | 'symbol';
  /** 本次抽到的牌，命中的牌读法会被加权提到前面 */
  boostCardIds?: number[];
}

interface RawLoreHit {
  slug: string;
  kind: LoreKind;
  title: string;
  body: string;
  card_id: number | null;
  source: string;
  rank: number;
}

export function searchLore(opts: SearchOptions): LoreHit[] {
  const limit = Math.min(Math.max(opts.limit ?? 4, 1), 8);
  const terms = matchTerms(opts.query);
  if (terms.length === 0) return [];

  const kindClause = opts.kind ? 'AND c.kind = ?' : "AND c.kind IN ('method','symbol')";
  const params: (string | number)[] = opts.kind ? [opts.kind] : [];
  const sql = `
    SELECT c.slug, c.kind, c.title, c.body, c.card_id, c.source, bm25(lore_fts) AS rank
      FROM lore_fts
      JOIN lore_chunks c ON c.slug = lore_fts.slug
     WHERE lore_fts MATCH ? ${kindClause}
     ORDER BY rank
     LIMIT ?`;

  const run = (expr: string): RawLoreHit[] => {
    try {
      const rows = db.prepare(sql).all(expr, ...params, limit * 4) as unknown as RawLoreHit[];
      return rows.map((r) => plain<RawLoreHit>(r));
    } catch {
      return [];
    }
  };

  // 两路都查再合并：全部词同时命中的结果加权靠前，任一词命中兜底。
  // 中文按双字切会把「该不该」切出「该不」「不该」这种跨词 gram，
  // 只走 AND 会把该命中的段落整条漏掉。
  const lanes: { rows: RawLoreHit[]; weight: number }[] = [];
  if (terms.length > 1) {
    lanes.push({ rows: run(terms.map((t) => `"${t}"`).join(' AND ')), weight: 1.35 });
  }
  lanes.push({ rows: run(terms.map((t) => `"${t}"`).join(' OR ')), weight: 1 });

  const boost = new Set(opts.boostCardIds ?? []);
  const merged = new Map<string, LoreHit>();

  for (const lane of lanes) {
    for (const row of lane.rows) {
      // bm25 返回负数，越小越相关，取反后越大越好
      let score = -row.rank * lane.weight;
      // 标题里直接出现关键词是强信号，压过正文里的偶然命中
      if (terms.some((t) => row.title.toLowerCase().includes(t))) score *= 1.45;
      if (row.card_id != null && boost.has(row.card_id)) score *= 2.2;

      const prev = merged.get(row.slug);
      if (!prev || prev.score < score) {
        merged.set(row.slug, {
          slug: row.slug,
          kind: row.kind,
          title: row.title,
          body: row.body,
          cardId: row.card_id,
          source: row.source,
          score,
        });
      }
    }
  }

  return [...merged.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}

/** 按牌号精确取读法：agent 已经知道抽到哪几张牌时，不该再去猜关键词 */
export function loreForCards(cardIds: number[]): LoreHit[] {
  if (cardIds.length === 0) return [];
  const placeholders = cardIds.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT slug, kind, title, body, card_id, source
         FROM lore_chunks
        WHERE kind = 'card' AND card_id IN (${placeholders})
        ORDER BY card_id`,
    )
    .all(...cardIds) as {
    slug: string;
    kind: LoreKind;
    title: string;
    body: string;
    card_id: number | null;
    source: string;
  }[];

  return rows.map((r) => {
    const row = plain<typeof r>(r);
    return {
      slug: row.slug,
      kind: row.kind,
      title: row.title,
      body: row.body,
      cardId: row.card_id,
      source: row.source,
      score: 1,
    };
  });
}

export function loreStats(): { chunks: number; byKind: Record<string, number> } {
  const rows = db.prepare('SELECT kind, COUNT(*) AS n FROM lore_chunks GROUP BY kind').all() as {
    kind: string;
    n: number;
  }[];
  const byKind: Record<string, number> = {};
  let chunks = 0;
  for (const r of rows) {
    const row = plain<typeof r>(r);
    byKind[row.kind] = row.n;
    chunks += row.n;
  }
  return { chunks, byKind };
}
