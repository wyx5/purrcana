import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import { auth } from './routes/auth';
import { readings } from './routes/readings';
import { threads } from './routes/threads';
import { users } from './routes/users';
import { settings } from './routes/settings';
import { getUsageToday } from './lib/cost';
import { currentUserId } from './lib/user';
import { purgeExpiredSessions } from './lib/auth';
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

app.route('/api/auth', auth);
app.route('/api/readings', readings);
app.route('/api/threads', threads);
app.route('/api/users', users);
app.route('/api/settings', settings);

/**
 * 生产构建后由同一个进程托管前端。
 *
 * 没有 dist 时什么都不挂，保持纯 API 服务——开发时前端跑在 Vite 的 5173，
 * 通过代理访问这里，两条路互不干扰。构建过之后 8787 就能独立提供整站，
 * 单容器部署才成立，不需要另配 nginx。
 *
 * 顺序要紧：必须放在所有 /api 路由之后，否则通配中间件会先接走接口请求。
 */
const distDir = join(process.cwd(), 'dist');
const hasDist = existsSync(join(distDir, 'index.html'));

if (hasDist) {
  app.use('/*', serveStatic({ root: './dist' }));
  // SPA 回退：刷新 /history 这类前端路由时，服务器上没有同名文件，交回 index.html
  app.get('*', serveStatic({ root: './dist', path: 'index.html' }));
}

app.notFound((c) => c.json({ error: 'Not Found', path: c.req.path }, 404));

/**
 * 统一错误出口。
 * HTTPException 是「有意的拒绝」——401 未登录、403 无权限，
 * 状态码要原样透传给前端，不能让登录过期变成 500。
 */
app.onError((err, c) => {
  if (err instanceof HTTPException) {
    return c.json({ error: err.message }, err.status);
  }
  console.error('[server error]', err);
  return c.json({ error: err.message ?? '内部错误' }, 500);
});

const port = Number(process.env.PORT ?? 8787);

/** 本机在局域网里的 IPv4 地址，用来告诉手机该敲哪个地址 */
function lanAddresses(): string[] {
  const out: string[] = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const net of list ?? []) {
      if (net.family === 'IPv4' && !net.internal) out.push(net.address);
    }
  }
  return out;
}

// 监听 0.0.0.0：同一局域网内的手机、平板可以直接打开，不再只有本机能访问
serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, () => {
  const cfg = getLlmConfig();
  const purged = purgeExpiredSessions();
  const keyNote =
    cfg.keySource === 'settings'
      ? '（来自设置页）'
      : cfg.keySource === 'env'
        ? '（来自环境变量）'
        : ' ⚠️ 未配置，界面里填一下即可';

  console.log(`\n  🐾 Purrcana server  →  http://localhost:${port}`);
  for (const ip of lanAddresses()) {
    console.log(`     局域网访问  →  http://${ip}:${port}`);
  }
  console.log(`     数据库: ${dbFile}  (schema v${migration.version})`);
  console.log(
    `     语料: ${lore.chunks} 段（其中牌读法 ${lore.cards} 段，覆盖 ${lore.cards} 张牌）`,
  );
  console.log(`     模型: ${cfg.model}${isMockMode() ? '  · MOCK 模式' : ''}`);
  console.log(`     API Key: ${cfg.apiKey ? '已配置' : '未配置'}${keyNote}`);
  console.log(`     会话: 账号密码登录，30 天有效${purged ? `（启动清理过期会话 ${purged} 条）` : ''}\n`);
});
