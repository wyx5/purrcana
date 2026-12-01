/**
 * P0 冒烟测试：验证抽牌确定性、建表、解读管道、历史注入、落库读回、账号与越权。
 * 使用独立数据库 data/_smoke.db，跑完自动清理，不碰主库。
 *
 * 运行：npm run smoke
 */
import { rmSync } from 'node:fs';
import { join } from 'node:path';

const testDb = join(process.cwd(), 'data', '_smoke.db');
for (const suffix of ['', '-wal', '-shm']) {
  rmSync(testDb + suffix, { force: true });
}

process.env.DB_PATH = testDb;
process.env.MOCK_LLM = '1'; // 无 key 也能验证管道

const { db } = await import('../db/client');
const { drawCards, getSpread } = await import('../lib/draw');
const { interpretReading, isMockMode } = await import('../lib/deepseek');
const { loadHistory } = await import('../lib/history');

let failed = 0;
function check(cond: boolean, label: string, extra?: unknown) {
  if (cond) {
    console.log(`  ✓ ${label}`);
  } else {
    failed++;
    console.log(`  ✗ ${label}${extra ? ` → ${JSON.stringify(extra)}` : ''}`);
  }
}

console.log('\n【1】抽牌确定性');
const three = getSpread('three')!;
const a = drawCards(three, 12345);
const b = drawCards(three, 12345);
const c = drawCards(three, 99999);
check(JSON.stringify(a) === JSON.stringify(b), '同 seed 两次抽牌完全一致');
check(JSON.stringify(a) !== JSON.stringify(c), '不同 seed 抽出不同结果');
check(a.every((x, i) => x.positionIndex === i), '位置索引连续');

console.log('\n【2】牌数与去重');
check(a.length === 3, '三张牌阵抽出 3 张');
check(new Set(a.map((x) => x.cardId)).size === a.length, '同一手牌无重复');
const celtic = getSpread('celtic')!;
check(celtic.cardCount === 11, '凯尔特十字声明 11 张');
check(drawCards(celtic, 777).length === 11, '凯尔特十字实际抽出 11 张');

console.log('\n【3】建表与线索写入');
const ts = Date.now();
db.prepare(
  'INSERT INTO threads (id, user_id, title, status, created_at, last_at) VALUES (?,?,?,?,?,?)',
).run('th_smoke', 'local', '冒烟测试线索', 'open', ts, ts);
const threadRow = db.prepare('SELECT * FROM threads WHERE id = ?').get('th_smoke');
check(Boolean(threadRow), '线索写入并可读回');

function insertReading(id: string, question: string, seed: number) {
  const drawn = drawCards(three, seed);
  db.prepare(
    `INSERT INTO readings (id, user_id, thread_id, spread_id, question, seed, cards, created_at)
     VALUES (?,?,?,?,?,?,?,?)`,
  ).run(id, 'local', 'th_smoke', 'three', question, seed, JSON.stringify(drawn), Date.now());
  return drawn;
}

console.log('\n【4】解读管道');
const drawn1 = insertReading('rd_smoke_1', '我和他还有可能吗？', 1001);
const hist1 = loadHistory('th_smoke', 'rd_smoke_1');
check(hist1.length === 0, '首次占卜无历史');

const r1 = await interpretReading({
  question: '我和他还有可能吗？',
  spread: three,
  drawn: drawn1,
  history: hist1,
});
check(typeof r1.payload.overall.summary === 'string', '整体解读字段存在');
check(r1.payload.per_card.length === 3, 'per_card 数量与抽牌一致');
check(r1.payload.continuity === null, '无历史时 continuity 为 null');
check(typeof r1.payload.memory.line === 'string', 'memory.line 已生成');
console.log(`     (mode=${isMockMode() ? 'MOCK' : 'LIVE'}, model=${r1.model})`);

db.prepare('UPDATE readings SET memory_line = ? WHERE id = ?').run(
  r1.payload.memory.line,
  'rd_smoke_1',
);

