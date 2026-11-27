/**
 * 生成牌面预览 HTML 页面 (分批显示，每批 6 张)
 * 运行: node scripts/gen-preview.cjs
 */
const fs = require('fs');
const path = require('path');

// 直接从 tarotCards.ts 提取数据
const tsContent = fs.readFileSync(path.join(__dirname, '..', 'src', 'data', 'tarotCards.ts'), 'utf8');

// 匹配所有 imagePrompt
const promptRegex = /imagePrompt:\s*'([^']*)'/g;
const nameEnRegex = /nameEn:\s*'([^']*)'/g;

const prompts = [...tsContent.matchAll(promptRegex)].map(m => m[1]);
const names = [...tsContent.matchAll(nameEnRegex)].map(m => m[1]);

const cards = names.map((nameEn, i) => ({
  nameEn,
  prompt: prompts[i],
  fileName: nameEn.replace(/\s+/g, '-') + '.jpg'
}));

const BATCH_SIZE = 6;
const totalBatches = Math.ceil(cards.length / BATCH_SIZE);

const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>CARDS-PREVIEW</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { background: #1a1a2e; padding: 20px; }
  #grid { display: grid; grid-template-columns: repeat(${BATCH_SIZE}, 1fr); gap: 10px; }
  .card-img { width: 100%; aspect-ratio: 3/4; object-fit: cover; border-radius: 4px; background: #333; }
  #status { position: fixed; top: 10px; left: 10px; color: #0f0; font-size: 14px; background: rgba(0,0,0,0.8); padding: 8px; z-index: 100; }
  body.all-loaded #status { opacity: 0; }
  body.all-loaded { background: #2d5a2d; }
</style>
</head>
<body>
<div id="status">加载中...</div>
<div id="grid"></div>
<script>
const CARDS = ${JSON.stringify(cards)};
const BATCH_SIZE = ${BATCH_SIZE};
const TOTAL = CARDS.length;
const params = new URLSearchParams(location.search);
const batch = parseInt(params.get('batch') || '0');
const start = batch * BATCH_SIZE;
const end = Math.min(start + BATCH_SIZE, TOTAL);
const batchCards = CARDS.slice(start, end);

const grid = document.getElementById('grid');
const status = document.getElementById('status');
let loadedCount = 0;
const maxRetries = 15;

function buildUrl(prompt, seed) {
  const api = 'https://trae-api-cn.mchost.guru/api/ide/v1/text_to_image';
  return api + '?prompt=' + encodeURIComponent(prompt) + '&image_size=portrait_4_3&seed=' + seed;
}

function loadCard(card, index) {
  const img = document.createElement('img');
  img.className = 'card-img';
  img.alt = card.nameEn;
  let retries = 0;

  function tryLoad() {
    const seed = Date.now() + '-' + Math.random().toString(36).slice(2);
    img.src = buildUrl(card.prompt, seed);
  }

  img.onload = function() {
    // 检查是否是占位图 (占位图通常很小或尺寸不对)
    if (img.naturalWidth > 300 && img.naturalHeight > 400) {
      loadedCount++;
      status.textContent = '已加载 ' + loadedCount + '/' + batchCards.length;
      checkAllLoaded();
    } else {
      retry();
    }
  };

  img.onerror = function() {
    retry();
  };

  function retry() {
    retries++;
    if (retries < maxRetries) {
      setTimeout(tryLoad, 800);
    } else {
      loadedCount++;
      status.textContent = '已加载 ' + loadedCount + '/' + batchCards.length + ' (部分失败)';
      checkAllLoaded();
    }
  }

  tryLoad();
  grid.appendChild(img);
}

function checkAllLoaded() {
  if (loadedCount >= batchCards.length) {
    document.body.classList.add('all-loaded');
    document.title = 'READY-' + batch + '-' + loadedCount;
  }
}

batchCards.forEach((card, i) => loadCard(card, i));
</script>
</body>
</html>`;

fs.writeFileSync(path.join(__dirname, '..', 'public', 'cards-preview.html'), html, 'utf8');
console.log(`生成预览页: ${cards.length} 张牌, ${totalBatches} 批`);
