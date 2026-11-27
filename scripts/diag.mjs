/**
 * 诊断：输出首屏各元素的盒模型与计算样式。
 * 用法：node scripts/diag.mjs <url> <选择器...>
 */
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [url, ...sels] = process.argv.slice(2);
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9500 + Math.floor(Math.random() * 300);
const PROFILE = join(tmpdir(), `meowcana-diag-${Date.now()}`);
const WIDTH = Number(process.env.W ?? 1280);

const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars',
  `--remote-debugging-port=${PORT}`, `--window-size=${WIDTH},900`,
  '--user-data-dir=' + PROFILE, 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function wait() {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (r.ok) return; } catch {}
    await sleep(120);
  }
  throw new Error('devtools 未就绪');
}

function cdp(ws) {
  let id = 0; const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { resolve, reject } = pending.get(m.id); pending.delete(m.id);
      m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
    }
  });
  return (method, params = {}) => new Promise((ok, no) => {
    const i = ++id; pending.set(i, { resolve: ok, reject: no });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
}

try {
  await wait();
  const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.addEventListener('open', ok); ws.addEventListener('error', no); });
  const send = cdp(ws);
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url });
  await sleep(2800);

  const expr = `(() => {
    const out = [];
    const sels = ${JSON.stringify(sels)};
    for (const s of sels) {
      const el = document.querySelector(s);
      if (!el) { out.push({ sel: s, missing: true }); continue; }
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      out.push({
        sel: s,
        box: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
        position: cs.position, display: cs.display, zIndex: cs.zIndex,
        opacity: cs.opacity, visibility: cs.visibility, color: cs.color,
        overflow: cs.overflow, transform: cs.transform.slice(0, 40),
        text: (el.textContent || '').trim().slice(0, 30),
      });
    }
    return JSON.stringify({
      vw: innerWidth, vh: innerHeight,
      docW: document.documentElement.scrollWidth,
      docH: document.documentElement.scrollHeight,
      out,
    });
  })()`;

  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
  const data = JSON.parse(r.result.value);
  console.log('viewport', data.vw, 'x', data.vh, ' doc', data.docW, 'x', data.docH);
  for (const o of data.out) console.log(JSON.stringify(o));
  ws.close();
} finally {
  chrome.kill();
}
