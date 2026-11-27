/**
 * 打开页面、执行一段 JS、再截图。
 *   node scripts/shot-action.mjs <url> <输出> <expr> [宽] [首屏等待] [操作后等待]
 *
 * 用来验证需要交互才出现的界面（比如点「开始占卜」后的牌堆）。
 */
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';

const [url, out, expr, widthArg = '1200', waitArg = '2500', afterArg = '3000'] = process.argv.slice(2);
if (!url || !out || !expr) {
  console.error('用法: node scripts/shot-action.mjs <url> <输出> <expr> [宽] [等待] [操作后等待]');
  process.exit(1);
}

const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
// 每次新端口 + 一次性 profile，避免被残留实例接管而拍到旧画面
const PORT = 9800 + Math.floor(Math.random() * 400);
const PROFILE = join(tmpdir(), `meowcana-shot-act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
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

  const targetRes = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(url)}`, {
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
  await send('Runtime.enable');
  // 复用 profile 会命中磁盘缓存，改了样式却拍出旧图
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });

  await sleep(Number(waitArg));

  const res = await send('Runtime.evaluate', {
    expression: expr,
    awaitPromise: true,
    returnByValue: true,
  });
  if (res.exceptionDetails) {
    console.error('脚本异常:', JSON.stringify(res.exceptionDetails.exception?.description ?? res.exceptionDetails));
  } else if (res.result?.value !== undefined) {
    console.log('执行结果:', JSON.stringify(res.result.value));
  }

  await sleep(Number(afterArg));

  // body 背景是 fixed，只按视口高度铺；先拉满视口再拍，避免整页底部出现硬切色带
  const { result: metrics } = await send('Runtime.evaluate', {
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
    await sleep(400);
  }

  const { data } = await send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: true,
  });

  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, Buffer.from(data, 'base64'));
  console.log(`saved: ${out}`);
  ws.close();
} finally {
  chrome.kill();
  try {
    rmSync(PROFILE, { recursive: true, force: true });
  } catch {
    /* 被占用就交给系统临时目录清理 */
  }
}
