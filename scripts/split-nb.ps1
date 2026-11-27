Add-Type -AssemblyName System.Drawing

$srcDir = "c:\Users\Lenovo\AppData\Local\Temp\trae\screenshots"
$outDir = "d:\taluo\public\cards-png"

if (-not (Test-Path $outDir)) {
    New-Item -ItemType Directory -Force -Path $outDir | Out-Null
}

$cardNames = @(
"The-Fool.png","The-Magician.png","The-High-Priestess.png","The-Empress.png","The-Emperor.png","The-Hierophant.png",
"The-Lovers.png","The-Chariot.png","Strength.png","The-Hermit.png","Wheel-of-Fortune.png","Justice.png",
"The-Hanged-Man.png","Death.png","Temperance.png","The-Devil.png","The-Tower.png","The-Star.png",
"The-Moon.png","The-Sun.png","Judgement.png","The-World.png",
"Ace-of-Wands.png","Two-of-Wands.png","Three-of-Wands.png","Four-of-Wands.png","Five-of-Wands.png","Six-of-Wands.png",
"Seven-of-Wands.png","Eight-of-Wands.png","Nine-of-Wands.png","Ten-of-Wands.png","Page-of-Wands.png","Knight-of-Wands.png",
"Queen-of-Wands.png","King-of-Wands.png",
"Ace-of-Cups.png","Two-of-Cups.png","Three-of-Cups.png","Four-of-Cups.png","Five-of-Cups.png","Six-of-Cups.png",
"Seven-of-Cups.png","Eight-of-Cups.png","Nine-of-Cups.png","Ten-of-Cups.png","Page-of-Cups.png","Knight-of-Cups.png",
"Queen-of-Cups.png","King-of-Cups.png",
"Ace-of-Swords.png","Two-of-Swords.png","Three-of-Swords.png","Four-of-Swords.png","Five-of-Swords.png","Six-of-Swords.png",
"Seven-of-Swords.png","Eight-of-Swords.png","Nine-of-Swords.png","Ten-of-Swords.png","Page-of-Swords.png","Knight-of-Swords.png",
"Queen-of-Swords.png","King-of-Swords.png",
"Ace-of-Pentacles.png","Two-of-Pentacles.png","Three-of-Pentacles.png","Four-of-Pentacles.png","Five-of-Pentacles.png","Six-of-Pentacles.png",
"Seven-of-Pentacles.png","Eight-of-Pentacles.png","Nine-of-Pentacles.png","Ten-of-Pentacles.png","Page-of-Pentacles.png","Knight-of-Pentacles.png",
"Queen-of-Pentacles.png","King-of-Pentacles.png"
)

$padding = 20
$gap = 10

for ($batch = 0; $batch -lt 13; $batch++) {
    $srcFile = Join-Path $srcDir "nb$batch.png"
    if (-not (Test-Path $srcFile)) {
        Write-Host "跳过 nb$batch"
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
        $bmp.Save($outFile, [System.Drawing.Imaging.ImageFormat]::Png)
        
        $g.Dispose()
        $bmp.Dispose()
    }
    
    $img.Dispose()
    Write-Host "nb$batch done"
}

Write-Host "All PNG split done!"
