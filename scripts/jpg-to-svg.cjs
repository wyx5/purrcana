/**
 * 将高清 JPG 转换为 SVG（嵌入 base64）
 * 运行: node scripts/jpg-to-svg.cjs
 */
const fs = require('fs');
const path = require('path');

const inputDir = path.join(__dirname, '..', 'public', 'cards-hd');
const outputDir = path.join(__dirname, '..', 'public', 'cards-svg');

if (!fs.existsSync(outputDir)) {
  fs.mkdirSync(outputDir, { recursive: true });
}

const files = fs.readdirSync(inputDir).filter(f => f.endsWith('.jpg'));
console.log(`找到 ${files.length} 个 JPG 文件`);

let count = 0;
for (const file of files) {
  const jpgPath = path.join(inputDir, file);
  const baseName = path.basename(file, '.jpg');
  const svgPath = path.join(outputDir, baseName + '.svg');
  
  const buffer = fs.readFileSync(jpgPath);
  const base64 = buffer.toString('base64');
  
  // JPG 头部解析宽高：SOF0 标记在第 5-8 字节
  // JPG 格式: FF D8 FF ... SOF0(FF C0) length(2bytes) precision(1byte) height(2bytes) width(2bytes)
  let width = 0, height = 0;
  let offset = 2; // 跳过 FF D8
  while (offset < buffer.length - 9) {
    if (buffer[offset] === 0xFF && buffer[offset + 1] === 0xC0) {
      // SOF0 marker
      height = buffer.readUInt16BE(offset + 5);
      width = buffer.readUInt16BE(offset + 7);
      break;
    }
    offset++;
  }
  
  if (width === 0 || height === 0) {
    console.log(`警告: 无法解析 ${file} 的尺寸，使用默认值`);
    width = 912;
    height = 1216;
  }
  
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <image href="data:image/jpeg;base64,${base64}" width="${width}" height="${height}"/>
</svg>`;
  
  fs.writeFileSync(svgPath, svg);
  count++;
  
  if (count % 10 === 0) {
    console.log(`已转换 ${count}/${files.length}`);
  }
}

console.log(`转换完成！共 ${count} 个 SVG 文件，输出到 ${outputDir}`);
