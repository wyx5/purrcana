/**
 * 生成修复页面 (只显示失败的 3 张牌)
 * 运行: node scripts/gen-fix-preview.cjs
 */
const fs = require('fs');
const path = require('path');

const tsContent = fs.readFileSync(path.join(__dirname, '..', 'src', 'data', 'tarotCards.ts'), 'utf8');
const prompts = [...tsContent.matchAll(/imagePrompt:\s*'([^']*)'/g)].map(m => m[1]);
const names = [...tsContent.matchAll(/nameEn:\s*'([^']*)'/g)].map(m => m[1]);

const cards = names.map((nameEn, i) => ({
  nameEn,
  prompt: prompts[i],
  fileName: nameEn.replace(/\s+/g, '-') + '.jpg'
}));

let template = fs.readFileSync(path.join(__dirname, 'fix-template.html'), 'utf8');
template = template.replace('${JSON.stringify(cards)}', JSON.stringify(cards));

fs.writeFileSync(path.join(__dirname, '..', 'public', 'cards-fix.html'), template, 'utf8');
console.log('修复页面已生成');
