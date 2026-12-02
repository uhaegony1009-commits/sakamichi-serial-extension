# 시리얼 입력기 — 사진 글자 인식 도우미 (크롬 Native Messaging)
# 크롬 확장이 보낸 사진을 윈도우 기본 글자 인식(Windows.Media.Ocr)으로 읽어 줄 목록을 돌려준다.
# 사진은 이 PC 안에서만 처리되고, 임시 파일은 바로 지운다.
$ErrorActionPreference = 'Stop'
$log = Join-Path $env:TEMP 'serial_ocr_host.log'
function Log([string]$s) { try { Add-Content -Path $log -Value ("{0:HH:mm:ss} {1}" -f (Get-Date), $s) -Encoding UTF8 } catch {} }
Log ("시작 " + ($args -join ' '))

$stdin = [Console]::OpenStandardInput()
$stdout = [Console]::OpenStandardOutput()

function Read-Exact([int]$n) {
    $buf = New-Object byte[] $n
    $off = 0
    while ($off -lt $n) {
        $r = $stdin.Read($buf, $off, $n - $off)
        if ($r -le 0) { return $null }
        $off += $r
    }
    return $buf
}

function Send-Json([string]$json) {
    $b = [Text.Encoding]::UTF8.GetBytes($json)
    $stdout.Write([BitConverter]::GetBytes([int]$b.Length), 0, 4)
    $stdout.Write($b, 0, $b.Length)
    $stdout.Flush()
}

function Esc([string]$s) {
    $sb = New-Object Text.StringBuilder
    foreach ($ch in $s.ToCharArray()) {
        switch ($ch) {
            '"' { [void]$sb.Append('\"') }
            '\' { [void]$sb.Append('\\') }
            default { if ([int]$ch -lt 32) { [void]$sb.Append(' ') } else { [void]$sb.Append($ch) } }
        }
    }
    $sb.ToString()
}

$tmp = $null
try {
    $lenBytes = Read-Exact 4
    if (-not $lenBytes) { exit 0 }
    $msg = [Text.Encoding]::UTF8.GetString((Read-Exact ([BitConverter]::ToInt32($lenBytes, 0))))

    # {"cmd":"ping"} 또는 {"cmd":"ocr","scale":2,"image":"<base64>"}  (큰 JSON 이라 직접 잘라 읽는다)
    if ($msg -match '"cmd"\s*:\s*"ping"') { Send-Json '{"ok":true,"version":1}'; exit 0 }
    $scale = 1.0
    if ($msg -match '"scale"\s*:\s*([0-9.]+)') { $scale = [double]$Matches[1] }
    $i = $msg.IndexOf('"image"'); $i = $msg.IndexOf('"', $i + 7) + 1; $j = $msg.IndexOf('"', $i)
    $bytes = [Convert]::FromBase64String($msg.Substring($i, $j - $i))
    $msg2 = $msg.Substring(0, [Math]::Min($msg.Length, $i)) + $msg.Substring($j)  # 사진 뺀 나머지 설정
    $msg = $null

    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
    $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
    $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
    $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
            $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
    function Await($op, [Type]$t) { $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); $task.Wait(); $task.Result }

    $tmp = Join-Path $env:TEMP ("serialocr_" + [guid]::NewGuid().ToString('N') + ".img")
    [IO.File]::WriteAllBytes($tmp, $bytes)
    $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($tmp)) ([Windows.Storage.StorageFile])
    $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
    $dec = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])

    $max = [Windows.Media.Ocr.OcrEngine]::MaxImageDimension
    $longSide = [Math]::Max($dec.OrientedPixelWidth, $dec.OrientedPixelHeight)
    # "long" 이 오면: 긴 변을 그 길이에 맞추는 배율(1~2.5) × scale(배수)
    if ($msg2 -match '"long"\s*:\s*([0-9.]+)') {
        $base = [Math]::Min(2.5, [Math]::Max(1.0, [double]$Matches[1] / $longSide))
        $scale = [Math]::Min(3.0, $base * $scale)
    }
    $scale = [Math]::Min($scale, ($max - 1) / $longSide)
    $tr = New-Object Windows.Graphics.Imaging.BitmapTransform
    $tr.ScaledWidth = [uint32]([Math]::Floor($dec.PixelWidth * $scale))
    $tr.ScaledHeight = [uint32]([Math]::Floor($dec.PixelHeight * $scale))
    $tr.InterpolationMode = [Windows.Graphics.Imaging.BitmapInterpolationMode]::Fant
    $bmp = Await ($dec.GetSoftwareBitmapAsync(
            [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,
            [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied, $tr,
            [Windows.Graphics.Imaging.ExifOrientationMode]::RespectExifOrientation,
            [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $stream.Dispose()

    $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
    if (-not $eng) { throw "윈도우 글자 인식 언어가 설치되어 있지 않아요" }
    $res = Await ($eng.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])

    $parts = foreach ($line in $res.Lines) {
        $x0 = 1e9; $y0 = 1e9; $x1 = 0; $y1 = 0
        $words = foreach ($w in $line.Words) {
            $r = $w.BoundingRect
            $x0 = [Math]::Min($x0, $r.X); $y0 = [Math]::Min($y0, $r.Y)
            $x1 = [Math]::Max($x1, $r.X + $r.Width); $y1 = [Math]::Max($y1, $r.Y + $r.Height)
            # 단어별 위치 (줄에 잡티가 섞여도 시리얼 부분만의 위치를 알 수 있게)
            '["' + (Esc $w.Text) + '",' + [int]($r.X / $scale) + ',' + [int]($r.Y / $scale) + ',' + [int](($r.X + $r.Width) / $scale) + ',' + [int](($r.Y + $r.Height) / $scale) + ']'
        }
        '{"text":"' + (Esc $line.Text) + '","cx":' + [int](($x0 + $x1) / 2 / $scale) + ',"cy":' + [int](($y0 + $y1) / 2 / $scale) + ',"w":' + [int](($x1 - $x0) / $scale) + ',"h":' + [int](($y1 - $y0) / $scale) + ',"words":[' + ($words -join ',') + ']}'
    }
    Send-Json ('{"ok":true,"lang":"' + $eng.RecognizerLanguage.LanguageTag + '","scale":' + [Math]::Round($scale, 3) + ',"lines":[' + ($parts -join ',') + ']}')
}
catch {
    Log ("오류 " + $_.Exception.Message)
    Send-Json ('{"ok":false,"error":"' + (Esc $_.Exception.Message) + '"}')
}
finally {
    if ($tmp -and (Test-Path $tmp)) { Remove-Item $tmp -Force -ErrorAction SilentlyContinue }
}
