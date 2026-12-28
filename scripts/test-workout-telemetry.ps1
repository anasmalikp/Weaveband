$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
$taskJdk = Get-ChildItem -LiteralPath "$projectRoot/.tooling/jdk" -Directory | Select-Object -First 1
if (!$taskJdk) { throw 'The local JDK is required.' }
$output = Join-Path $projectRoot '.tooling/workout-telemetry-test'
New-Item -ItemType Directory -Force $output | Out-Null
$main = "$projectRoot/android/app/src/main/java/com/pulseband"
$tests = "$projectRoot/android/app/src/test/java/com/pulseband"
& "$($taskJdk.FullName)/bin/javac.exe" -d $output "$main/WorkoutTelemetryPolicy.java" "$main/WorkoutReportRouter.java" "$main/WorkoutHeartHistory.java" "$tests/WorkoutTelemetryPolicyTest.java" "$tests/WorkoutReportRouterTest.java" "$tests/WorkoutHeartHistoryTest.java"
if ($LASTEXITCODE -ne 0) { throw 'Workout telemetry test compilation failed.' }
foreach ($test in @('WorkoutTelemetryPolicyTest', 'WorkoutReportRouterTest', 'WorkoutHeartHistoryTest')) {
  & "$($taskJdk.FullName)/bin/java.exe" -ea -cp $output "com.pulseband.$test"
  if ($LASTEXITCODE -ne 0) { throw "$test failed." }
}
