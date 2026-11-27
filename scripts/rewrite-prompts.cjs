/**
 * 按照 tarot-card-style skill 规范重写 78 张牌的 imagePrompt
 * 运行: node scripts/rewrite-prompts.cjs
 */
const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, '..', 'src', 'data', 'tarotCards.ts');
let content = fs.readFileSync(filePath, 'utf8');

const romanNumerals = {
  0: '0', 1: 'I', 2: 'II', 3: 'III', 4: 'IV', 5: 'V',
  6: 'VI', 7: 'VII', 8: 'VIII', 9: 'IX', 10: 'X',
  11: 'XI', 12: 'XII', 13: 'XIII', 14: 'XIV', 15: 'XV',
  16: 'XVI', 17: 'XVII', 18: 'XVIII', 19: 'XIX', 20: 'XX', 21: 'XXI'
};

const suitSymbols = { wands: '🪵', cups: '💧', swords: '⚔️', pentacles: '🪙' };
const suitColors = { wands: 'orange-red', cups: 'blue', swords: 'silver-gray', pentacles: 'gold' };

const STYLE_PREFIX = 'whimsical cute cat illustration, Japanese anime style, Art Nouveau decorative, soft warm lighting, detailed painting, dreamy fantasy atmosphere, warm color palette, no border, no frame, no card edge, full bleed illustration, ';
const NEGATIVE = 'no text, no letters, no numbers, no watermark, no signature, no border, no frame, no card edge, no realistic photo, no 3D render, no cyberpunk, no horror, no blood';

function cleanSubject(oldPrompt) {
  // 去掉风格前缀
  let cleaned = oldPrompt
    .replace(/^whimsical cute cat tarot card illustration, Japanese anime style, Art Nouveau decorative, soft warm lighting, detailed painting, dreamy fantasy atmosphere, warm color palette, /i, '')
    .replace(/^whimsical cute cat illustration, Japanese anime style, Art Nouveau decorative, soft warm lighting, detailed painting, dreamy fantasy atmosphere, warm color palette, no border, no frame, no card edge, full bleed illustration, /i, '');
  // 去掉边框部分
  cleaned = cleaned.replace(/,\s*ornate golden decorative frame.*$/i, '');
  // 去掉标识部分
  cleaned = cleaned.replace(/,\s*Roman numeral.*$/i, '');
  cleaned = cleaned.replace(/,\s*"[^"]*" at top center.*$/i, '');
  // 去掉负面词
  cleaned = cleaned.replace(/,\s*no text,.*$/i, '');
  return cleaned.trim();
}

// 不再需要 markings 函数，但保留变量避免报错

function majorMarkings(number, nameEn) {
  const roman = romanNumerals[number] || String(number);
  return `Roman numeral "${roman}" at top center in decorative golden serif font, card name "${nameEn.toUpperCase()}" at bottom center in small golden capital serif letters, `;
}

function minorMarkings(suit, number, nameEn) {
  const symbol = suitSymbols[suit] || '?';
  const color = suitColors[suit] || 'gold';
  let displayNum;
  if (number === 11) displayNum = 'Page';
  else if (number === 12) displayNum = 'Knight';
  else if (number === 13) displayNum = 'Queen';
  else if (number === 14) displayNum = 'King';
  else displayNum = String(number);
  return `"${symbol}${displayNum}" at top center in ${color} color, card name "${nameEn.toUpperCase()}" at bottom center in small golden capital serif letters, `;
}

// 直接匹配所有 imagePrompt 行
const promptRegex = /imagePrompt:\s*'([^']*)'/g;
let match;
const replacements = [];

while ((match = promptRegex.exec(content)) !== null) {
  const oldPrompt = match[1];
  const promptStart = match.index;
  
  // 向前查找最近的 id:, nameEn:, arcana:, suit:, number:
  const beforeText = content.slice(0, promptStart);
  
  const idMatches = [...beforeText.matchAll(/id:\s*(\d+)/g)];
  const nameEnMatches = [...beforeText.matchAll(/nameEn:\s*'([^']*)'/g)];
  const arcanaMatches = [...beforeText.matchAll(/arcana:\s*'(\w+)'/g)];
  const suitMatches = [...beforeText.matchAll(/suit:\s*'(\w+)'/g)];
  const numberMatches = [...beforeText.matchAll(/number:\s*(\d+)/g)];
  
  if (idMatches.length === 0) continue;
  
  const id = parseInt(idMatches[idMatches.length - 1][1]);
  const nameEn = nameEnMatches[nameEnMatches.length - 1][1];
  const arcana = arcanaMatches[arcanaMatches.length - 1][1];
  const suit = suitMatches.length > 0 ? suitMatches[suitMatches.length - 1][1] : null;
  const number = parseInt(numberMatches[numberMatches.length - 1][1]);
  
  const subject = cleanSubject(oldPrompt);
  
  // 无边框无牌名：只保留风格前缀 + 主体 + 负面词
  const newPrompt = STYLE_PREFIX + subject + ', ' + NEGATIVE;
  
  const oldLine = `imagePrompt: '${oldPrompt}'`;
  const newLine = `imagePrompt: '${newPrompt}'`;
  
  replacements.push({ old: oldLine, new: newLine, id });
}

console.log(`找到 ${replacements.length} 张牌`);

// 从后往前替换
for (let i = replacements.length - 1; i >= 0; i--) {
  const { old, new: newStr, id } = replacements[i];
  const idx = content.indexOf(old);
  if (idx !== -1) {
    content = content.slice(0, idx) + newStr + content.slice(idx + old.length);
  } else {
    console.log(`✗ 牌 ${id} 替换失败`);
  }
}

fs.writeFileSync(filePath, content, 'utf8');
console.log(`完成! 共更新 ${replacements.length} 张牌的 imagePrompt`);
