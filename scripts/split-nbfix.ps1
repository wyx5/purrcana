Add-Type -AssemblyName System.Drawing

$srcFile = "c:\Users\Lenovo\AppData\Local\Temp\trae\screenshots\nbfix.png"
$outDir = "d:\taluo\public\cards-png"

$fixNames = @(
"The-Fool.png","The-Magician.png","The-High-Priestess.png","The-Empress.png",
"The-Emperor.png","The-Hierophant.png","Three-of-Swords.png","Eight-of-Swords.png"
)

$img = [System.Drawing.Image]::FromFile($srcFile)
$totalW = $img.Width
$totalH = $img.Height
Write-Host "nbfix.png : ${totalW}x${totalH}"

$padding = 20
$gap = 10
$cols = 4
$rows = 2

$cardW = [int](($totalW - 2 * $padding - ($cols - 1) * $gap) / $cols)
$cardH = [int]($cardW * 4 / 3)

for ($r = 0; $r -lt $rows; $r++) {
    for ($c = 0; $c -lt $cols; $c++) {
        $idx = $r * $cols + $c
        if ($idx -ge $fixNames.Count) { break }
        
        $x = $padding + $c * ($cardW + $gap)
        $y = $padding + $r * ($cardH + $gap)
        
        $rect = New-Object System.Drawing.Rectangle($x, $y, $cardW, $cardH)
        $bmp = New-Object System.Drawing.Bitmap($cardW, $cardH)
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        $g.DrawImage($img, (New-Object System.Drawing.Rectangle(0, 0, $cardW, $cardH)), $rect, [System.Drawing.GraphicsUnit]::Pixel)
        
        $outFile = Join-Path $outDir $fixNames[$idx]
        $bmp.Save($outFile, [System.Drawing.Imaging.ImageFormat]::Png)
        
        $g.Dispose()
        $bmp.Dispose()
        Write-Host "saved $($fixNames[$idx])"
    }
}

$img.Dispose()
Write-Host "Fix done!"
