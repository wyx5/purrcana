const fs = require('fs');
const path = require('path');

const inputDir = path.join(__dirname, '..', 'public', 'cards-png');
const outputDir = path.join(__dirname, '..', 'public', 'cards-svg');

if (!fs.existsSync(outputDir)) {
  fs.mkdirSync(outputDir, { recursive: true });
}

const files = fs.readdirSync(inputDir).filter(f => f.endsWith('.png'));
console.log(`找到 ${files.length} 个 PNG 文件`);

let count = 0;
for (const file of files) {
  const pngPath = path.join(inputDir, file);
  const baseName = path.basename(file, '.png');
  const svgPath = path.join(outputDir, baseName + '.svg');
  
  const pngBuffer = fs.readFileSync(pngPath);
  const base64 = pngBuffer.toString('base64');
  
  // 获取图片尺寸
  const sizeOf = (() => {
    // 简单的 PNG 头部解析获取宽高
    const width = pngBuffer.readUInt32BE(16);
    const height = pngBuffer.readUInt32BE(20);
    return { width, height };
  })();
  
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${sizeOf.width}" height="${sizeOf.height}" viewBox="0 0 ${sizeOf.width} ${sizeOf.height}">
  <image href="data:image/png;base64,${base64}" width="${sizeOf.width}" height="${sizeOf.height}"/>
</svg>`;
  
  fs.writeFileSync(svgPath, svg);
  count++;
  
  if (count % 10 === 0) {
    console.log(`已转换 ${count}/${files.length}`);
  }
}

console.log(`转换完成！共 ${count} 个 SVG 文件，输出到 ${outputDir}`);
