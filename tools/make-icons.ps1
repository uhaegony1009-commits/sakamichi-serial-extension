# 확장 아이콘 PNG 만들기 (파스텔 그라데이션 + 응모권 + 하트)
Add-Type -AssemblyName System.Drawing
$out = Join-Path $PSScriptRoot '..\extension\icons'
New-Item -ItemType Directory -Force $out | Out-Null

function New-RoundRect([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
    $p = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = $r * 2
    $p.AddArc($x, $y, $d, $d, 180, 90); $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
    $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90); $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
    $p.CloseFigure(); $p
}

foreach ($size in 16, 32, 48, 128) {
    $S = 512.0 # 512 기준으로 그린 뒤 줄임
    $big = New-Object System.Drawing.Bitmap 512, 512
    $g = [System.Drawing.Graphics]::FromImage($big)
    $g.SmoothingMode = 'AntiAlias'
    $g.Clear([System.Drawing.Color]::Transparent)

    $bgPath = New-RoundRect 16 16 480 480 120
    $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush((New-Object System.Drawing.PointF 0, 0), (New-Object System.Drawing.PointF 512, 512), [System.Drawing.Color]::FromArgb(201, 167, 235), [System.Drawing.Color]::FromArgb(158, 216, 245))
    $blend = New-Object System.Drawing.Drawing2D.ColorBlend 3
    $blend.Colors = @([System.Drawing.Color]::FromArgb(201, 167, 235), [System.Drawing.Color]::FromArgb(244, 166, 198), [System.Drawing.Color]::FromArgb(158, 216, 245))
    $blend.Positions = @(0.0, 0.5, 1.0)
    $brush.InterpolationColors = $blend
    $g.FillPath($brush, $bgPath)

    # 응모권 (양옆 반원 홈)
    $t = New-Object System.Drawing.Drawing2D.GraphicsPath
    $t.AddPath((New-RoundRect 96 160 320 192 28), $false)
    $g.FillPath([System.Drawing.Brushes]::White, $t)
    $hole = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(244, 166, 198))
    $g.FillEllipse($hole, 72, 226, 48, 60)
    $g.FillEllipse($hole, 392, 226, 48, 60)

    if ($size -ge 32) {
        $line = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(142, 122, 168))
        $g.FillPath($line, (New-RoundRect 140 214 150 22 11))
        $g.FillPath($line, (New-RoundRect 140 262 104 22 11))
        $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(244, 166, 198)), 8
        $pen.DashStyle = 'Dash'
        $g.DrawLine($pen, 316, 180, 316, 332)
    }
    # 하트
    $hp = New-Object System.Drawing.Drawing2D.GraphicsPath
    $cx = 364; $cy = 250; $r = 22
    if ($size -lt 32) { $cx = 256; $cy = 256; $r = 40 }
    $hp.AddArc($cx - 2 * $r, $cy - $r, 2 * $r, 2 * $r, 135, 225)
    $hp.AddArc($cx, $cy - $r, 2 * $r, 2 * $r, 180, 225)
    $hp.AddLine($cx + 1.7 * $r, $cy + 0.7 * $r, $cx, $cy + 2.3 * $r)
    $hp.CloseFigure()
    $g.FillPath((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(240, 98, 146))), $hp)

    $small = New-Object System.Drawing.Bitmap $size, $size
    $g2 = [System.Drawing.Graphics]::FromImage($small)
    $g2.InterpolationMode = 'HighQualityBicubic'
    $g2.SmoothingMode = 'AntiAlias'
    $g2.DrawImage($big, 0, 0, $size, $size)
    $small.Save((Join-Path $out "$size.png"), [System.Drawing.Imaging.ImageFormat]::Png)
    $g2.Dispose(); $small.Dispose(); $g.Dispose(); $big.Dispose()
}
Get-ChildItem $out | Select-Object Name, Length
