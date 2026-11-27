import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { readings } from './routes/readings';
import { threads } from './routes/threads';
import { users } from './routes/users';
import { settings } from './routes/settings';
import { getUsageToday } from './lib/cost';
import { currentUserId } from './lib/user';
import { getLlmConfig, isMockMode } from './lib/llm';
import { listSpreads } from './lib/draw';
import { dbFile, migration } from './db/client';
import { loreStats, syncLore } from './lib/lore';

// 语料在 server/lore/*.md，启动即重建索引。语料写坏了直接抛错，不要带着坏语料跑起来
const lore = syncLore();

const app = new Hono();

app.use(
  '/api/*',
  cors({
    origin: ['http://localhost:5173', 'http://127.0.0.1:5173'],
    allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  }),
);

app.get('/api/health', (c) => {
  const cfg = getLlmConfig();
  const mock = isMockMode();
  return c.json({
    ok: true,
    mock,
    engine: mock
      ? 'pipeline（无 key，强制 mock）'
      : process.env.INTERPRET_ENGINE === 'agent'
        ? 'agent'
        : 'pipeline',
    model: cfg.model,
    llm: { configured: Boolean(cfg.apiKey), keySource: cfg.keySource },
    db: dbFile,
    schemaVersion: migration.version,
    lore: loreStats(),
  });
});

app.get('/api/spreads', (c) => c.json({ items: listSpreads() }));
app.get('/api/usage/today', (c) => c.json(getUsageToday(currentUserId(c))));

app.route('/api/readings', readings);
app.route('/api/threads', threads);
app.route('/api/users', users);
app.route('/api/settings', settings);

app.notFound((c) => c.json({ error: 'Not Found', path: c.req.path }, 404));

app.onError((err, c) => {
  console.error('[server error]', err);
  return c.json({ error: err.message ?? '内部错误' }, 500);
});

const port = Number(process.env.PORT ?? 8787);

serve({ fetch: app.fetch, port }, () => {
  const cfg = getLlmConfig();
  const keyNote =
    cfg.keySource === 'settings'
      ? '（来自设置页）'
      : cfg.keySource === 'env'
        ? '（来自环境变量）'
        : ' ⚠️ 未配置，界面里填一下即可';

  console.log(`\n  🐾 Purrcana server  →  http://localhost:${port}`);
  console.log(`     数据库: ${dbFile}  (schema v${migration.version})`);
  console.log(
    `     语料: ${lore.chunks} 段（其中牌读法 ${lore.cards} 段，覆盖 ${lore.cards} 张牌）`,
  );
  console.log(`     模型: ${cfg.model}${isMockMode() ? '  · MOCK 模式' : ''}`);
  console.log(`     API Key: ${cfg.apiKey ? '已配置' : '未配置'}${keyNote}\n`);
});
