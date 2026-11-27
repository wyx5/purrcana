/**
 * 把 public 下的大图转成 WebP（无损区域靠质量参数控制）。
 *   node scripts/towebp.mjs <源文件> <输出文件> [质量 0-1]
 *
 * 这里不用 sharp：机器上装不了原生模块，直接用 Chrome 的 canvas 编码。
 * 源文件按 public/ 下的路径给，脚本会临时起一个静态服务把它发出去。
 */
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';

const [srcArg, outArg, qualityArg = '0.85'] = process.argv.slice(2);
if (!srcArg || !outArg) {
  console.error('用法: node scripts/towebp.mjs <源文件> <输出文件> [质量]');
  process.exit(1);
}

const srcPath = resolve(srcArg);
const outPath = resolve(outArg);
const quality = Math.min(Math.max(Number(qualityArg), 0.1), 1);
const ext = srcPath.split('.').pop()?.toLowerCase() ?? '';
const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';

// 临时静态服务：只发这一张图
const server = createServer((req, res) => {
  if (req.url?.startsWith('/img')) {
    res.writeHead(200, { 'content-type': mime });
    res.end(readFileSync(srcPath));
  } else {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><meta charset="utf-8"><body style="margin:0"></body>');
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9500 + Math.floor(Math.random() * 300);
const PROFILE = join(tmpdir(), `purrcana-webp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);

const chrome = spawn(CHROME, [
  '--headless=new',
  '--disable-gpu',
  '--no-first-run',
  '--no-default-browser-check',
  `--remote-debugging-port=${PORT}`,
  '--user-data-dir=' + PROFILE,
  'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForDevTools() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (res.ok) return;
    } catch {
      /* 等 */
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
      const { ok, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : ok(msg.result);
    }
  });
  return (method, params = {}) =>
    new Promise((ok, reject) => {
      const msgId = ++id;
      pending.set(msgId, { ok, reject });
      ws.send(JSON.stringify({ id: msgId, method, params }));
    });
}

try {
  await waitForDevTools();
  const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, reject) => {
    ws.addEventListener('open', ok);
    ws.addEventListener('error', reject);
  });

  const send = cdp(ws);
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/` });
  await sleep(600);

  const { result } = await send('Runtime.evaluate', {
    expression: `(async () => {
      const img = new Image();
      img.src = '/img';
      await img.decode();
      const cv = document.createElement('canvas');
      cv.width = img.naturalWidth;
      cv.height = img.naturalHeight;
      cv.getContext('2d').drawImage(img, 0, 0);
      const url = cv.toDataURL('image/webp', ${quality});
      return JSON.stringify({ w: cv.width, h: cv.height, url });
    })()`,
    awaitPromise: true,
    returnByValue: true,
  });

  const data = JSON.parse(result.value);
  if (!data.url?.startsWith('data:image/webp')) throw new Error('编码失败：' + String(data.url).slice(0, 40));

  const buf = Buffer.from(data.url.split(',')[1], 'base64');
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, buf);
  console.log(`saved: ${outArg}  ${data.w}x${data.h}  ${(buf.length / 1024).toFixed(0)} KB`);
  ws.close();
} finally {
  chrome.kill();
  server.close();
  try {
    rmSync(PROFILE, { recursive: true, force: true });
  } catch {
    /* 留给系统清理 */
  }
}
