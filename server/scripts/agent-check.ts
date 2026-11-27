/**
 * Agent 链路自检（不消耗 token）
 *
 * 验证三件事：
 * 1. 六个工具能被 langchain 正确包装，schema 无误
 * 2. 工具的数据源真实可用（直接 invoke，不经过模型）
 * 3. createAgent 能构造成功（用假 key，不发起请求）
 *
 * 真实调用需要 LLM_API_KEY，跑 `npm run agent:live`。
 */
process.env.LLM_API_KEY = process.env.LLM_API_KEY || 'sk-dry-run-placeholder';
process.env.DB_PATH = process.env.DB_PATH || './data/agent-check.db';

const checks: { name: string; ok: boolean; detail?: string }[] = [];
function check(name: string, fn: () => boolean | string) {
  try {
    const r = fn();
    if (r === true) {
      checks.push({ name, ok: true });
    } else {
      checks.push({ name, ok: false, detail: String(r) });
    }
  } catch (err) {
    checks.push({ name, ok: false, detail: err instanceof Error ? err.message : String(err) });
  }
}

/** 工具数组是四种不同类型组成的联合，直接调 invoke 会因签名不兼容而报类型错 */
type LooseTool = { invoke: (input: Record<string, unknown>) => Promise<unknown> };
const call = (t: unknown, input: Record<string, unknown>) =>
  (t as LooseTool).invoke(input);

const { tarotTools } = await import('../agent/tools');
const { getAgent } = await import('../agent/interpret');

// 按名字取，不按位置：工具是分批加的，数组顺序一变，按索引解构就会静默错位——
// 拿 spreadId 去调需要 cardIds 的工具，报的错看起来像工具坏了，其实是取错了工具。
const REQUIRED_TOOLS = [
  'get_card_meaning',
  'get_card_reading_notes',
  'get_spread_guide',
  'search_lore',
  'get_thread_history',
  'get_usage_status',
];

function byName(name: string) {
  const t = tarotTools.find((x) => x.name === name);
  if (!t) throw new Error(`工具 ${name} 未注册`);
  return t;
}

const cardMeaningTool = byName('get_card_meaning');
const spreadGuideTool = byName('get_spread_guide');
const threadHistoryTool = byName('get_thread_history');
const usageTool = byName('get_usage_status');

console.log('=== 1. 工具注册 ===');
for (const t of tarotTools) {
  console.log(`  ${t.name}  ←  ${String(t.description).slice(0, 50)}...`);
}
check('必备工具齐全', () => {
  const missing = REQUIRED_TOOLS.filter((n) => !tarotTools.some((t) => t.name === n));
  return missing.length === 0 || `缺少 ${missing.join('、')}`;
});
check(
  '工具名唯一且非空',
  () => new Set(tarotTools.map((t) => t.name)).size === tarotTools.length || '存在重名',
);

console.log('\n=== 2. 工具数据源（不经过模型）===');

const cardMeaning = await call(cardMeaningTool, {
  cardId: 0,
  reversed: false,
  domain: 'love',
});
console.log('  get_card_meaning(0, 正位, love) →', JSON.stringify(cardMeaning));
check(
  '牌义查询返回真实内容',
  () => JSON.stringify(cardMeaning).includes('愚者') || '未取到愚者牌义',
);

const badCard = await call(cardMeaningTool, { cardId: 999, reversed: false, domain: 'all' });
console.log('  get_card_meaning(999) →', String(badCard).slice(0, 60));
check('越界牌号返回错误提示', () => String(badCard).includes('错误'));

const spreadGuide = await call(spreadGuideTool, { spreadId: 'celtic' });
const spreadObj = spreadGuide as { positions?: unknown[]; cardCount?: number };
console.log(
  '  get_spread_guide(celtic) →',
  spreadObj.cardCount,
  '张',
  spreadObj.positions?.length,
  '个位置',
);
check(
  '凯尔特十字为 11 张 11 位',
  () => (spreadObj.cardCount === 11 && spreadObj.positions?.length === 11) || '数量不符',
);

const badSpread = await call(spreadGuideTool, { spreadId: 'nope' });
console.log('  get_spread_guide(nope) →', String(badSpread).slice(0, 70));
check('未知牌阵列出可用项', () => String(badSpread).includes('可用牌阵'));

const historyEmpty = await call(threadHistoryTool, {
  threadId: 'nonexistent01',
  limit: 5,
});
console.log('  get_thread_history(不存在) →', String(historyEmpty).slice(0, 50));
check('无线索历史时返回说明', () => String(historyEmpty).includes('第一次'));

const usage = await call(usageTool, {});
console.log('  get_usage_status() →', JSON.stringify(usage));
check('用量查询返回预算', () => JSON.stringify(usage).includes('dailyBudgetCny'));

console.log('\n=== 3. Agent 构造 ===');
try {
  const agent = getAgent();
  const ok = Boolean(agent) && typeof agent.invoke === 'function';
  console.log('  createAgent 构造成功，invoke 可调用:', ok);
  check('agent 具备 invoke', () => ok || 'invoke 不可用');
} catch (err) {
  console.log('  构造失败:', err instanceof Error ? err.message : err);
  check('agent 具备 invoke', () => (err instanceof Error ? err.message : '构造失败'));
}

console.log('\n=== 结果 ===');
const failed = checks.filter((c) => !c.ok);
for (const c of checks) {
  console.log(`  ${c.ok ? '✓' : '✗'} ${c.name}${c.detail ? `  (${c.detail})` : ''}`);
}
console.log(`\n通过 ${checks.length - failed.length} / ${checks.length}`);
if (failed.length > 0) process.exitCode = 1;

export {};
