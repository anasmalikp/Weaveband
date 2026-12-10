param([string]$Avd='Medium_Phone_API_37.0')
$ErrorActionPreference='Stop'
$projectRoot=Split-Path $PSScriptRoot -Parent
Set-Location -LiteralPath $projectRoot
$sdkCandidates=@($env:ANDROID_HOME, "$env:LOCALAPPDATA\Android\Sdk", "$projectRoot\.tooling\android-sdk")
$sdkPath=$sdkCandidates | Where-Object {$_ -and (Test-Path -LiteralPath "$_\emulator\emulator.exe")} | Select-Object -First 1
if(!$sdkPath) {throw 'Install Android Emulator and create a virtual phone in Android Studio Device Manager.'}
$adbPath="$sdkPath\platform-tools\adb.exe"
$emulatorApk="$projectRoot\artifacts\PulseBand-emulator-x86_64-latest.apk"
if(!(Test-Path -LiteralPath $emulatorApk)) { $emulatorApk="$projectRoot\artifacts\PulseBand-1.0-emulator.apk" }
if(!(Test-Path -LiteralPath $emulatorApk)) {throw 'The emulator APK is missing. See README.md for the emulator build command.'}
$devices=& $adbPath devices
$serial=($devices | Select-String '^emulator-\d+\s+device$' | Select-Object -First 1).Line
if(!$serial) {
  Start-Process -FilePath "$sdkPath\emulator\emulator.exe" -ArgumentList '-avd',$Avd -RedirectStandardOutput "$projectRoot\.tooling\emulator.log" -RedirectStandardError "$projectRoot\.tooling\emulator-error.log"
  Write-Host 'Starting the Android virtual phone...'
}
$deadline=(Get-Date).AddMinutes(3)
do {
  $serial=((& $adbPath devices | Select-String '^emulator-\d+\s+device$' | Select-Object -First 1).Line -split '\s+')[0]
  if($serial) {$booted=(& $adbPath -s $serial shell getprop sys.boot_completed).Trim()}
  if($booted -eq '1') {break}
  Start-Sleep -Seconds 2
} while((Get-Date) -lt $deadline)
if($booted -ne '1') {throw 'The virtual phone did not finish booting. Check Android Studio Device Manager.'}
& $adbPath -s $serial install -r $emulatorApk
if($LASTEXITCODE -ne 0) {exit $LASTEXITCODE}
& $adbPath -s $serial shell am start -n com.pulseband/.MainActivity
