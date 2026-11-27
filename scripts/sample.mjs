/**
 * 在浏览器里量色：读图片边缘/中心的主色，用于把插画的纸色对齐到页面纸色。
 * 用法：node scripts/sample.mjs <图片路径> [采样点 x,y ...]
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const [imgPath, ...pts] = process.argv.slice(2);
const ROOT = resolve(process.cwd());
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9600 + Math.floor(Math.random() * 200);
const HPORT = 8899;
const PROFILE = join(tmpdir(), `meowcana-sample-${Date.now()}`);

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.html': 'text/html' };
const server = createServer((req, res) => {
  const p = decodeURIComponent(req.url.split('?')[0]);
  try {
    const buf = readFileSync(join(ROOT, p));
    res.writeHead(200, { 'Content-Type': MIME[extname(p).toLowerCase()] ?? 'application/octet-stream' });
    res.end(buf);
  } catch { res.writeHead(404); res.end('no'); }
});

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
      const { resolve: ok, reject } = pending.get(m.id); pending.delete(m.id);
      m.error ? reject(new Error(JSON.stringify(m.error))) : ok(m.result);
    }
  });
  return (method, params = {}) => new Promise((ok, no) => {
    const i = ++id; pending.set(i, { resolve: ok, reject: no });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
}

await new Promise((r) => server.listen(HPORT, '127.0.0.1', r));
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-first-run',
  `--remote-debugging-port=${PORT}`, '--window-size=400,400',
  '--user-data-dir=' + PROFILE, 'about:blank',
], { stdio: 'ignore' });

try {
  await wait();
  const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.addEventListener('open', ok); ws.addEventListener('error', no); });
  const send = cdp(ws);
  await send('Runtime.enable');
  await send('Page.navigate', { url: `http://127.0.0.1:${HPORT}/index.html` });
  await sleep(600);

  const url = '/' + imgPath.replace(/\\/g, '/').replace(/^\.?\//, '');
  const el = JSON.stringify(pts.map((s) => s.split(',').map(Number)));
  const expr = `(async () => {
    const img = new Image(); img.src = ${JSON.stringify(url)}; await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const W = c.width, H = c.height;
    const at = (x, y) => { const d = g.getImageData(x, y, 1, 1).data; return [d[0], d[1], d[2]]; };
    const req = ${el};
    const res = { size: [W, H] };
    res.corners = {
      lt: at(4, 4), rt: at(W - 5, 4), lb: at(4, H - 5), rb: at(W - 5, H - 5),
    };
    // 左边缘竖直取样的平均，代表"这块画纸的纸色"
    let acc = [0, 0, 0], n = 0;
    for (let y = 40; y < H - 40; y += 17) { for (const x of [4, 8, 12]) { const p = at(x, y); acc[0] += p[0]; acc[1] += p[1]; acc[2] += p[2]; n++; } }
    res.leftEdgeAvg = acc.map(v => Math.round(v / n));
    res.points = req.map(([x, y]) => ({ at: [x, y], rgb: at(x, y) }));
    return JSON.stringify(res, null, 1);
  })()`;

  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300));
  console.log(r.result.value);
  ws.close();
} finally {
  chrome.kill();
  server.close();
}
