/**
 * 用浏览器 Canvas 处理水彩插画：
 *   node scripts/process-art.mjs <源图> <输出图> [输出边长] [裁边比例]
 *   例：node scripts/process-art.mjs public/art/hero-scene.png public/art/hero.png 900 0.04
 *
 * 做三件事：裁掉四边（去右下角水印）、把伪透明棋盘格抹成纯白、缩放导出。
 */
import { spawn } from 'node:child_process';
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';

const [srcArg, outArg, sizeArg = '900', cropArg = '0.04', alphaArg = '1', paperArg = '244'] = process.argv.slice(2);
if (!srcArg || !outArg) {
  console.error('用法: node scripts/process-art.mjs <源图> <输出图> [边长] [裁边] [镂空 1|0] [纸白阈值]');
  process.exit(1);
}

const ROOT = resolve(process.cwd());
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const HHOST = '127.0.0.1';
const HPORT = 8813;
const DEBUG_PORT = 9470 + Math.floor(Math.random() * 200);
const PROFILE = join(tmpdir(), `meowcana-art-${Date.now()}`);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

const server = createServer((req, res) => {
  const path = decodeURIComponent(req.url.split('?')[0]);
  try {
    const buf = readFileSync(join(ROOT, path));
    res.writeHead(200, {
      'Content-Type': MIME[extname(path).toLowerCase()] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(buf);
  } catch {
    res.writeHead(404);
    res.end('not found');
  }
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForDevTools() {
  for (let i = 0; i < 80; i++) {
    try {
      const res = await fetch(`http://${HHOST}:${DEBUG_PORT}/json/version`);
      if (res.ok) return res.json();
    } catch {
      /* 尚未就绪 */
    }
    await sleep(120);
  }
  throw new Error('Chrome DevTools 未就绪');
}

function cdp(ws) {
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve: ok, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : ok(msg.result);
    }
  });
  return (method, params = {}) =>
    new Promise((ok, reject) => {
      const msgId = ++id;
      pending.set(msgId, { resolve: ok, reject });
      ws.send(JSON.stringify({ id: msgId, method, params }));
    });
}

await new Promise((r) => server.listen(HPORT, HHOST, r));

const chrome = spawn(CHROME, [
  '--headless=new',
  '--disable-gpu',
  '--no-first-run',
  `--remote-debugging-port=${DEBUG_PORT}`,
  '--window-size=1200,1200',
  '--user-data-dir=' + PROFILE,
  'about:blank',
], { stdio: 'ignore' });

try {
  await waitForDevTools();

  const pageUrl = `http://${HHOST}:${HPORT}/scripts/_art-process.html?t=${Date.now()}`;
  const targetRes = await fetch(
    `http://${HHOST}:${DEBUG_PORT}/json/new?${encodeURIComponent(pageUrl)}`,
    { method: 'PUT' },
  );
  const target = await targetRes.json();

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, reject) => {
    ws.addEventListener('open', ok);
    ws.addEventListener('error', reject);
  });

  const send = cdp(ws);
  await send('Runtime.enable');
  await sleep(700);

  const srcUrl = '/' + srcArg.replace(/\\/g, '/').replace(/^\.?\//, '');
  const outExt = extname(outArg).toLowerCase();
  const outType = outExt === '.jpg' || outExt === '.jpeg' ? 'image/jpeg' : 'image/png';
  const res = await send('Runtime.evaluate', {
    expression: `window.__run(${JSON.stringify(srcUrl)}, ${JSON.stringify(sizeArg)}, ${Number(cropArg)}, ${alphaArg !== '0'}, ${Number(paperArg)}, ${JSON.stringify(outType)})`,
    awaitPromise: true,
    returnByValue: true,
  });
  if (res.exceptionDetails) throw new Error(JSON.stringify(res.exceptionDetails, null, 2));

  const info = await send('Runtime.evaluate', {
    expression: 'JSON.stringify(window.__info)',
    returnByValue: true,
  });
  const out = await send('Runtime.evaluate', { expression: 'window.__out', returnByValue: true });

  const dataUrl = out.result?.value;
  if (!/^data:image\/(png|jpeg);base64,/.test(dataUrl ?? '')) throw new Error('未取到图像数据');

  mkdirSync(dirname(outArg), { recursive: true });
  writeFileSync(outArg, Buffer.from(dataUrl.split(',')[1], 'base64'));
  console.log('info:', info.result?.value);
  console.log(`saved: ${outArg}`);
  ws.close();
} finally {
  chrome.kill();
  server.close();
}
