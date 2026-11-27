const fs = require('fs');

// 对比正常图片和这张
const death = fs.readFileSync('d:/taluo/public/cards-hd/Death.jpg');
const fool = fs.readFileSync('d:/taluo/public/cards-hd/00-fool-siamese.jpg');

console.log('=== Death.jpg (正常) ===');
console.log('Size:', death.length);
console.log('Header:', death.slice(0, 10).toString('hex'));
console.log('Ends FFD9:', death[death.length-2] === 0xFF && death[death.length-1] === 0xD9);

console.log('\n=== 00-fool-siamese.jpg ===');
console.log('Size:', fool.length);
console.log('Header:', fool.slice(0, 10).toString('hex'));
console.log('Ends FFD9:', fool[fool.length-2] === 0xFF && fool[fool.length-1] === 0xD9);

// 看中间部分
console.log('\n=== Fool 中间采样 ===');
const mid = Math.floor(fool.length / 2);
console.log('Middle hex:', fool.slice(mid, mid+50).toString('hex'));

// 搜索占位图可能的 PNG 标记
console.log('\nPNG signature in fool:', fool.includes(Buffer.from([0x89, 0x50, 0x4E, 0x47])));

// 读取 URL 请求看看是不是返回了不同内容
const https = require('https');
const url = 'https://trae-api-cn.mchost.guru/api/ide/v1/text_to_image?prompt=' + encodeURIComponent(`A slender seal-point Siamese kitten in a simple medieval traveler's tunic steps joyfully off the very edge of a sunlit cliff, a single white rose held in one raised paw and a small cloth bundle tied to a stick resting over its shoulder, a tiny white dog leaping at its heels, snow-capped mountains and a pale morning sun rising behind, a vast bright abyss below, innocent fearless expression, whimsical cute cat illustration, Japanese anime style, Art Nouveau decorative, soft warm lighting, detailed painting, dreamy fantasy atmosphere, edge-to-edge full-bleed composition, no border, avoid: border, frame, card frame, ornamental border, margin, text, lettering, numerals, watermark, signature, extra limbs, deformed paws, duplicate cat, cropped face, photorealistic`) + '&image_size=portrait_4_3&seed=fool-check-' + Date.now();

https.get(url, (res) => {
  console.log('\n=== API Response ===');
  console.log('Status:', res.statusCode);
  console.log('Content-Type:', res.headers['content-type']);
  console.log('Location:', res.headers.location);
  
  if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
    https.get(res.headers.location, (res2) => {
      console.log('\n=== CDN Response ===');
      console.log('Status:', res2.statusCode);
      console.log('Content-Type:', res2.headers['content-type']);
      console.log('Content-Length:', res2.headers['content-length']);
      
      const chunks = [];
      res2.on('data', c => chunks.push(c));
      res2.on('end', () => {
        const buf = Buffer.concat(chunks);
        console.log('Actual size:', buf.length);
        console.log('Header:', buf.slice(0, 10).toString('hex'));
      });
    });
  }
});
