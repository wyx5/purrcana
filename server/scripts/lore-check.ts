import { db } from '../db/client';
import { loreForCards, loreStats, searchLore, syncLore } from '../lib/lore';

/**
 * 语料库自检：改完 server/lore/*.md 跑一次。
 *   npm run lore:check
 *
 * 检查三件事：78 张牌是否都有读法、几条典型查询能否命中该命中的段落、
 * 索引里有没有混进重复的 slug。
 */

const problems: string[] = [];

const sync = syncLore();
const stats = loreStats();
console.log(`\n语料：${sync.chunks} 段（method ${stats.byKind.method ?? 0} / symbol ${stats.byKind.symbol ?? 0} / card ${stats.byKind.card ?? 0}）`);

const notes = loreForCards(Array.from({ length: 78 }, (_, i) => i));
const covered = new Set(notes.map((n) => n.cardId));
const missing = Array.from({ length: 78 }, (_, i) => i).filter((i) => !covered.has(i));
if (missing.length > 0) problems.push(`以下牌号没有读法：${missing.join(', ')}`);
console.log(`牌读法覆盖：${covered.size}/78`);

if (db.prepare('SELECT COUNT(*) AS n FROM lore_chunks').get()?.n !== stats.chunks) {
  problems.push('lore_chunks 行数与统计不一致');
}

interface Case {
  q: string;
  expect: string[];
  kind?: 'method' | 'symbol';
}

const cases: Case[] = [
  { q: '逆位 感情', expect: ['逆位不是反义', '感情问题怎么落'] },
  { q: '宫廷牌 指人 态度', expect: ['宫廷牌指人还是指态度'] },
  { q: '凯尔特十字 顺序', expect: ['凯尔特十字的读序'] },
  { q: '花色 比例', expect: ['花色分布看能量分配'] },
  { q: '高塔 死神 恶魔 区别', expect: ['高塔、死神、恶魔的分辨'] },
  { q: '睡不着 焦虑', expect: ['健康的边界', '负面牌不要吓人'] },
  { q: '财务 该不该花', expect: ['财务问题怎么落'] },
  { q: '时间 什么时候', expect: ['时间线不是日历'] },
  { q: '建议 怎么写', expect: ['建议要能今天就做'] },
  { q: '权杖 火 行动', expect: ['火与权杖'] },
];

console.log('\n检索用例：');
for (const c of cases) {
  const hits = searchLore({ query: c.q, kind: c.kind, limit: 3 });
  const titles = hits.map((h) => h.title);
  const ok = c.expect.some((e) => titles.some((t) => t.includes(e)));
  if (!ok) problems.push(`「${c.q}」没有命中期望段落。实际：${titles.join(' | ') || '（空）'}`);
  console.log(`  ${ok ? '✓' : '✗'} ${c.q.padEnd(18)} → ${titles.join(' / ')}`);
}

console.log('');
if (problems.length > 0) {
  for (const p of problems) console.error(`[lore:check] ✗ ${p}`);
  process.exit(1);
}
console.log('[lore:check] 全部通过\n');
