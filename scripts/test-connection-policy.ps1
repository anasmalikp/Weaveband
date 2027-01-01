$ErrorActionPreference='Stop'
$projectRoot=Split-Path $PSScriptRoot -Parent
$taskJdk=Get-ChildItem -LiteralPath "$projectRoot/.tooling/jdk" -Directory | Select-Object -First 1
if(!$taskJdk) { throw 'The local JDK is required.' }
$output=Join-Path $projectRoot '.tooling/connection-policy-test'
New-Item -ItemType Directory -Force $output | Out-Null
& "$($taskJdk.FullName)/bin/javac.exe" -d $output "$projectRoot/android/app/src/main/java/com/pulseband/HistoryReadCache.java" "$projectRoot/android/app/src/test/java/com/pulseband/HistoryReadCacheTest.java"
if($LASTEXITCODE -ne 0) { throw 'History cache compilation failed.' }
& "$($taskJdk.FullName)/bin/java.exe" -ea -cp $output com.pulseband.HistoryReadCacheTest
if($LASTEXITCODE -ne 0) { throw 'History cache tests failed.' }
& "$($taskJdk.FullName)/bin/javac.exe" -d $output "$projectRoot/android/app/src/main/java/com/pulseband/SleepHistoryData.java" "$projectRoot/android/app/src/test/java/com/pulseband/SleepHistoryDataTest.java"
if($LASTEXITCODE -ne 0) { throw 'Shared sleep decoder compilation failed.' }
& "$($taskJdk.FullName)/bin/java.exe" -ea -cp $output com.pulseband.SleepHistoryDataTest
if($LASTEXITCODE -ne 0) { throw 'Shared sleep decoder tests failed.' }
& "$($taskJdk.FullName)/bin/javac.exe" -d $output "$projectRoot/android/app/src/main/java/com/pulseband/BandSyncLease.java" "$projectRoot/android/app/src/test/java/com/pulseband/BandSyncLeaseTest.java"
if($LASTEXITCODE -ne 0) { throw 'Sync lease compilation failed.' }
& "$($taskJdk.FullName)/bin/java.exe" -ea -cp $output com.pulseband.BandSyncLeaseTest
if($LASTEXITCODE -ne 0) { throw 'Sync lease tests failed.' }
& "$($taskJdk.FullName)/bin/javac.exe" -d $output "$projectRoot/android/app/src/main/java/com/pulseband/BandConnectionPolicy.java" "$projectRoot/android/app/src/test/java/com/pulseband/BandConnectionPolicyTest.java" "$projectRoot/android/app/src/main/java/com/pulseband/WidgetRefreshPolicy.java" "$projectRoot/android/app/src/test/java/com/pulseband/WidgetRefreshPolicyTest.java"
if($LASTEXITCODE -ne 0) { throw 'Connection policy compilation failed.' }
& "$($taskJdk.FullName)/bin/java.exe" -ea -cp $output com.pulseband.BandConnectionPolicyTest
if($LASTEXITCODE -ne 0) { throw 'Connection policy tests failed.' }
& "$($taskJdk.FullName)/bin/java.exe" -ea -cp $output com.pulseband.WidgetRefreshPolicyTest
if($LASTEXITCODE -ne 0) { throw 'Widget refresh policy tests failed.' }
& "$($taskJdk.FullName)/bin/javac.exe" -d $output "$projectRoot/android/app/src/main/java/com/pulseband/BandScanName.java" "$projectRoot/android/app/src/test/java/com/pulseband/BandScanNameTest.java"
if($LASTEXITCODE -ne 0) { throw 'Scan name compilation failed.' }
& "$($taskJdk.FullName)/bin/java.exe" -ea -cp $output com.pulseband.BandScanNameTest
if($LASTEXITCODE -ne 0) { throw 'Scan name tests failed.' }
