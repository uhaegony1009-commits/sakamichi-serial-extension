# 시리얼 입력기 — 사진 인식 도우미 등록 (관리자 권한 필요 없음)
# シリアル入力ツール — 写真読み取りヘルパーの登録（管理者権限は不要）
$dir = $PSScriptRoot
# 이 도우미를 쓸 수 있는 확장 프로그램: 크롬 웹 스토어판, 개발용(압축해제 로드)
$ids = @('oijbabaceecobhfjkhkkbieeiodkbiii', 'ddnambkihmbekmakekboggkgiflodkoc')
Write-Host ''
Write-Host '  === 시리얼 입력기 - 사진 인식 도우미 설치 ===' -ForegroundColor Magenta
Write-Host '  === シリアル入力ツール - 写真読み取りヘルパーのインストール ===' -ForegroundColor Magenta
Write-Host ''
try {
    $json = [ordered]@{
        name            = 'com.serialhelper.ocr'
        description     = 'Serial helper OCR'
        path            = (Join-Path $dir 'serial_ocr_host.bat')
        type            = 'stdio'
        allowed_origins = @($ids | ForEach-Object { "chrome-extension://$_/" })
    } | ConvertTo-Json
    $mf = Join-Path $dir 'com.serialhelper.ocr.json'
    [IO.File]::WriteAllText($mf, $json, (New-Object Text.UTF8Encoding $false))
    foreach ($k in 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.serialhelper.ocr',
                   'HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\com.serialhelper.ocr') {
        New-Item -Path $k -Force | Out-Null
        Set-Item -Path $k -Value $mf
    }
    Write-Host '  설치 완료! 크롬의 시리얼 입력기 패널을 닫았다가 다시 열어 주세요.' -ForegroundColor Green
    Write-Host '  インストール完了！ Chromeのシリアル入力ツールのパネルを閉じて開き直してください。' -ForegroundColor Green
    Write-Host ''
    Write-Host '  (이 폴더를 다른 곳으로 옮기면 install.bat 를 다시 실행해 주세요)'
    Write-Host '  （このフォルダを移動したら install.bat をもう一度実行してください）'
}
catch {
    Write-Host ('  설치 실패 / インストール失敗: ' + $_.Exception.Message) -ForegroundColor Red
}
Write-Host ''
