# Offline WinRT OCR with Windows PowerShell 5.1. Input is a single image on stdin.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    [void][Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
    [void][Windows.Graphics.Imaging.BitmapDecoder,Windows.Foundation,ContentType=WindowsRuntime]
    [void][Windows.Globalization.Language,Windows.Globalization,ContentType=WindowsRuntime]
    $language = [Windows.Globalization.Language]::new('zh-Hans-CN')
    $ocr = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($language)
    if ($null -eq $ocr) { return }

    $asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and
        $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    } | Select-Object -First 1
    function Wait-OcrResult($operation, $resultType) {
        $task = $asTask.MakeGenericMethod($resultType).Invoke($null, @($operation))
        $task.GetAwaiter().GetResult()
    }

    $source = [Console]::OpenStandardInput()
    $stream = [System.IO.MemoryStream]::new()
    $chunk = [byte[]]::new(65536)
    while (($n = $source.Read($chunk, 0, $chunk.Length)) -gt 0) {
        if ($stream.Length + $n -gt 12MB) { return }
        $stream.Write($chunk, 0, $n)
    }
    $stream.Position = 0
    $access = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($stream)
    $decoder = Wait-OcrResult ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($access)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $max = [Windows.Media.Ocr.OcrEngine]::MaxImageDimension
    $w, $h = $decoder.PixelWidth, $decoder.PixelHeight
    if ($decoder.FrameCount -ne 1 -or $w -gt $max -or $h -gt $max -or
        $w -lt 16 -or $h -lt 16 -or $w * $h -gt 12000000) { return }

    $bitmap = Wait-OcrResult ($decoder.GetSoftwareBitmapAsync(
        [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,
        [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied
    )) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $result = Wait-OcrResult ($ocr.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
    $text = ($result.Lines | ForEach-Object { $_.Text }) -join "`n"
    if ($text.Length -le 8000) { [Console]::Write($text) }
} catch {
    # OCR is optional. Unsupported formats and OS errors produce no evidence.
    return
} finally {
    if ($bitmap) { $bitmap.Dispose() }
    if ($access) { $access.Dispose() }
    if ($stream) { $stream.Dispose() }
}
