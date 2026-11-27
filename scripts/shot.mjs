/**
 * 用 Chrome DevTools Protocol 截图：等页面真正稳定后再拍，支持整页。
 * 用法：node scripts/shot.mjs <url> <输出文件> [宽] [等待毫秒]
 */
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';

const [url, out, widthArg = '1200', waitArg = '4500', modeArg = 'full', scrollArg = '0'] = process.argv.slice(2);
if (!url || !out) {
  console.error('用法: node scripts/shot.mjs <url> <输出文件> [宽] [等待毫秒]');
  process.exit(1);
}

const CHROME = process.env.CHROME_PATH
  ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
// 每次用新端口 + 一次性 profile：复用固定端口/目录时，新进程会把请求
// 转交给残留的旧实例，导致改了样式却拍到旧画面。
const PORT = 9400 + Math.floor(Math.random() * 400);
const PROFILE = join(tmpdir(), `meowcana-shot-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
const width = Number(widthArg);

const chrome = spawn(CHROME, [
  '--headless=new',
  '--disable-gpu',
  '--hide-scrollbars',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  `--remote-debugging-port=${PORT}`,
  `--window-size=${width},1200`,
  '--user-data-dir=' + PROFILE,
  'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForDevTools() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (res.ok) return res.json();
    } catch {
      /* 还没起来 */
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
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    }
  });
  return (method, params = {}) =>
    new Promise((resolve, reject) => {
      const msgId = ++id;
      pending.set(msgId, { resolve, reject });
      ws.send(JSON.stringify({ id: msgId, method, params }));
    });
}

try {
  await waitForDevTools();

  const targetRes = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, {
    method: 'PUT',
  });
  const target = await targetRes.json();

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });

  const send = cdp(ws);
  await send('Page.enable');
  // 复用 profile 会命中磁盘缓存，导致改了样式却拍出旧图，这里显式关掉
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });

  await send('Page.navigate', { url });

  await sleep(Number(waitArg));

  // body 背景是 background-attachment: fixed，只按视口高度铺。
  // 整页截图时先把视口拉到文档高度，否则渐变会在首屏底部硬切出一道色带。
  // 但首屏用了 100svh，拉高视口会把首屏一起拉长 —— 那种页面要用 viewport 模式。
  const full = modeArg !== 'viewport';
  if (full) {    const { result: metrics } = await send('Runtime.evaluate', {
      expression: 'Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)',
      returnByValue: true,
    });
    const fullHeight = Math.min(Math.max(Number(metrics?.value) || 0, 600), 12000);
    if (fullHeight > 900) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: fullHeight,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await sleep(500);
    }
  }

  // viewport 模式下可以再带一个滚动位置，用来拍长页面的中段
  if (!full && Number(scrollArg) > 0) {
    await send('Runtime.evaluate', {
      expression: `window.scrollTo(0, ${Number(scrollArg)})`,
      returnByValue: true,
    });
    await sleep(600);
  }

  const { data } = await send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: full,
  });

  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, Buffer.from(data, 'base64'));
  console.log(`saved: ${out}`);
  ws.close();
} finally {
  chrome.kill();
  // profile 是临时的，删掉避免残留锁文件
  try {
    rmSync(PROFILE, { recursive: true, force: true });
  } catch {
    /* 被占用就留给系统临时目录清理 */
  }
}
