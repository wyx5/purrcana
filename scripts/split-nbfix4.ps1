Add-Type -AssemblyName System.Drawing

$srcFile = "c:\Users\Lenovo\AppData\Local\Temp\trae\screenshots\nbfix4.png"
$outDir = "d:\taluo\public\cards-png"

$img = [System.Drawing.Image]::FromFile($srcFile)
$totalW = $img.Width
$totalH = $img.Height
Write-Host "nbfix4.png : ${totalW}x${totalH}"

$padding = 20
$gap = 10
$cols = 2

$cardW = [int](($totalW - 2 * $padding - ($cols - 1) * $gap) / $cols)
$cardH = [int]($cardW * 4 / 3)

# 只分割第一张（宝剑三）
$x = $padding
$y = $padding

$rect = New-Object System.Drawing.Rectangle($x, $y, $cardW, $cardH)
$bmp = New-Object System.Drawing.Bitmap($cardW, $cardH)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.DrawImage($img, (New-Object System.Drawing.Rectangle(0, 0, $cardW, $cardH)), $rect, [System.Drawing.GraphicsUnit]::Pixel)

$outFile = Join-Path $outDir "Three-of-Swords.png"
$bmp.Save($outFile, [System.Drawing.Imaging.ImageFormat]::Png)

$g.Dispose()
$bmp.Dispose()
Write-Host "saved Three-of-Swords.png"

$img.Dispose()
Write-Host "Fix4 done!"
