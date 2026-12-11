$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
$taskJdk = Get-ChildItem -LiteralPath "$projectRoot/.tooling/jdk" -Directory | Select-Object -First 1
if (!$taskJdk) { throw 'The local JDK is required.' }
$output = Join-Path $projectRoot '.tooling/workout-route-test'
New-Item -ItemType Directory -Force $output | Out-Null
& "$($taskJdk.FullName)/bin/javac.exe" -d $output "$projectRoot/android/app/src/main/java/com/pulseband/WorkoutRouteData.java" "$projectRoot/android/app/src/test/java/com/pulseband/WorkoutRouteDataTest.java"
if ($LASTEXITCODE -ne 0) { throw 'Workout route compilation failed.' }
& "$($taskJdk.FullName)/bin/java.exe" -ea -cp $output com.pulseband.WorkoutRouteDataTest
if ($LASTEXITCODE -ne 0) { throw 'Workout route tests failed.' }
