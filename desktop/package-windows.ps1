param(
    [Parameter(Mandatory = $true)][string]$OutDir,
    [Parameter(Mandatory = $true)][string]$BuildTargetDirectory
)
$ErrorActionPreference = 'Stop'
$version = (Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'package.json') | ConvertFrom-Json).version
$root = Join-Path $BuildTargetDirectory 'x86_64-pc-windows-msvc\release'
$setup = Join-Path $root "bundle\nsis\Video Tagger_${version}_x64-setup.exe"
$app = Join-Path $root 'video-tagger.exe'
$cleanup = Join-Path $root 'video-tagger-cleanup.exe'
if (Test-Path -LiteralPath $OutDir) { throw 'Choose a new output directory.' }
foreach ($file in @($setup, $app, $cleanup)) {
    if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing x64 build product: $file" }
}
$out = (New-Item -ItemType Directory -Path $OutDir).FullName
$notices = Join-Path $out 'ThirdPartyNotices.txt'
& node (Join-Path $PSScriptRoot 'notices.mjs') $notices
if ($LASTEXITCODE -ne 0) { throw 'Could not generate dependency notices.' }
$readme = Join-Path $PSScriptRoot 'Windows-README.txt'
$portableReadme = Join-Path $PSScriptRoot 'portable-cleanup\Portable-README.txt'
$licence = Join-Path $PSScriptRoot '..\LICENSE'
$zipFiles = @(
    @{Name = "Video-Tagger-$version-Windows-x64-Installer.zip"; Files = @($setup, $readme, $notices, $licence)},
    @{Name = "Video-Tagger-$version-Windows-x64-Portable-with-Cleanup.zip"; Files = @($app, $readme, $portableReadme, $notices, $cleanup, $licence)}
)
$lines = foreach ($item in $zipFiles) {
    $zip = Join-Path $out $item.Name
    Compress-Archive -LiteralPath $item.Files -DestinationPath $zip -CompressionLevel Optimal
    $hasher = [Security.Cryptography.SHA256]::Create()
    $file = [IO.File]::OpenRead($zip)
    try { $hash = [BitConverter]::ToString($hasher.ComputeHash($file)).Replace("-", "").ToLowerInvariant() }
    finally { $file.Dispose(); $hasher.Dispose() }
    "$hash  $($item.Name)"
}
[IO.File]::WriteAllLines((Join-Path $out 'SHA256SUMS'), [string[]]$lines, [Text.Encoding]::ASCII)
Get-ChildItem -LiteralPath $out -Filter '*.zip' | Select-Object Name,Length
