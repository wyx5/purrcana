Add-Type -AssemblyName System.Drawing

$srcDir = "c:\Users\Lenovo\AppData\Local\Temp\trae\screenshots"
$outDir = "d:\taluo\public\cards"

# 78 张牌的文件名
$cardNames = @(
"The-Fool.jpg","The-Magician.jpg","The-High-Priestess.jpg","The-Empress.jpg","The-Emperor.jpg","The-Hierophant.jpg",
"The-Lovers.jpg","The-Chariot.jpg","Strength.jpg","The-Hermit.jpg","Wheel-of-Fortune.jpg","Justice.jpg",
"The-Hanged-Man.jpg","Death.jpg","Temperance.jpg","The-Devil.jpg","The-Tower.jpg","The-Star.jpg",
"The-Moon.jpg","The-Sun.jpg","Judgement.jpg","The-World.jpg",
"Ace-of-Wands.jpg","Two-of-Wands.jpg","Three-of-Wands.jpg","Four-of-Wands.jpg","Five-of-Wands.jpg","Six-of-Wands.jpg",
"Seven-of-Wands.jpg","Eight-of-Wands.jpg","Nine-of-Wands.jpg","Ten-of-Wands.jpg","Page-of-Wands.jpg","Knight-of-Wands.jpg",
"Queen-of-Wands.jpg","King-of-Wands.jpg",
"Ace-of-Cups.jpg","Two-of-Cups.jpg","Three-of-Cups.jpg","Four-of-Cups.jpg","Five-of-Cups.jpg","Six-of-Cups.jpg",
"Seven-of-Cups.jpg","Eight-of-Cups.jpg","Nine-of-Cups.jpg","Ten-of-Cups.jpg","Page-of-Cups.jpg","Knight-of-Cups.jpg",
"Queen-of-Cups.jpg","King-of-Cups.jpg",
"Ace-of-Swords.jpg","Two-of-Swords.jpg","Three-of-Swords.jpg","Four-of-Swords.jpg","Five-of-Swords.jpg","Six-of-Swords.jpg",
"Seven-of-Swords.jpg","Eight-of-Swords.jpg","Nine-of-Swords.jpg","Ten-of-Swords.jpg","Page-of-Swords.jpg","Knight-of-Swords.jpg",
"Queen-of-Swords.jpg","King-of-Swords.jpg",
"Ace-of-Pentacles.jpg","Two-of-Pentacles.jpg","Three-of-Pentacles.jpg","Four-of-Pentacles.jpg","Five-of-Pentacles.jpg","Six-of-Pentacles.jpg",
"Seven-of-Pentacles.jpg","Eight-of-Pentacles.jpg","Nine-of-Pentacles.jpg","Ten-of-Pentacles.jpg","Page-of-Pentacles.jpg","Knight-of-Pentacles.jpg",
"Queen-of-Pentacles.jpg","King-of-Pentacles.jpg"
)

$padding = 20
$gap = 10

for ($batch = 0; $batch -lt 13; $batch++) {
    $srcFile = Join-Path $srcDir "batch$batch.png"
    if (-not (Test-Path $srcFile)) {
        Write-Host "跳过 batch$batch"
        continue
    }
    
    $img = [System.Drawing.Image]::FromFile($srcFile)
    $totalW = $img.Width
    $totalH = $img.Height
    
    $cardW = [int](($totalW - 2 * $padding - 5 * $gap) / 6)
    $rem = ($totalW - 2 * $padding - 5 * $gap) - $cardW * 6
    $cardH = [int]($cardW * 4 / 3)
    
    for ($i = 0; $i -lt 6; $i++) {
        $globalIdx = $batch * 6 + $i
        if ($globalIdx -ge $cardNames.Count) { break }
        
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
    Write-Host "batch$batch done"
}

Write-Host "All done!"
