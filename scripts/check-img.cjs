const fs = require('fs');
const buf = fs.readFileSync('d:/taluo/public/cards-hd/00-fool-siamese.jpg');
const str = buf.toString('utf8');
console.log('Has generating:', str.includes('generating'));
console.log('Has placeholder:', str.includes('placeholder'));
console.log('Has refresh:', str.includes('refresh'));
console.log('Has The image:', str.includes('The image'));
console.log('Has AI:', str.includes('AI'));
console.log('Has jpeg:', str.toLowerCase().includes('jpeg'));

// 采样几个位置看颜色值
const imgBuf = buf;
// JPEG 不能直接按像素读，让我检查文件内容是否像真实图片
console.log('File size:', buf.length);
console.log('Header hex:', buf.slice(0, 20).toString('hex'));

// 检查文件末尾
console.log('Tail hex:', buf.slice(-20).toString('hex'));

// JPEG 以 FFD9 结尾
console.log('Ends with FFD9:', buf[buf.length-2] === 0xFF && buf[buf.length-1] === 0xD9);
