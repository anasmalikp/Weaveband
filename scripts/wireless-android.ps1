param([ValidateSet('setup','connect','install')][string]$Action='connect', [string]$Serial, [string]$Apk)
$ErrorActionPreference='Stop'
$projectRoot=Split-Path $PSScriptRoot -Parent
$adb=Join-Path $projectRoot '.tooling/android-sdk/platform-tools/adb.exe'
$profilePath=Join-Path $projectRoot '.tooling/wireless-device.json'
function Invoke-Adb([string[]]$Arguments) {
  $result=& $adb @Arguments
  if($LASTEXITCODE -ne 0) { throw "ADB failed: $($Arguments -join ' ')" }
  return $result
}
if($Action -eq 'setup') {
  if(!$Serial) {
    $devices=@(Invoke-Adb -Arguments @('devices') | Where-Object { $_ -match '^([^:\s]+)\s+device$' } | ForEach-Object { ($_ -split '\s+')[0] })
    if($devices.Count -ne 1) { throw 'Connect one authorized USB phone, or pass -Serial.' }
    $Serial=$devices[0]
  }
  $hardware=(Invoke-Adb -Arguments @('-s',$Serial,'shell','getprop','ro.serialno') | Out-String).Trim()
  $network=Invoke-Adb -Arguments @('-s',$Serial,'shell','ip','-o','-4','addr','show','wlan0') | Out-String
  if($network -notmatch 'inet\s+(\d+\.\d+\.\d+\.\d+)/') { throw 'Connect the phone to Wi-Fi first.' }
  $address=$Matches[1]+':5555'
  Invoke-Adb -Arguments @('-s',$Serial,'tcpip','5555') | Out-Host
  @{address=$address; hardwareSerial=$hardware} | ConvertTo-Json | Set-Content -LiteralPath $profilePath
}
if(!(Test-Path -LiteralPath $profilePath)) { throw 'Run npm.cmd run wireless:setup with the phone connected by USB first.' }
$profile=Get-Content -LiteralPath $profilePath -Raw | ConvertFrom-Json
Invoke-Adb -Arguments @('connect',$profile.address) | Out-Host
$actual=(Invoke-Adb -Arguments @('-s',$profile.address,'shell','getprop','ro.serialno') | Out-String).Trim()
if(!$profile.hardwareSerial -or $actual -ne $profile.hardwareSerial) { throw 'Wireless device identity did not match. Re-run wireless:setup over USB.' }
Write-Host "Wireless device ready: $($profile.address)"
if($Action -eq 'install') {
  if(!$Apk) {
    $abi=(Invoke-Adb -Arguments @('-s',$profile.address,'shell','getprop','ro.product.cpu.abi') | Out-String).Trim()
    $specific=Join-Path $projectRoot "artifacts/WeaveBand-$abi-latest.apk"
    $universal=Join-Path $projectRoot 'artifacts/WeaveBand-latest.apk'
    # Never install an older ABI-specific artifact instead of a newer universal build.
    $Apk=if((Test-Path -LiteralPath $specific) -and
      (Get-Item -LiteralPath $specific).LastWriteTimeUtc -ge (Get-Item -LiteralPath $universal).LastWriteTimeUtc) { $specific } else { $universal }
  }
  if(!(Test-Path -LiteralPath $Apk)) { throw "APK not found: $Apk" }
  Invoke-Adb -Arguments @('-s',$profile.address,'install','-r',$Apk) | Out-Host
  Invoke-Adb -Arguments @('-s',$profile.address,'shell','am','start','-n','com.weaveband/com.pulseband.MainActivity') | Out-Host
}

