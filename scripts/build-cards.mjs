#!/usr/bin/env node
/**
 * 把 picture/ 下的原始插画压成牌面素材。
 *
 * 只做三件事：等比缩放、居中裁成 2:3、编码成 WebP。
 * 不调色、不去水印、不加滤镜、不重绘 —— 画面内容一个字不动。
 *
 * 用法：node scripts/build-cards.mjs
 * 输出：public/cards/00.webp … 77.webp
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '..');
const SRC = path.join(ROOT, 'picture');
const OUT = path.join(ROOT, 'public', 'cards');

const TARGET_W = 600;
const TARGET_H = 900;
const QUALITY = 82;

function collectPngs(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectPngs(full));
    else if (/\.png$/i.test(entry.name)) out.push(full);
  }
  return out;
}

if (!fs.existsSync(SRC)) {
  console.error(`找不到素材目录：${SRC}`);
  process.exit(1);
}
fs.mkdirSync(OUT, { recursive: true });

const files = collectPngs(SRC).sort();
const seen = new Map();
const report = [];

for (const file of files) {
  const base = path.basename(file);
  const m = base.match(/^(\d{2})-/);
  if (!m) {
    console.warn(`跳过（文件名没有两位数编号）：${path.relative(ROOT, file)}`);
    continue;
  }
  const id = Number(m[1]);
  if (seen.has(id)) {
    console.error(`牌号重复 ${id}：${seen.get(id)} 与 ${base}`);
    process.exit(1);
  }
  seen.set(id, base);

  const meta = await sharp(file).metadata();
  const cropW = meta.width / meta.height > TARGET_W / TARGET_H;
  const keptRatio = cropW
    ? (meta.height * (TARGET_W / TARGET_H)) / meta.width
    : (meta.width * (TARGET_H / TARGET_W)) / meta.height;

  const dest = path.join(OUT, `${String(id).padStart(2, '0')}.webp`);
  const info = await sharp(file)
    .resize({ width: TARGET_W, height: TARGET_H, fit: 'cover', position: 'centre' })
    .webp({ quality: QUALITY, effort: 5 })
    .toFile(dest);

  report.push({
    id,
    file: base,
    from: `${meta.width}x${meta.height}`,
    kb: Math.round(info.size / 1024),
    kept: Math.round(keptRatio * 1000) / 10,
  });
}

report.sort((a, b) => a.id - b.id);
const missing = [];
for (let i = 0; i < 78; i++) if (!seen.has(i)) missing.push(i);

const totalKb = report.reduce((a, r) => a + r.kb, 0);
const sizes = report.map((r) => r.kb);
const trimmed = report.filter((r) => r.kept < 100);

console.log(`处理 ${report.length} 张 → ${path.relative(ROOT, OUT)}/`);
console.log(
  `体积 ${Math.min(...sizes)}–${Math.max(...sizes)} KB，单张均 ${Math.round(totalKb / report.length)} KB，合计 ${(totalKb / 1024).toFixed(2)} MB`,
);
console.log(`统一为 ${TARGET_W}×${TARGET_H}（2:3），WebP q${QUALITY}`);
if (trimmed.length) {
  console.log(`\n有裁切的 ${trimmed.length} 张（保留画面比例）：`);
  for (const r of trimmed) console.log(`  ${r.file}  ${r.from} → 保留 ${r.kept}%`);
} else {
  console.log('全部原比例即 2:3，无裁切。');
}
if (missing.length) {
  console.error(`\n缺牌号：${missing.join(', ')}`);
  process.exit(1);
}
console.log('牌号 00–77 齐全。');
