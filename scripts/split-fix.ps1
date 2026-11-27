Add-Type -AssemblyName System.Drawing

$srcFile = "c:\Users\Lenovo\AppData\Local\Temp\trae\screenshots\fix.png"
$outDir = "d:\taluo\public\cards"

# 3 张失败牌的文件名
$fixNames = @("Wheel-of-Fortune.jpg", "The-Hierophant.jpg", "Ten-of-Swords.jpg")

$img = [System.Drawing.Image]::FromFile($srcFile)
$totalW = $img.Width
$totalH = $img.Height
Write-Host "fix.png : ${totalW}x${totalH}"

$padding = 20
$gap = 10
$cardW = [int](($totalW - 2 * $padding - 2 * $gap) / 3)
$rem = ($totalW - 2 * $padding - 2 * $gap) - $cardW * 3
$cardH = [int]($cardW * 4 / 3)

for ($i = 0; $i -lt 3; $i++) {
    $w = $cardW
    if ($i -lt $rem) { $w = $cardW + 1 }
    
    $x = $padding + $i * ($cardW + $gap)
    if ($i -gt 0 -and $i -le $rem) { $x += $i }
    elseif ($i -gt $rem) { $x += $rem }
    
    $rect = New-Object System.Drawing.Rectangle($x, $padding, $w, $cardH)
    $bmp = New-Object System.Drawing.Bitmap($w, $cardH)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.DrawImage($img, (New-Object System.Drawing.Rectangle(0, 0, $w, $cardH)), $rect, [System.Drawing.GraphicsUnit]::Pixel)
    
    $outFile = Join-Path $outDir $fixNames[$i]
    $bmp.Save($outFile, [System.Drawing.Imaging.ImageFormat]::Jpeg)
    
    $g.Dispose()
    $bmp.Dispose()
    Write-Host "已保存 $($fixNames[$i])"
}

$img.Dispose()
Write-Host "修复完成!"
