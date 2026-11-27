/**
 * 直接从 API 下载高清原始图片 (912x1216)
 * 运行: node scripts/download-hd.cjs
 */
const fs = require('fs');
const path = require('path');
const https = require('https');

// 读取 tarotCards.ts
const tsContent = fs.readFileSync(path.join(__dirname, '..', 'src', 'data', 'tarotCards.ts'), 'utf8');

const promptRegex = /imagePrompt:\s*'([^']*)'/g;
const nameEnRegex = /nameEn:\s*'([^']*)'/g;

const prompts = [...tsContent.matchAll(promptRegex)].map(m => m[1]);
const names = [...tsContent.matchAll(nameEnRegex)].map(m => m[1]);

const cards = names.map((nameEn, i) => ({
  id: i,
  nameEn,
  prompt: prompts[i],
  fileName: nameEn.replace(/\s+/g, '-') + '.jpg'
}));

const outDir = path.join(__dirname, '..', 'public', 'cards-hd');
if (!fs.existsSync(outDir)) {
  fs.mkdirSync(outDir, { recursive: true });
}

const API = 'https://trae-api-cn.mchost.guru/api/ide/v1/text_to_image';
const MAX_RETRIES = 40;
const RETRY_DELAY = 4000; // ms
const MIN_SIZE = 50000; // 小于 50KB 认为是占位图

function buildUrl(prompt, seed) {
  return API + '?prompt=' + encodeURIComponent(prompt) + '&image_size=portrait_4_3&seed=' + seed;
}

function fetchUrl(url) {
  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      // 跟随重定向
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        fetchUrl(res.headers.location).then(resolve).catch(reject);
        return;
      }
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    }).on('error', reject);
  });
}

function downloadCard(card) {
  return new Promise((resolve) => {
    const seed = 'meowcana-' + card.id; // 固定 seed
    const url = buildUrl(card.prompt, seed);
    const outFile = path.join(outDir, card.fileName);
    let retries = 0;

    async function tryDownload() {
      retries++;
      try {
        const buffer = await fetchUrl(url);
        if (buffer.length < MIN_SIZE) {
          if (retries < MAX_RETRIES) {
            process.stdout.write(`  [${card.nameEn}] 占位图 (${buffer.length}B), 重试 ${retries}/${MAX_RETRIES}\n`);
            setTimeout(tryDownload, RETRY_DELAY);
          } else {
            process.stdout.write(`  ✗ [${card.nameEn}] 失败: 超过最大重试次数\n`);
            resolve({ success: false, card });
          }
        } else {
          fs.writeFileSync(outFile, buffer);
          process.stdout.write(`  ✓ [${card.nameEn}] 下载成功 (${(buffer.length/1024).toFixed(1)}KB)\n`);
          resolve({ success: true, card });
        }
      } catch (e) {
        if (retries < MAX_RETRIES) {
          setTimeout(tryDownload, RETRY_DELAY);
        } else {
          process.stdout.write(`  ✗ [${card.nameEn}] 失败: ${e.message}\n`);
          resolve({ success: false, card });
        }
      }
    }

    tryDownload();
  });
}

async function main() {
  console.log(`开始下载 ${cards.length} 张高清图片...`);
  console.log(`输出目录: ${outDir}\n`);

  const CONCURRENCY = 5;
  let successCount = 0;
  let failCount = 0;

  for (let i = 0; i < cards.length; i += CONCURRENCY) {
    const batch = cards.slice(i, i + CONCURRENCY);
    process.stdout.write(`\n--- 批次 ${Math.floor(i/CONCURRENCY)+1}/${Math.ceil(cards.length/CONCURRENCY)} ---\n`);
    const results = await Promise.all(batch.map(downloadCard));
    results.forEach(r => {
      if (r.success) successCount++;
      else failCount++;
    });
  }

  console.log(`\n\n=== 完成 ===`);
  console.log(`成功: ${successCount}`);
  console.log(`失败: ${failCount}`);
}

main();
