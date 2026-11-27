/**
 * 用浏览器 Canvas 处理水彩猫：
 *   node scripts/process-cat.mjs <源图> <输出图> [输出边长]
 *
 * 做三件事：抹掉右下角生成水印、白场校正、缩放导出 PNG。
 */
import { spawn } from 'node:child_process';
import { writeFileSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';

const [srcArg, outArg, sizeArg = '512'] = process.argv.slice(2);
if (!srcArg || !outArg) {
  console.error('用法: node scripts/process-cat.mjs <源图> <输出图> [输出边长]');
  process.exit(1);
}

const ROOT = resolve(process.cwd());
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const HHOST = '127.0.0.1';
const HPORT = 8811;
const DEBUG_PORT = 9334;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.js': 'text/javascript',
};

const server = createServer((req, res) => {
  const path = decodeURIComponent(req.url.split('?')[0]);
  const file = join(ROOT, path);
  try {
    const buf = readFileSync(file);
    res.writeHead(200, {
      'Content-Type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    });
    res.end(buf);
  } catch {
    res.writeHead(404);
    res.end('not found');
  }
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForDevTools() {
  for (let i = 0; i < 60; i++) {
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
  `--remote-debugging-port=${DEBUG_PORT}`,
  '--window-size=1200,1200',
  '--user-data-dir=' + join(ROOT, '.tmp-chrome-profile2'),
  'about:blank',
], { stdio: 'ignore' });

try {
  await waitForDevTools();

  const pageUrl = `http://${HHOST}:${HPORT}/scripts/_cat-process.html?t=${Date.now()}`;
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

  const srcUrl = '/' + srcArg.replace(/\\/g, '/').replace(/^\.?\//, '').replace(/^D:\/taluo\//i, '');
  const expr = `window.__run(${JSON.stringify(srcUrl)}, ${Number(sizeArg)})`;
  const res = await send('Runtime.evaluate', {
    expression: expr,
    awaitPromise: true,
    returnByValue: true,
  });

  if (res.exceptionDetails) {
    throw new Error(JSON.stringify(res.exceptionDetails, null, 2));
  }

  const info = await send('Runtime.evaluate', {
    expression: 'JSON.stringify(window.__info)',
    returnByValue: true,
  });
  const out = await send('Runtime.evaluate', {
    expression: 'window.__out',
    returnByValue: true,
  });

  const dataUrl = out.result?.value;
  if (!dataUrl || !dataUrl.startsWith('data:image/png;base64,')) {
    throw new Error('未取到图像数据');
  }

  writeFileSync(outArg, Buffer.from(dataUrl.split(',')[1], 'base64'));
  console.log('info:', info.result?.value);
  console.log(`saved: ${outArg}`);
  ws.close();
} finally {
  chrome.kill();
  server.close();
}