console.log('\n【5】跨会话历史注入');
const drawn2 = insertReading('rd_smoke_2', '他最近很冷淡，是不是没戏了？', 2002);
const hist2 = loadHistory('th_smoke', 'rd_smoke_2');
check(hist2.length === 1, '第二次占卜能读到 1 条历史');
check(hist2[0].question === '我和他还有可能吗？', '历史问题文本正确');
check(Boolean(hist2[0].memoryLine), '历史带回了 memory_line 摘要');
check(hist2[0].cardNames.length === 3, '历史带回了牌名');

const r2 = await interpretReading({
  question: '他最近很冷淡，是不是没戏了？',
  spread: three,
  drawn: drawn2,
  history: hist2,
});
check(r2.payload.continuity !== null, '有历史时 continuity 不为 null');

console.log('\n【6】解读落库与读回');
db.prepare(
  `INSERT INTO interpretations
    (id, reading_id, version, model, prompt_version, payload, raw, tokens_in, tokens_out, cost_cny, latency_ms, created_at)
   VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
).run(
  'it_smoke_1',
  'rd_smoke_1',
  1,
  r1.model,
  'v1',
  JSON.stringify(r1.payload),
  r1.raw,
  r1.tokensIn,
  r1.tokensOut,
  0,
  r1.latencyMs,
  Date.now(),
);

const back = db.prepare('SELECT * FROM interpretations WHERE reading_id = ?').get('rd_smoke_1') as
  | { payload: string }
  | undefined;
check(Boolean(back), '解读已写入');
check(back ? JSON.parse(back.payload).per_card.length === 3 : false, '读回后的 payload 结构完整');

console.log('\n【7】唯一约束（幂等保护）');
let duplicateBlocked = false;
try {
  db.prepare(
    `INSERT INTO interpretations (id, reading_id, version, model, prompt_version, payload, created_at)
     VALUES (?,?,?,?,?,?,?)`,
  ).run('it_smoke_dup', 'rd_smoke_1', 1, r1.model, 'v1', '{}', Date.now());
} catch {
  duplicateBlocked = true;
}
check(duplicateBlocked, '同一 reading 的同一版本无法重复写入');

console.log('\n【8】用户层与数据归属');
const { ensureUser, getUser, updateUser, zodiacOf } = await import('../lib/user');

const userA = ensureUser('local').user;
check(userA.id === 'local', '默认用户存在且 id 为 local');
check(ensureUser('local').created === false, '重复 ensureUser 不会重复建');

const userB = ensureUser('u_test_b').user;
check(userB.id === 'u_test_b', '第二个用户可以独立创建');

const updated = updateUser('u_test_b', { preferredName: '小满', birthDate: '1996-11-14' });
check(updated?.preferredName === '小满', '画像字段可写入');
check(updated?.zodiac === '天蝎座', '生日自动推导星座', updated?.zodiac);
check(getUser('u_test_b')?.zodiac === '天蝎座', '星座已落库');
check(zodiacOf('1996-03-21') === '白羊座', '星座边界日正确（3/21 白羊）');
check(zodiacOf('1996-03-20') === '双鱼座', '星座边界日正确（3/20 双鱼）');

// 归属隔离：给 B 插一条占卜，A 的查询不应看到
db.prepare(
  'INSERT INTO readings (id, user_id, thread_id, spread_id, question, seed, cards, created_at) VALUES (?,?,?,?,?,?,?,?)',
).run('rd_iso_b', 'u_test_b', null, 'single', 'B 的问题', 1, '[]', Date.now());

const aCount = (
  db.prepare('SELECT COUNT(*) c FROM readings WHERE user_id = ?').get('local') as { c: number }
).c;
const bCount = (
  db.prepare('SELECT COUNT(*) c FROM readings WHERE user_id = ?').get('u_test_b') as { c: number }
).c;
check(bCount === 1, 'B 名下有 1 条记录');
check(aCount === 2, 'A 名下仍是自己的 2 条，看不到 B 的记录', aCount);

// 额度按用户隔离
const { getUsageToday, recordUsage } = await import('../lib/cost');
recordUsage(0.05, 'u_test_b');
check(getUsageToday('u_test_b').calls === 1, 'B 的额度计数独立');
check(getUsageToday('local').calls === 0, 'A 的额度不受 B 影响');

console.log('\n【9】追问链路（mock 模式走真实落库路径）');
const { followUpStream } = await import('../agent/chat');
const { countFollowups, listFollowups } = await import('../lib/followups');

db.prepare(
  'INSERT INTO readings (id, user_id, thread_id, spread_id, question, seed, cards, created_at) VALUES (?,?,?,?,?,?,?,?)',
).run('rd_fu_test', 'local', null, 'three', '测试追问', 42, '[]', Date.now());

const fuBase = await interpretReading({
  question: '测试追问',
  spread: three,
  drawn: a,
  history: [],
});

// 模拟追问：无 key 时 followUpStream 走 mock 路径，但落库逻辑完全一致
db.prepare('DELETE FROM followups WHERE reading_id = ?').run('rd_fu_test'); // 清掉意外残留
const events = [];
for await (const ev of followUpStream({
  readingId: 'rd_fu_test',
  userId: 'local',
  version: 1,
  question: '第二张牌逆位是什么意思？',
  context: {
    question: '测试追问',
    spreadName: three.name,
    cards: a,
    payload: fuBase.payload,
  },
})) {
  events.push(ev);
}
check(events.some((e) => e.type === 'delta'), 'mock 追问有正文增量事件');
const doneEv = events.find((e) => e.type === 'done');
check(Boolean(doneEv && doneEv.answer.length > 0), 'mock 追问有完整回答', doneEv);
check(countFollowups('rd_fu_test', 1) === 2, '追问的问与答均已落库', countFollowups('rd_fu_test', 1));

const fuHistory = listFollowups('rd_fu_test', 1);
check(fuHistory[0].role === 'user' && fuHistory[1].role === 'assistant', '追问历史按时间正序且角色正确');

// 级联删除：reading 删掉后 followups 跟着消失
db.prepare('DELETE FROM readings WHERE id = ?').run('rd_fu_test');
check(countFollowups('rd_fu_test', 1) === 0, '删除占卜后追问记录级联清除');

/**
 * 【10】账号与会话：走真实的 Hono 路由，不经过网络端口。
 * app.request() 直接把请求喂给 handler，Set-Cookie、401、409 这些
 * 带 HTTP 语义的行为都能验证到，比只测函数更接近线上。
 */
console.log('\n【10】用户画像进入 prompt');
const { buildProfileBlock } = await import('../prompts/profile');
const { buildUserPrompt, PROMPT_VERSION } = await import('../prompts/interpret');

check(PROMPT_VERSION === 'v2', 'prompt 版本随画像块升到 v2', PROMPT_VERSION);
check(buildProfileBlock(null) === '', '没有画像时生成空串，不占 token');
check(buildProfileBlock({ tone: 'gentle' }) === '', '默认语气不算「填过画像」');

const blockA = buildProfileBlock({
  preferredName: '小满',
  zodiac: '天蝎座',
  tone: 'direct',
  focusAreas: ['relationship', 'career'],
  background: '在上海做视觉设计，去年换过一次工作。',
});
check(blockA.includes('称呼：小满'), '画像块写明称呼');
check(blockA.includes('感情关系') && blockA.includes('工作与事业的走向'), '关注方向翻成中文');
check(blockA.includes('不要把背景当做') || blockA.includes('不要把背景当成'), '背景被标为参照而非前提');

const baseInput = { question: '该不该主动联系他', spread: three, drawn: drawn1, history: [] };
const promptA = buildUserPrompt({ ...baseInput, profile: { preferredName: '小满' } });
const promptB = buildUserPrompt({ ...baseInput, profile: { preferredName: '阿枝' } });
check(promptA.startsWith('【关于提问的人】'), '画像块排在 prompt 最前面');
check(promptA.includes('小满') && !promptA.includes('阿枝'), 'A 的 prompt 只有 A 的称呼');
check(promptB.includes('阿枝') && !promptB.includes('小满'), 'B 的 prompt 只有 B 的称呼');
check(!buildUserPrompt(baseInput).includes('【关于提问的人】'), '没填画像时不插空块');

console.log('\n【11】账号、会话与越权');
const { auth } = await import('../routes/auth');

function cookieOf(res: Response): string {
  const raw = res.headers.get('set-cookie') ?? '';
  return raw.split(';')[0] ?? '';
}

const password = 'smoke-pass-9527';

const reg = await auth.request('/register', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'smoke_user', password }),
});
const regBody = (await reg.json()) as {
  user: { id: string; preferredName: string | null };
  adoptedReadings: number;
  isAdmin: boolean;
};
check(reg.status === 201, '注册返回 201', reg.status);
check(Boolean(regBody.user), '注册直接返回用户对象');
check(regBody.isAdmin, '首个账号自动成为管理员');
check(regBody.adoptedReadings === 2, '首个账号继承了单机时代的 2 条占卜', regBody.adoptedReadings);
check(
  regBody.user.preferredName === 'smoke_user',
  '继承历史数据时没把刚设的称呼覆盖成 null',
  regBody.user.preferredName,
);

const cookieA = cookieOf(reg);
check(cookieA.startsWith('purr_session='), '注册下发了会话 cookie', cookieA.slice(0, 24));

// 库里存的是 token 的哈希，不是 token 本身
const token = cookieA.slice('purr_session='.length);
const sessRow = db.prepare('SELECT token_hash FROM sessions WHERE user_id = ?').get(
  (regBody.user as { id: string }).id,
) as { token_hash: string } | undefined;
check(Boolean(sessRow) && sessRow!.token_hash !== token, '会话表只存 token 的哈希');

const noCookie = await auth.request('/me');
check(noCookie.status === 401, '无 cookie 访问 /me 得 401', noCookie.status);

const me = await auth.request('/me', { headers: { cookie: cookieA } });
check(me.status === 200, '带 cookie 访问 /me 正常', me.status);

const legacyGone = db.prepare('SELECT id FROM users WHERE id = ?').get('local');
check(!legacyGone, '迁移完成后 local 占位行已清除');

const dup = await auth.request('/register', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'smoke_user', password }),
});
check(dup.status === 409, '重复用户名被拒（409）', dup.status);

const badPass = await auth.request('/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'smoke_user', password: 'wrong-pass-000' }),
});
check(badPass.status === 401, '错误密码登录失败（401）', badPass.status);

const regB = await auth.request('/register', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'smoke_user_b', password: 'another-pass-1234' }),
});
const regBBody = (await regB.json()) as { user: { id: string }; isAdmin: boolean; adoptedReadings: number };
const cookieB = cookieOf(regB);
check(regB.status === 201 && !regBBody.isAdmin, '第二个账号不是管理员');
check(regBBody.adoptedReadings === 0, '第二个账号不继承任何历史数据');
check(cookieB !== cookieA, '两个账号拿到的是不同会话');

const meB = await auth.request('/me', { headers: { cookie: cookieB } });
const meBBody = (await meB.json()) as { user: { id: string; username: string } };
check(meBBody.user.id !== (regBody.user as { id: string }).id, 'B 的会话解析出的是 B 自己');
check(meBBody.user.username === 'smoke_user_b', 'B 的会话不串到 A', meBBody.user.username);

const bReadings = db
  .prepare('SELECT COUNT(*) c FROM readings WHERE user_id = ?')
  .get(meBBody.user.id) as { c: number };
check(Number(bReadings.c) === 0, 'B 名下没有 A 的占卜（隔离生效）', bReadings.c);

const logout = await auth.request('/logout', { method: 'POST', headers: { cookie: cookieA } });
check(logout.status === 200, '退出登录返回 200');
const meAfter = await auth.request('/me', { headers: { cookie: cookieA } });
check(meAfter.status === 401, '退出后原 cookie 立即失效', meAfter.status);

console.log('\n【12】上下文预算与折叠');
const { estimateTokens, clip, digestFollowups } = await import('../lib/context');
const { planReplay, addFollowup, clearDigest } = await import('../lib/followups');
const { buildContextMessage } = await import('../agent/chat');

check(estimateTokens('') === 0, '空串占用 0 token');
const tokSample = estimateTokens('塔罗是镜子不是判决书。');
check(tokSample >= 8 && tokSample <= 20, '十一个汉字的估算落在合理区间', tokSample);
check(
  estimateTokens('a'.repeat(100)) / 100 < tokSample / 11,
  '单个英文字符比单个汉字便宜',
);

const longText = '第一句话说完了。第二句话也说完了。第三句话还没说完就到这';
check(clip(longText, 12).endsWith('…'), '截断带省略号', clip(longText, 12));
check(clip(longText, 12).includes('。'), '截断落在句号上，不把句子切断');
check(!clip('短句', 10).includes('…'), '没超长就不动');

const turns = Array.from({ length: 20 }, (_, i) => [
  { role: 'user' as const, content: `第 ${i + 1} 轮的问题，我想知道这件事该怎么办才好` },
  { role: 'assistant' as const, content: `第 ${i + 1} 轮的回答。牌面显示现在还不到动的时候，再等等看。` },
]).flat();
const digest = digestFollowups(turns, { maxChars: 400 });
check(digest.length > 0, '折叠摘要非空');
check(digest.includes('已经省略'), '超出预算时标注省略了多少轮', digest.split('\n')[0]);
check(digest.includes('第 20 轮的问题'), '越近的轮次越优先保留');
check(!digest.includes('第 1 轮的问题'), '最早被挤掉的是最远那轮');
check(digestFollowups(turns, { maxChars: 1600 }).length > digest.length, '预算越大摘要越长');

// 冷启动重放：最近 8 条保留原文，更早的折叠
const uidC = 'smoke_insight_user';
db.prepare('INSERT INTO users (id, created_at, updated_at) VALUES (?, ?, ?)').run(uidC, ts, ts);
db.prepare(
  `INSERT INTO readings (id, user_id, spread_id, question, seed, cards, created_at)
   VALUES (?, ?, ?, ?, ?, ?, ?)`,
).run('rd_replay', uidC, 'three', '重放测试', 1, JSON.stringify(drawn1), ts);
clearDigest('rd_replay', 1);
for (let i = 0; i < 12; i++) {
  addFollowup(`rp_u${i}`, 'rd_replay', uidC, 1, 'user', `第 ${i + 1} 问：这件事我到底该不该主动一点`);
  addFollowup(`rp_a${i}`, 'rd_replay', uidC, 1, 'assistant', `第 ${i + 1} 答：牌面偏静，先别急着开口，等对方先动。`);
}
const plan = planReplay('rd_replay', 1, { keepRaw: 8, maxDigestChars: 400 });
check(plan.messages.length === 8, '最近 8 条保留原文', plan.messages.length);
check(plan.folded === 16, '更早的 16 条被折叠', plan.folded);
check(Boolean(plan.digest?.includes('第 1 问')), '摘要里留住了最早那一问');

// 缓存：改掉被折叠的原文，若摘要没变说明用的是缓存
db.prepare('UPDATE followups SET content = ? WHERE id = ?').run('被改过的内容', 'rp_u0');
check(
  planReplay('rd_replay', 1, { keepRaw: 8 }).digest === plan.digest,
  '同一区间复用缓存摘要，不重算',
);

// 凯尔特十字的追问上下文不许超预算
const celticPayload = {
  overall: {
    headline: '静水深流',
    summary: '这是一段很长的整体解读。'.repeat(40),
    energy: 'stable' as const,
  },
  per_card: Array.from({ length: 11 }, (_, i) => ({
    index: i,
    position: `位置${i}`,
    card: `牌${i}`,
    reversed: i % 2 === 0,
    reading: '这张牌说的事情很长很长。'.repeat(30),
    link: '与前一张呼应。',
  })),
  continuity: null,
  advice: ['先别急', '把话说明白', '给自己一周', '记得吃饭'],
  caution: '注意事项也写得很长。'.repeat(20),
  keywords: ['测试'],
  memory: { line: '这是一次测试占卜', tags: ['测试'] },
};
const bigCtx = buildContextMessage({
  question: '现在该不该动',
  spreadName: '凯尔特十字',
  cards: drawCards(celtic, 888),
  payload: celticPayload as never,
});
check(bigCtx.length <= 1800, '十一张牌的追问上下文不超 1800 字', bigCtx.length);
check(bigCtx.includes('留意：'), '超预算时仍然保留建议与留意');
check(!bigCtx.includes('很长很长。很长很长。'), '逐牌解读被裁到预算内');

console.log('\n【13】画像洞察聚合');
const { normalizeTag, bucketOf, distributionOf, getUserInsights, focusDrift } = await import(
  '../lib/insights'
);

check(normalizeTag('  测试  ') === null, '噪声标签被丢掉');
check(normalizeTag('「感情」') === '感情', '去掉书名号与引号');
check(normalizeTag('') === null, '空标签返回 null');
check(normalizeTag('x'.repeat(40)) === null, '过长的句子不当标签');

check(bucketOf('前任')?.key === 'relationship', '「前任」归到感情');
check(bucketOf('跳槽')?.key === 'career', '「跳槽」归到工作');
check(bucketOf('睡眠')?.key === 'health', '「睡眠」归到身心');
check(bucketOf('完全无关的词') === null, '归不进去就返回 null，不硬塞');

const dist = distributionOf([
  ['感情', '恋爱', '前任'],
  ['感情', '工作'],
  ['工作', '跳槽'],
]);
const rel = dist.find((d) => d.key === 'relationship');
const car = dist.find((d) => d.key === 'career');
check(rel?.count === 2, '同一场里的三个近义词只记一次', rel?.count);
check(car?.count === 2, '工作方向计数正确', car?.count);
check(Math.abs((rel?.share ?? 0) - 2 / 3) < 0.001, '占比按有标签的记录数算', rel?.share);

// 真实查库：插几条带标签的记录
const insightRows: [string, string[], string[]][] = [
  ['rd_i1', ['前任', '复合'], ['感情', '纠结']],
  ['rd_i2', ['异地'], ['感情']],
  ['rd_i3', ['跳槽', '面试'], ['工作']],
  ['rd_i4', ['测试'], ['测试']],
  ['rd_i5', [], []],
];
for (const [rid, kw, tg] of insightRows) {
  db.prepare(
    `INSERT INTO readings (id, user_id, spread_id, question, seed, cards, keywords, tags, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    rid,
    uidC,
    'three',
    '这是第几问',
    7,
    JSON.stringify(drawn1),
    JSON.stringify(kw),
    JSON.stringify(tg),
    ts,
  );
}
const ins = getUserInsights(uidC);
check(ins.totalReadings === 6, '统计到全部 6 条记录', ins.totalReadings);
check(ins.analyzed === 3, '只有带有效标签的 3 条进入画像', ins.analyzed);
const insRel = ins.themes.find((t) => t.key === 'relationship');
check(insRel?.count === 2, '感情方向命中 2 次', insRel?.count);
check(!ins.keywords.some((k) => k.word === '测试'), '噪声词没进关键词榜');
check(ins.recent.length === 5, '最近记录最多返回 5 条');
check(ins.activeDays === 1, '同一天的记录只算一天', ins.activeDays);

const driftOut = focusDrift(['health'], ins.themes);
check(driftOut.declaredButQuiet.includes('health'), '勾了身心但没问过，能被识别');
check(driftOut.quietButLoud.includes('relationship'), '问得多但没勾，能被识别');
check(focusDrift(['relationship'], ins.themes).quietButLoud.length === 0, '勾对了就不提示');

console.log('\n【14】洞察接口');
const { users } = await import('../routes/users');
const insRes = await users.request('/me/insights', { headers: { cookie: cookieB } });
check(insRes.status === 200, '洞察接口登录后可用', insRes.status);
const insBody = (await insRes.json()) as {
  insights: { totalReadings: number };
  buckets: unknown[];
  drift: unknown;
};
check(Array.isArray(insBody.buckets) && insBody.buckets.length === 5, '返回五个固定方向');
check(insBody.insights.totalReadings === 0, 'B 自己名下没有记录', insBody.insights.totalReadings);

db.close();
for (const suffix of ['', '-wal', '-shm']) {
  rmSync(testDb + suffix, { force: true });
}

console.log(
  failed === 0
    ? '\n全部通过（临时库已清理）\n'
    : `\n${failed} 项失败\n`,
);
if (failed > 0) process.exit(1);
