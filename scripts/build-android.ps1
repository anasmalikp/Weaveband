param([ValidateSet('debug','release','install','emulator','wireless')][string]$Mode='debug', [string]$Serial)
$ErrorActionPreference='Stop'
$projectRoot=Split-Path $PSScriptRoot -Parent
Set-Location -LiteralPath $projectRoot
& npm.cmd run typecheck
if($LASTEXITCODE -ne 0) { throw 'TypeScript compilation failed. No APK was built.' }
$localJdk=Get-ChildItem -LiteralPath "$projectRoot\.tooling\jdk" -Directory -ErrorAction SilentlyContinue | Select-Object -First 1
if($localJdk) { $env:JAVA_HOME=$localJdk.FullName }
if(Test-Path -LiteralPath "$projectRoot\.tooling\android-sdk") { $env:ANDROID_HOME="$projectRoot\.tooling\android-sdk" }
if(!$env:JAVA_HOME) { throw 'Install JDK 17 and set JAVA_HOME.' }
if(!$env:ANDROID_HOME) { throw 'Install Android SDK 36 and set ANDROID_HOME.' }
$env:GRADLE_USER_HOME="$projectRoot\.tooling\gradle"
$env:ANDROID_SDK_HOME="$projectRoot\.tooling"
$env:ANDROID_USER_HOME="$projectRoot\.tooling\.android"
$env:ANDROID_PREFS_ROOT="$projectRoot\.tooling"
Set-Content -LiteralPath "$projectRoot\android\local.properties" -Value ('sdk.dir='+$env:ANDROID_HOME.Replace('\','/'))
$task=switch($Mode) { 'release' {':app:assembleRelease'} 'wireless' {':app:assembleRelease'} 'emulator' {':app:assembleRelease'} default {':app:assembleDebug'} }
$architectureArgs=@()
if($Mode -in @('release','wireless')) { $architectureArgs=@('-PreactNativeArchitectures=arm64-v8a,armeabi-v7a','-PphoneApkSplits=true') }
if($Mode -eq 'emulator') { $architectureArgs=@('-PreactNativeArchitectures=x86_64','-PemulatorApk=true') }
& "$projectRoot\android\gradlew.bat" -p "$projectRoot\android" $task --console=plain --no-configuration-cache @architectureArgs
if($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$variant=if($Mode -in @('release','wireless','emulator')) { 'release' } else { 'debug' }
$outputDirectory="$projectRoot\android\app\build\outputs\apk\$variant"
$metadata=Get-Content -LiteralPath "$outputDirectory\output-metadata.json" -Raw | ConvertFrom-Json
foreach($output in $metadata.elements) {
  $expected=@()
  if($Mode -in @('release','wireless')) {
    $expected=@($output.filters | Where-Object { $_.filterType -eq 'ABI' } | ForEach-Object { $_.value })
    if(!$expected.Count) { $expected=@('arm64-v8a','armeabi-v7a') }
  }
  if($Mode -eq 'emulator') { $expected=@('x86_64') }
  & "$PSScriptRoot\verify-ecg-apk.ps1" -Apk "$outputDirectory\$($output.outputFile)" -ExpectedAbis $expected
}
if($Mode -in @('release','wireless')) {
  New-Item -ItemType Directory -Force "$projectRoot\artifacts" | Out-Null
  $version=@($metadata.elements | Where-Object { $_.filters.Count -eq 0 })[0]
  if(!$version) { throw 'Universal release APK is missing.' }
  foreach($output in $metadata.elements) {
    $abi=@($output.filters | Where-Object { $_.filterType -eq 'ABI' })
    $suffix=if($abi.Count) { '-'+$abi[0].value } else { '' }
    Copy-Item -LiteralPath "$outputDirectory\$($output.outputFile)" -Destination "$projectRoot\artifacts\WeaveBand-$($output.versionName)-$($output.versionCode)$suffix.apk" -Force
    Copy-Item -LiteralPath "$outputDirectory\$($output.outputFile)" -Destination "$projectRoot\artifacts\WeaveBand$suffix-latest.apk" -Force
  }
  Copy-Item -LiteralPath "$projectRoot\artifacts\WeaveBand-latest.apk" -Destination "$projectRoot\artifacts\WeaveBand-1.0.apk" -Force
  $publishedAt=[DateTime]::UtcNow
  foreach($name in @('WeaveBand-latest.apk','WeaveBand-arm64-v8a-latest.apk','WeaveBand-armeabi-v7a-latest.apk')) {
    (Get-Item -LiteralPath "$projectRoot\artifacts\$name").LastWriteTimeUtc=$publishedAt
  }
  Write-Host "Built Weave Band $($version.versionName) ($($version.versionCode))"
}
if($Mode -eq 'emulator') {
  New-Item -ItemType Directory -Force "$projectRoot\artifacts" | Out-Null
  $emulatorOutput=@($metadata.elements | Where-Object { $_.filters.Count -eq 0 })[0]
  if(!$emulatorOutput) { throw 'Emulator release APK is missing.' }
  $emulatorSource=Join-Path $outputDirectory $emulatorOutput.outputFile
  Copy-Item -LiteralPath $emulatorSource -Destination "$projectRoot\artifacts\WeaveBand-$($emulatorOutput.versionName)-$($emulatorOutput.versionCode)-emulator-x86_64.apk" -Force
  Copy-Item -LiteralPath $emulatorSource -Destination "$projectRoot\artifacts\WeaveBand-emulator-x86_64-latest.apk" -Force
  Copy-Item -LiteralPath $emulatorSource -Destination "$projectRoot\artifacts\WeaveBand-1.0-emulator.apk" -Force
  Write-Host "Built emulator Weave Band $($emulatorOutput.versionName) ($($emulatorOutput.versionCode)) for x86_64"
}
if($Mode -eq 'install') {
  $adb="$env:ANDROID_HOME\platform-tools\adb.exe"
  $target=@()
  if($Serial) { $target=@('-s',$Serial) } else { $target=@('-d') }
  & $adb @target install -r "$projectRoot\android\app\build\outputs\apk\debug\app-debug.apk"
  if($LASTEXITCODE -ne 0) { throw 'Debug install failed.' }
  & $adb @target reverse tcp:8081 tcp:8081
  & $adb @target shell am start -n com.weaveband/.MainActivity
}
if($Mode -eq 'wireless') { & "$PSScriptRoot\wireless-android.ps1" -Action install }
