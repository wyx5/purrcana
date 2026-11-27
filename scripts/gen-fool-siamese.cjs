const https = require('https');
const fs = require('fs');
const path = require('path');

const prompt = `A slender seal-point Siamese kitten in a simple medieval traveler's tunic steps joyfully off the very edge of a sunlit cliff, a single white rose held in one raised paw and a small cloth bundle tied to a stick resting over its shoulder, a tiny white dog leaping at its heels, snow-capped mountains and a pale morning sun rising behind, a vast bright abyss below, innocent fearless expression, whimsical cute cat illustration, Japanese anime style, Art Nouveau decorative, soft warm lighting, detailed painting, dreamy fantasy atmosphere, edge-to-edge full-bleed composition, no border, avoid: border, frame, card frame, ornamental border, margin, text, lettering, numerals, watermark, signature, extra limbs, deformed paws, duplicate cat, cropped face, photorealistic`;

const outFile = path.join(__dirname, '..', 'public', 'cards-hd', '00-fool-siamese.jpg');

function fetchUrl(url) {
  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        fetchUrl(res.headers.location).then(r => {
          r.finalUrl = res.headers.location;
          resolve(r);
        }).catch(reject);
        return;
      }
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ 
        buffer: Buffer.concat(chunks), 
        contentType: res.headers['content-type'],
        finalUrl: url 
      }));
      res.on('error', reject);
    }).on('error', reject);
  });
}

async function main() {
  const seed = 'fool-v2-' + Date.now();
  const url = 'https://trae-api-cn.mchost.guru/api/ide/v1/text_to_image?prompt=' + encodeURIComponent(prompt) + '&image_size=portrait_4_3&seed=' + seed;
  
  console.log('Generating Siamese The Fool (seed=' + seed + ')...');
  
  for (let i = 0; i < 60; i++) {
    const { buffer, finalUrl } = await fetchUrl(url);
    
    // 关键：检查 CDN URL 是否包含 "default"
    const isDefault = finalUrl.includes('default');
    const isPlaceholder = buffer.length < 50000;
    
    if (!isDefault && !isPlaceholder) {
      fs.writeFileSync(outFile, buffer);
      console.log('✓ 成功! size=' + buffer.length);
      console.log('  CDN: ' + finalUrl);
      console.log('  Saved: ' + outFile);
      return;
    }
    
    console.log('  retry ' + (i+1) + ' | size=' + buffer.length + ' | default=' + isDefault + ' | cdn=' + finalUrl.split('/').pop());
    await new Promise(r => setTimeout(r, 3000));
  }
  console.log('✗ 失败: 超过 60 次重试');
}
main();
