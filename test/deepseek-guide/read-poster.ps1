# Windows only. Read a JPEG from stdin as overlapping OCR windows. No image files are written.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$stream = [System.IO.MemoryStream]::new()
[Console]::OpenStandardInput().CopyTo($stream)
$stream.Position = 0
$image = [System.Drawing.Bitmap]::new($stream)
try {
    if ($image.Width -gt 1600 -or $image.Height -gt 18000) { throw 'Oversize document' }
    $height = [Math]::Min(2300, [Math]::Floor(1750000 / $image.Width))
    for ($y = 0; $y -lt $image.Height; $y += $height - 160) {
        $h = [Math]::Min($height, $image.Height - $y)
        $region = [System.Drawing.Rectangle]::new(0, $y, $image.Width, $h)
        $tile = $image.Clone($region, $image.PixelFormat)
        $part = [System.IO.MemoryStream]::new()
        try {
            $tile.Save($part, [System.Drawing.Imaging.ImageFormat]::Jpeg)
            [Console]::WriteLine("$($image.Width),$y,$h," + [Convert]::ToBase64String($part.ToArray()))
        } finally {
            $part.Dispose()
            $tile.Dispose()
        }
        if ($y + $h -ge $image.Height) { break }
    }
} finally {
    $image.Dispose()
    $stream.Dispose()
}
