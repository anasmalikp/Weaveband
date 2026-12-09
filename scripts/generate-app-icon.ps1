$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
$projectRoot=Split-Path $PSScriptRoot -Parent
$res=Join-Path $projectRoot 'android/app/src/main/res'
$brand=Join-Path $projectRoot 'assets/brand'
New-Item -ItemType Directory -Force -Path $brand | Out-Null
$wave='M36,54 C41,54 40,42 46,42 C53,42 51,66 59,66 C65,66 64,54 72,54'
$arc='M65.411,29.529 A27,27 0,1 0,78.471,65.411'
$foreground=@"
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">
    <path android:fillColor="@android:color/transparent" android:strokeColor="#344157" android:strokeWidth="3.8" android:pathData="M54,27 A27,27 0,1 0,54,81 A27,27 0,1 0,54,27" />
    <path android:fillColor="@android:color/transparent" android:strokeColor="#82ADFF" android:strokeWidth="4" android:strokeLineCap="round" android:pathData="$arc" />
    <path android:fillColor="@android:color/transparent" android:strokeColor="#E3EDFF" android:strokeWidth="4" android:strokeLineCap="round" android:strokeLineJoin="round" android:pathData="$wave" />
</vector>
"@
Set-Content -LiteralPath "$res/drawable/ic_pulseband_foreground.xml" -Value $foreground -Encoding UTF8
Set-Content -LiteralPath "$res/drawable/ic_pulseband_monochrome.xml" -Encoding UTF8 -Value @"
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">
    <path android:fillColor="@android:color/transparent" android:strokeColor="#FFFFFF" android:strokeWidth="4" android:strokeLineCap="round" android:pathData="$arc" />
    <path android:fillColor="@android:color/transparent" android:strokeColor="#FFFFFF" android:strokeWidth="4" android:strokeLineCap="round" android:strokeLineJoin="round" android:pathData="$wave" />
</vector>
"@
Set-Content -LiteralPath "$res/drawable/ic_pulseband_background.xml" -Encoding UTF8 -Value @'
<vector xmlns:android="http://schemas.android.com/apk/res/android" xmlns:aapt="http://schemas.android.com/aapt" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">
    <path android:pathData="M0,0H108V108H0Z">
        <aapt:attr name="android:fillColor">
            <gradient android:type="linear" android:startX="8" android:startY="0" android:endX="100" android:endY="108" android:startColor="#27344B" android:endColor="#101216" />
        </aapt:attr>
    </path>
</vector>
'@
foreach($api in @(26,33)) {
  $directory=Join-Path $res "mipmap-anydpi-v$api"
  New-Item -ItemType Directory -Force -Path $directory | Out-Null
  $mono=if($api -ge 33) { '    <monochrome android:drawable="@drawable/ic_pulseband_monochrome" />' } else { '' }
  $adaptive=@"
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@drawable/ic_pulseband_background" />
    <foreground android:drawable="@drawable/ic_pulseband_foreground" />
$mono
</adaptive-icon>
"@
  foreach($name in @('ic_launcher','ic_launcher_round')) { Set-Content -LiteralPath "$directory/$name.xml" -Value $adaptive -Encoding UTF8 }
}
Set-Content -LiteralPath "$brand/pulseband-icon.svg" -Encoding UTF8 -Value @"
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 108 108">
  <defs><linearGradient id="bg" x1=".074" y1="0" x2=".926" y2="1"><stop stop-color="#27344B"/><stop offset="1" stop-color="#101216"/></linearGradient></defs>
  <rect width="108" height="108" rx="24" fill="url(#bg)"/>
  <g transform="translate(54 54) scale(1.25) translate(-54 -54)" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="54" cy="54" r="27" stroke="#344157" stroke-width="3.8"/>
    <path d="$arc" stroke="#82ADFF" stroke-width="4"/>
    <path d="$wave" stroke="#E3EDFF" stroke-width="4"/>
  </g>
</svg>
"@

