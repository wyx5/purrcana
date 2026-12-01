import { db } from '../db/client';
import { cardById } from './draw';

/**
 * 画像洞察：把一个人历次解读里的关键词与标签，聚成「最近在问什么」。
 *
 * 数据来源是模型每次解读时自己写的 keywords（3-6 个词）与 memory.tags（分类标签），
 * 落在 readings 的 keywords / tags 两列上。这里只做归一化与计数，不再调模型——
 * 「这个人最近在关心什么」是统计问题，不是语言问题。
 *
 * 一条原则：**桶要稳定，词要具体**。五个人生方向固定不变，才能看趋势；
 * 原始关键词原样保留，才能看出「感情」具体是在问「异地」还是「要不要分手」。
 */

/** 五个稳定桶，和画像页「平时更在意」用同一套 key */
const BUCKETS: { key: string; label: string; words: string[] }[] = [
  {
    key: 'relationship',
    label: '感情',
    words: ['感情', '恋爱', '关系', '亲密', '婚姻', '伴侣', '爱情', '暗恋', '分手', '复合', '前任', '异地', 'crush', '喜欢的人', '感情线'],
  },
  {
    key: 'career',
    label: '工作',
    words: ['工作', '事业', '职场', '职业', '跳槽', '升职', '面试', 'offer', '同事', '领导', '创业', '项目', '求职', '裁员', '转型'],
  },
  {
    key: 'finance',
    label: '钱与现实',
    words: ['钱', '财务', '金钱', '收入', '投资', '理财', '经济', '预算', '买房', '房贷', '债务', '存款', '消费', '现实'],
  },
  {
    key: 'health',
    label: '身心',
    words: ['健康', '身心', '身体', '情绪', '睡眠', '焦虑', '抑郁', '疲惫', '压力', '生病', '作息', '内耗'],
  },
  {
    key: 'growth',
    label: '成长',
    words: ['成长', '自我', '学业', '学习', '考试', '考研', '留学', '方向', '选择', '迷茫', '边界', '改变', '习惯'],
  },
];

/** 模型偶尔会把「测试」「模拟」写进标签，这些是链路验签的产物，不是话题 */
const NOISE = new Set(['测试', '模拟', '占位', '示例', 'test', 'demo', 'mock', '其他', '无', '未知']);

/** 归到哪个桶：命中越长的词越具体，优先用它 */
export function bucketOf(tag: string): { key: string; label: string } | null {
  const t = tag.toLowerCase();
  let best: { key: string; label: string; len: number } | null = null;
  for (const b of BUCKETS) {
    for (const w of b.words) {
      if (t.includes(w.toLowerCase()) && (!best || w.length > best.len)) {
        best = { key: b.key, label: b.label, len: w.length };
      }
    }
  }
  return best ? { key: best.key, label: best.label } : null;
}

