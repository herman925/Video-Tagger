$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or
    $env:GITHUB_REPOSITORY -ne 'herman925/Video-Tagger' -or $env:GITHUB_EVENT_NAME -ne 'push' -or
    $env:GITHUB_REF -ne 'refs/heads/integrate/feedback-5-16' -or $env:RUNNER_OS -ne 'Windows' -or
    $env:VT_EDITION -notin @('installed', 'portable')) { throw 'Requires the disposable integration runner.' }
if ((git rev-parse HEAD) -ne $env:GITHUB_SHA) { throw 'Checkout does not match the push.' }
$work = (New-Item -ItemType Directory -Path (Join-Path $env:RUNNER_TEMP 'vt-acceptance')).FullName
# Evergreen is a prerequisite of both distributions. A window on Server can be
# the missing-runtime dialog, so check the runtime independently of window creation.
function Get-WebViewVersion {
    $id = '{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
    foreach ($key in @("HKLM:/SOFTWARE/WOW6432Node/Microsoft/EdgeUpdate/Clients/$id",
                       "HKCU:/Software/Microsoft/EdgeUpdate/Clients/$id")) {
        $pv = Get-ItemPropertyValue -LiteralPath $key -Name pv -ErrorAction SilentlyContinue
        if ($pv -match '^\d+\.\d+\.\d+\.\d+$' -and [version]$pv -gt [version]'0.0.0.0') { return $pv }
    }
}
$runtime = Get-WebViewVersion
$origin = 'preinstalled'
if (!$runtime) {
    $bootstrap = Join-Path $work 'MicrosoftEdgeWebview2Setup.exe'
    Invoke-WebRequest -Uri 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile $bootstrap
    $signature = Get-AuthenticodeSignature -LiteralPath $bootstrap
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'O=Microsoft Corporation(?:,|$)') { throw 'WebView2 bootstrapper signature mismatch.' }
    $install = Start-Process -FilePath $bootstrap -ArgumentList '/silent /install' -WindowStyle Hidden -PassThru
    if (!$install.WaitForExit(150000)) { throw 'Evergreen bootstrapper timed out.' }
    $runtime = Get-WebViewVersion
    if (!$runtime) { throw "No registered WebView2 Runtime after bootstrapper exit $($install.ExitCode)." }
    $origin = 'installed on disposable runner'
}
Write-Output "WebView2 Evergreen $runtime ($origin)"
$env:CARGO_TARGET_DIR = Join-Path $work 'target'
$target = 'x86_64-pc-windows-msvc'
npm.cmd --prefix desktop ci --ignore-scripts --no-audit --no-fund
npm.cmd --prefix $PSScriptRoot ci --ignore-scripts --no-audit --no-fund
cargo fetch --locked --manifest-path desktop/src-tauri/Cargo.toml --target $target
npm.cmd --prefix desktop run build
cargo build --locked --release --manifest-path desktop/portable-cleanup/Cargo.toml --target $target
$packages = Join-Path $work 'packages'
& ./desktop/package-windows.ps1 -OutDir $packages -BuildTargetDirectory $env:CARGO_TARGET_DIR
$suffix = if ($env:VT_EDITION -eq 'installed') { 'Installer' } else { 'Portable-with-Cleanup' }
$zip = @(Get-ChildItem -LiteralPath $packages -Filter "*-$suffix.zip")
if ($zip.Count -ne 1) { throw 'Expected one matching package archive.' }
$hash = (Get-FileHash -LiteralPath $zip[0].FullName).Hash.ToLowerInvariant()
if ("$hash  $($zip[0].Name)" -cnotin (Get-Content -LiteralPath (Join-Path $packages 'SHA256SUMS'))) {
    throw 'Package checksum mismatch.'
}
$extracted = Join-Path $work 'extracted'
Expand-Archive -LiteralPath $zip[0].FullName -DestinationPath $extracted
if ($env:VT_EDITION -eq 'installed') {
    $setup = @(Get-ChildItem -LiteralPath $extracted -Filter '*-setup.exe')
    if ($setup.Count -ne 1) { throw 'Expected one NSIS installer.' }
    $installed = Join-Path $work 'installed'
    $process = Start-Process -FilePath $setup[0].FullName -ArgumentList "/S /D=$installed" -PassThru -WindowStyle Hidden
    if (!$process.WaitForExit(120000) -or $process.ExitCode -ne 0) { throw 'NSIS installation failed or timed out.' }
    $exe = Join-Path $installed 'video-tagger.exe'
    if (!(Test-Path -LiteralPath (Join-Path $installed 'uninstall.exe'))) { throw 'NSIS uninstaller missing.' }
} else {
    $exe = Join-Path $extracted 'video-tagger.exe'
    if (!(Test-Path -LiteralPath (Join-Path $extracted 'video-tagger-cleanup.exe'))) { throw 'Portable cleanup utility missing.' }
}
$built = Join-Path $env:CARGO_TARGET_DIR "$target/release/video-tagger.exe"
& node (Join-Path $PSScriptRoot 'verify-payload.cjs') $built $exe $env:VT_EDITION
$fixture = Join-Path $work 'fixture.mp4'
if (Test-Path -LiteralPath 'desktop/tests/fixtures/known-good.mp4') {
    Copy-Item -LiteralPath 'desktop/tests/fixtures/known-good.mp4' -Destination $fixture
    'Media fixture from issue #5.' | Add-Content -LiteralPath $env:GITHUB_STEP_SUMMARY
} else {
    $ffmpeg = Join-Path $PSScriptRoot 'node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe'
    & $ffmpeg -hide_banner -loglevel error -nostdin -f lavfi -i 'testsrc=size=160x90:rate=12' -f lavfi -i 'sine=frequency=440:sample_rate=44100' -t 20 -c:v libx264 -pix_fmt yuv420p -c:a aac -movflags +faststart $fixture
    'Media fixture generated for the baseline.' | Add-Content -LiteralPath $env:GITHUB_STEP_SUMMARY
}
Set-Content -LiteralPath (Join-Path $work 'bad.mp4') -Value 'Invalid media for acceptance testing.'
"VT_WORK=$work","VT_EXE=$exe" | Out-File -LiteralPath $env:GITHUB_ENV -Append -Encoding utf8
"Commit $env:GITHUB_SHA", "Edition $($env:VT_EDITION), verified package SHA256 $hash" | Out-File -LiteralPath $env:GITHUB_STEP_SUMMARY -Append -Encoding utf8
$framework = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319'
& (Join-Path $framework 'csc.exe') /nologo "/out:$work/GuestInput.exe" "/r:$framework/WPF/UIAutomationClient.dll" "/r:$framework/WPF/UIAutomationTypes.dll" "/r:$framework/WPF/WindowsBase.dll" (Join-Path $PSScriptRoot 'GuestInput.cs')
