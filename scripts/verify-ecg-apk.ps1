param([Parameter(Mandatory=$true)][string]$Apk, [string[]]$ExpectedAbis)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive=[IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $Apk).Path)
try {
  $abis=@($archive.Entries | Where-Object { $_.FullName -match '^lib/([^/]+)/libreactnative\.so$' } | ForEach-Object { ($_.FullName -split '/')[1] })
  if(!$abis.Count) { throw 'APK has no React Native ABI libraries.' }
  if($ExpectedAbis -and (Compare-Object ($ExpectedAbis | Sort-Object) ($abis | Sort-Object))) {
    throw "Unexpected APK architectures: $($abis -join ', '). Expected $($ExpectedAbis -join ', ')."
  }
  foreach($abi in $abis) {
    $entry=$archive.GetEntry("lib/$abi/libnative-lib.so")
    if(!$entry -or $entry.Length -eq 0) { throw "APK is missing the vendor ECG library for $abi." }
  }
  Write-Host "Verified ECG library in APK for: $($abis -join ', ')"
} finally {
  $archive.Dispose()
}
