/**
 * 分割截图为单张牌并保存为 JPG (简化版)
 * 运行: node scripts/split-cards.cjs
 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const tsContent = fs.readFileSync(path.join(__dirname, '..', 'src', 'data', 'tarotCards.ts'), 'utf8');
const nameEnMatches = [...tsContent.matchAll(/nameEn:\s*'([^']*)'/g)];
const cardNames = nameEnMatches.map(m => m[1].replace(/\s+/g, '-') + '.jpg');

console.log(`共 ${cardNames.length} 张牌`);

const screenshotDir = 'c:\\Users\\Lenovo\\AppData\\Local\\Temp\\trae\\screenshots';
const outputDir = path.join(__dirname, '..', 'public', 'cards');

const psScript = `
Add-Type -AssemblyName System.Drawing

$srcDir = "${screenshotDir}"
$outDir = "${outputDir}"
$cardNames = @(${cardNames.map(n => `"${n}"`).join(', ')})

$padding = 20
$gap = 10

for ($batch = 0; $batch -lt 13; $batch++) {
    $srcFile = Join-Path $srcDir "batch$batch.png"
    if (-not (Test-Path $srcFile)) {
        Write-Host "跳过 batch$batch (文件不存在)"
        continue
    }
    
    $img = [System.Drawing.Image]::FromFile($srcFile)
    $totalW = $img.Width
    $totalH = $img.Height
    Write-Host "batch$batch : ${totalW}x${totalH}"
    
    $cardH = $totalH - 2 * $padding
    
    for ($i = 0; $i -lt 6; $i++) {
        $globalIdx = $batch * 6 + $i
        if ($globalIdx -ge $cardNames.Count) { break }
        
        # 每张牌宽度 = (总宽 - 2*padding - 5*gap) / 6
        $cardW = [int](($totalW - 2 * $padding - 5 * $gap) / 6)
        $rem = ($totalW - 2 * $padding - 5 * $gap) - $cardW * 6
        
        $w = $cardW
        if ($i -lt $rem) { $w = $cardW + 1 }
        
        $x = $padding + $i * ($cardW + $gap)
        if ($i -gt 0 -and $i -le $rem) { $x += $i }
        elseif ($i -gt $rem) { $x += $rem }
        
        $rect = New-Object System.Drawing.Rectangle($x, $padding, $w, $cardH)
        $bmp = New-Object System.Drawing.Bitmap($w, $cardH)
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        $g.DrawImage($img, (New-Object System.Drawing.Rectangle(0, 0, $w, $cardH)), $rect, [System.Drawing.GraphicsUnit]::Pixel)
        
        $outFile = Join-Path $outDir $cardNames[$globalIdx]
        $bmp.Save($outFile, [System.Drawing.Imaging.ImageFormat]::Jpeg)
        
        $g.Dispose()
        $bmp.Dispose()
    }
    
    $img.Dispose()
    Write-Host "batch$batch 完成"
}

Write-Host "全部分割完成!"
`;

const psFile = path.join(__dirname, 'split-temp.ps1');
fs.writeFileSync(psFile, psScript, 'utf8');

try {
  const result = execSync(`powershell -ExecutionPolicy Bypass -File "${psFile}"`, { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
  console.log(result);
} catch (e) {
  console.error(e.stdout || e.message);
} finally {
  if (fs.existsSync(psFile)) fs.unlinkSync(psFile);
}
