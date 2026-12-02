# 시리얼 입력기 — 사진 인식 도우미 등록 지우기
foreach ($k in 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.serialhelper.ocr',
               'HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\com.serialhelper.ocr') {
    Remove-Item -Path $k -Force -ErrorAction SilentlyContinue
}
Remove-Item (Join-Path $PSScriptRoot 'com.serialhelper.ocr.json') -ErrorAction SilentlyContinue
Write-Host ''
Write-Host '  사진 인식 도우미 등록을 지웠어요.' -ForegroundColor Green
Write-Host ''