/** 标签清洗：去引号与书名号、压缩空白、丢掉噪声词与过长句 */
export function normalizeTag(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const t = raw
    .replace(/^[\s"'“”‘’「」『』《》【】·、,，。.!！?？]+|[\s"'“”‘’「」『』《》【】·、,，。.!！?？]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!t || t.length > 12) return null;
  if (NOISE.has(t.toLowerCase())) return null;
  return t;
}

export interface ThemeCount {
  key: string;
  label: string;
  count: number;
  /** 占全部已归类条目的比例，0-1 */
  share: number;
}

export interface RecentReading {
  id: string;
  question: string;
  createdAt: number;
  cards: string[];
  memoryLine: string | null;
}

export interface UserInsights {
  totalReadings: number;
  firstAt: number | null;
  lastAt: number | null;
  /** 有解读结果、能被聚合的条数 */
  analyzed: number;
  activeDays: number;
  themes: ThemeCount[];
  /** 最近被反复提到的原始词，按次数排 */
  keywords: { word: string; count: number }[];
  recent: RecentReading[];
  /** 近 7 天与上一个 7 天的解读条数，用来看节奏 */
  pace: { last7: number; prev7: number };
}

const DAY = 86_400_000;

function dayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function parseList(json: string | null): string[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * 分母是「有有效标签的记录数」，不是「方向命中总次数」。
 *
 * 一条记录可能同时落到两个方向（问感情顺带提了工作），所以各项占比加起来
 * 会超过 100%——这没问题，说的是「有多少条记录提到过这个方向」。
 * 用命中总数当分母会让 50% 这种数字失去直觉：十次命中里五次是感情，
 * 和八条记录里五条提到感情，是两件不同的事，后者才是用户能对上号的。
 *
 * 只扫 readings 的 keywords / tags 两列，不碰 interpretations 的大 payload；
 * 上限 500 条是有意的——一个人问到第五百次，前面那些也代表不了「最近」。
 */
export function getUserInsights(userId: string, limit = 500): UserInsights {
  const rows = db
    .prepare(
      `SELECT id, question, cards, memory_line, keywords, tags, created_at
         FROM readings
        WHERE user_id = ?
        ORDER BY created_at DESC
        LIMIT ?`,
    )
    .all(userId, limit) as {
    id: string;
    question: string;
    cards: string;
    memory_line: string | null;
    keywords: string | null;
    tags: string | null;
    created_at: number;
  }[];

  const themeCount = new Map<string, ThemeCount>();
  const keywordCount = new Map<string, number>();
  const days = new Set<string>();
  const nowTs = Date.now();
  let last7 = 0;
  let prev7 = 0;
  let analyzed = 0;

  for (const r of rows) {
    days.add(dayKey(r.created_at));
    const age = nowTs - r.created_at;
    if (age < 7 * DAY) last7++;
    else if (age < 14 * DAY) prev7++;

    const tags = parseList(r.tags).map(normalizeTag).filter((x): x is string => Boolean(x));
    const kws = parseList(r.keywords).map(normalizeTag).filter((x): x is string => Boolean(x));
    if (tags.length || kws.length) analyzed++;

    // 标签定方向、关键词补方向：同一个方向一场牌只记一次，不重复加权
    const hit = new Set<string>();
    for (const t of [...tags, ...kws]) {
      const b = bucketOf(t);
      if (b) hit.add(b.key);
    }
    for (const key of hit) {
      const meta = BUCKETS.find((b) => b.key === key)!;
      const cur = themeCount.get(key) ?? { key, label: meta.label, count: 0, share: 0 };
      cur.count++;
      themeCount.set(key, cur);
    }

    for (const k of [...kws, ...tags]) {
      keywordCount.set(k, (keywordCount.get(k) ?? 0) + 1);
    }
  }

  const themes = [...themeCount.values()]
    .map((t) => ({ ...t, share: analyzed > 0 ? t.count / analyzed : 0 }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  const keywords = [...keywordCount.entries()]
    .map(([word, count]) => ({ word, count }))
    .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word))
    .slice(0, 14);

  const recent: RecentReading[] = rows.slice(0, 5).map((r) => {
    let names: string[] = [];
    try {
      const cards = JSON.parse(r.cards) as { cardId: number; isReversed?: boolean }[];
      names = cards.map((c) => {
        const card = cardById(c.cardId);
        return card ? `${card.nameZh}${c.isReversed ? '(逆)' : ''}` : String(c.cardId);
      });
    } catch {
      names = [];
    }
    return {
      id: r.id,
      question: r.question,
      createdAt: r.created_at,
      cards: names,
      memoryLine: r.memory_line,
    };
  });

  return {
    totalReadings: rows.length,
    firstAt: rows.length ? rows[rows.length - 1].created_at : null,
    lastAt: rows.length ? rows[0].created_at : null,
    analyzed,
    activeDays: days.size,
    themes,
    keywords,
    recent,
    pace: { last7, prev7 },
  };
}

/** 画像里勾了的方向 vs 实际问得最多的方向，对不上时值得说一句 */
export function focusDrift(
  declared: string[],
  themes: ThemeCount[],
): { declaredButQuiet: string[]; quietButLoud: string[] } {
  const top = themes[0];
  const declaredButQuiet = declared.filter((k) => {
    const t = themes.find((x) => x.key === k);
    return !t || t.count === 0;
  });
  const quietButLoud = themes
    .filter((t) => t.share >= 0.35 && !declared.includes(t.key))
    .map((t) => t.key);
  // 只有一个方向强势时才提，否则「每条都对不上」反而没有信息
  return { declaredButQuiet, quietButLoud: top && top.share >= 0.35 ? quietButLoud : [] };
}

export const INSIGHT_BUCKETS = BUCKETS.map((b) => ({ key: b.key, label: b.label }));

/** 供调试与测试：不查库，直接对一组标签算分布 */
export function distributionOf(lists: string[][]): ThemeCount[] {
  const acc = new Map<string, number>();
  let withTags = 0;
  for (const list of lists) {
    const hit = new Set<string>();
    for (const raw of list) {
      const t = normalizeTag(raw);
      if (!t) continue;
      const b = bucketOf(t);
      if (b) hit.add(b.key);
    }
    if (hit.size > 0) withTags++;
    for (const k of hit) acc.set(k, (acc.get(k) ?? 0) + 1);
  }
  return BUCKETS.filter((b) => acc.has(b.key))
    .map((b) => ({
      key: b.key,
      label: b.label,
      count: acc.get(b.key)!,
      share: withTags ? acc.get(b.key)! / withTags : 0,
    }))
    .sort((a, b) => b.count - a.count);
}