# Render legacy launcher PNGs and a shareable preview from the same vector geometry.
$bitmap=New-Object Drawing.Bitmap 864,864
$graphics=[Drawing.Graphics]::FromImage($bitmap)
$graphics.SmoothingMode=[Drawing.Drawing2D.SmoothingMode]::AntiAlias
$graphics.ScaleTransform(8,8)
$outline=New-Object Drawing.Drawing2D.GraphicsPath
foreach($corner in @(@(0,0,180),@(60,0,270),@(60,60,0),@(0,60,90))) {
  $outline.AddArc([single]$corner[0],[single]$corner[1],48,48,[single]$corner[2],90)
}
$outline.CloseFigure()
$graphics.SetClip($outline)
$brush=New-Object Drawing.Drawing2D.LinearGradientBrush ([Drawing.PointF]::new(8,0)),([Drawing.PointF]::new(100,108)),([Drawing.ColorTranslator]::FromHtml('#27344B')),([Drawing.ColorTranslator]::FromHtml('#101216'))
$graphics.FillRectangle($brush,0,0,108,108)
$graphics.TranslateTransform(54,54)
$graphics.ScaleTransform(1.25,1.25)
$graphics.TranslateTransform(-54,-54)
$track=New-Object Drawing.Pen ([Drawing.ColorTranslator]::FromHtml('#344157')),3.8
$blue=New-Object Drawing.Pen ([Drawing.ColorTranslator]::FromHtml('#82ADFF')),4
$ink=New-Object Drawing.Pen ([Drawing.ColorTranslator]::FromHtml('#E3EDFF')),4
foreach($pen in @($track,$blue,$ink)) { $pen.StartCap=$pen.EndCap=[Drawing.Drawing2D.LineCap]::Round; $pen.LineJoin=[Drawing.Drawing2D.LineJoin]::Round }
$graphics.DrawEllipse($track,27,27,54,54)
$graphics.DrawArc($blue,27,27,54,54,25,270)
$curve=New-Object Drawing.Drawing2D.GraphicsPath
$curve.AddBezier(36,54,41,54,40,42,46,42)
$curve.AddBezier(46,42,53,42,51,66,59,66)
$curve.AddBezier(59,66,65,66,64,54,72,54)
$graphics.DrawPath($ink,$curve)
$sizes=@{mdpi=48;hdpi=72;xhdpi=96;xxhdpi=144;xxxhdpi=192;preview=512}
foreach($entry in $sizes.GetEnumerator()) {
  $image=New-Object Drawing.Bitmap $entry.Value,$entry.Value
  $canvas=[Drawing.Graphics]::FromImage($image)
  $canvas.InterpolationMode=[Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $canvas.DrawImage($bitmap,0,0,$entry.Value,$entry.Value)
  if($entry.Key -eq 'preview') { $image.Save("$brand/pulseband-icon.png",[Drawing.Imaging.ImageFormat]::Png) }
  else {
    $image.Save("$res/mipmap-$($entry.Key)/ic_launcher.png",[Drawing.Imaging.ImageFormat]::Png)
    $round=New-Object Drawing.Bitmap $entry.Value,$entry.Value
    $roundCanvas=[Drawing.Graphics]::FromImage($round)
    $roundCanvas.SmoothingMode=[Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $roundCanvas.InterpolationMode=[Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $circle=New-Object Drawing.Drawing2D.GraphicsPath
    $circle.AddEllipse(0,0,$entry.Value,$entry.Value)
    $roundCanvas.SetClip($circle)
    $roundCanvas.DrawImage($bitmap,0,0,$entry.Value,$entry.Value)
    $round.Save("$res/mipmap-$($entry.Key)/ic_launcher_round.png",[Drawing.Imaging.ImageFormat]::Png)
    $circle.Dispose(); $roundCanvas.Dispose(); $round.Dispose()
  }
  $canvas.Dispose(); $image.Dispose()
}
foreach($resource in @($graphics,$bitmap,$outline,$brush,$track,$blue,$ink,$curve)) { $resource.Dispose() }
Write-Host 'Generated adaptive, themed, and legacy PulseBand icons.'
