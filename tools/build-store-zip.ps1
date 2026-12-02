# 크롬 웹 스토어 업로드용 zip 만들기
# - manifest 의 "key"(개발용 고정 ID)는 스토어에 올릴 때 빼야 한다
$root = Split-Path $PSScriptRoot -Parent
$src = Join-Path $root 'extension'
$dist = Join-Path $root 'dist'
$tmp = Join-Path $dist 'store'
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
New-Item -ItemType Directory -Force $tmp | Out-Null
Copy-Item "$src\*" $tmp -Recurse
$mf = Join-Path $tmp 'manifest.json'
$m = [IO.File]::ReadAllText($mf)
$m = [regex]::Replace($m, '\s*"key":\s*"[^"]*",', '')
[IO.File]::WriteAllText($mf, $m, (New-Object Text.UTF8Encoding $false))
$ver = (Get-Content $mf -Raw -Encoding UTF8 | ConvertFrom-Json).version
$zip = Join-Path $dist "serial-extension-store-$ver.zip"
if (Test-Path $zip) { Remove-Item $zip }
# Compress-Archive(PS 5.1)는 경로를 '\' 로 넣어서 웹 스토어가 못 읽을 수 있다 → 파이썬 zipfile 로 '/' 경로로 만든다
python -I (Join-Path $PSScriptRoot 'zipdir.py') $tmp $zip
Remove-Item $tmp -Recurse -Force
Get-Item $zip | Select-Object FullName, Length
