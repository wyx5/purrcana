Add-Type -AssemblyName System.Drawing

$srcFile = "c:\Users\Lenovo\AppData\Local\Temp\trae\screenshots\fix3.png"
$outFile = "d:\taluo\public\cards\Ten-of-Swords.jpg"

$img = [System.Drawing.Image]::FromFile($srcFile)
$totalW = $img.Width
$totalH = $img.Height
Write-Host "fix3.png : ${totalW}x${totalH}"

$padding = 20
$cardW = $totalW - 2 * $padding
$cardH = [int]($cardW * 4 / 3)

$rect = New-Object System.Drawing.Rectangle($padding, $padding, $cardW, $cardH)
$bmp = New-Object System.Drawing.Bitmap($cardW, $cardH)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.DrawImage($img, (New-Object System.Drawing.Rectangle(0, 0, $cardW, $cardH)), $rect, [System.Drawing.GraphicsUnit]::Pixel)

$bmp.Save($outFile, [System.Drawing.Imaging.ImageFormat]::Jpeg)
$g.Dispose()
$bmp.Dispose()
$img.Dispose()

$size = (Get-Item $outFile).Length
Write-Host "已保存 Ten-of-Swords.jpg, $size bytes"
