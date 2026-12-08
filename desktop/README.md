# Video Tagger for Windows (x64)

The Windows installer and portable editions support local media and inline YouTube playback. They are unsigned and require Microsoft Edge WebView2 Evergreen; see [Windows-README.txt](Windows-README.txt). The browser workbench keeps its normal download behavior.

## YouTube player

The player is served separately at [the dedicated HTTPS player path](https://herman925.github.io/Video-Tagger/desktop-player/v1/); these assets are not included in the Windows build. The iframe sits in an unprivileged child WebView2 inside the existing video frame, with no Tauri runtime, native file commands, or YouTube audio-only mode. Use the official controls. Only checked playback telemetry reaches the local tagging workbench; tags and exports stay local. Loading a YouTube link contacts the hosting provider and YouTube.

The native relay validates URL, sender, session, bounds, and timing, **not the integrity of the retrieved hosted code**. The hosted page and official API scripts are trusted for playback telemetry, not for file or export operations. Whether this hosting arrangement satisfies YouTube's [client identity requirements](https://developers.google.com/youtube/terms/required-minimum-functionality#embedded-player-api-client-identity) for an unsigned, unpackaged Windows app is unconfirmed. Playback tests do not establish policy compliance.

## Build privately on Windows

Use x64 Rust/MSVC (Rust 1.94+), Visual Studio C++ Build Tools and Windows SDK, and Node/npm. First build requires access to npm, crates.io and Tauri's official GitHub release assets. The pinned Tauri CLI uses worktree-local NSIS tools. It produces an unsigned per-user setup wizard, not an MSI.

From the repository root in PowerShell:

```powershell
npm --prefix desktop ci --ignore-scripts --no-audit --no-fund
cargo fetch --locked --manifest-path desktop/src-tauri/Cargo.toml --target x86_64-pc-windows-msvc
$env:CARGO_TARGET_DIR = Join-Path $PWD 'desktop\src-tauri\target\release-private'
if (Test-Path -LiteralPath $env:CARGO_TARGET_DIR) { throw 'Choose a fresh compiler output directory.' }
$cargoHome = if ($env:CARGO_HOME) { $env:CARGO_HOME } else { Join-Path $HOME '.cargo' }
$prefixes = [ordered]@{
    '/cargo' = $cargoHome
    '/toolchain' = (rustc --print sysroot)
    '/source' = $PWD.Path
    '/build' = $env:CARGO_TARGET_DIR
    '/home' = $HOME
}
$flags = @(
    foreach ($label in $prefixes.Keys) {
        $native = $prefixes[$label].Replace('/', '\')
        '--remap-path-prefix'; "$native=$label"
        '--remap-path-prefix'; "$($native.Replace('\', '/'))=$label"
    }
    '-Clink-arg=/PDBALTPATH:%_PDB%'
)
$env:CARGO_ENCODED_RUSTFLAGS = $flags -join [char]31
npm --prefix desktop test
npm --prefix desktop run build
cargo test --locked --release --manifest-path desktop/src-tauri/Cargo.toml --target x86_64-pc-windows-msvc
cargo test --locked --release --manifest-path desktop/portable-cleanup/Cargo.toml --target x86_64-pc-windows-msvc
cargo build --locked --release --manifest-path desktop/portable-cleanup/Cargo.toml --target x86_64-pc-windows-msvc
& .\desktop\package-windows.ps1 -OutDir '<new private output directory>' -BuildTargetDirectory $env:CARGO_TARGET_DIR
```

ZIP timestamps and compiler metadata may change across rebuilds; use the SHA256SUMS created alongside each build. The output must not already exist. The package script builds a dependency notice from the Windows Cargo graph. Review licensing rights before any wider redistribution.

Desktop stages only explicitly listed assets, strips external startup requests, supplies a Windows-only YouTube entry, and restricts navigation and script sources. Only the bundled workbench can invoke the spreadsheet commands or the JSON Save As command. CSV bytes are the same as the web download, including UTF-8 BOM and LF line endings. Save session writes the editable JSON to the location chosen in Save As and shows the full path after the write. Load session opens a file chooser.

## Verify Excel export

On Windows with Excel installed, run `pwsh -File desktop/tests/verify-excel-export.ps1` from the repository root. Set `PLAYWRIGHT_MODULE` to your Playwright installation and `VT_QA_CHROMIUM` to an installed Chromium executable if needed. The check downloads a synthetic workbook through the web UI, compares the CSV bytes, and reopens the saved JSON. A separate hidden Excel instance opens the workbook read-only with the standard load mode and records every cell value and type. The workbook and JSON report remain in the printed temporary directory.

## Headless playback test

From the repository root, run `node desktop/stage.mjs`, then `node desktop/tests/youtube-inline-headless.cjs` with Playwright and Chromium installed. Set `PLAYWRIGHT_MODULE` if Playwright is outside the project. The test loads the web and staged Windows workbenches from an explicit asset list and plays a generated eight-second VP8/Opus recording. It checks both local mode switches, the playhead, saved intervals, and pending edits. The inline Windows YouTube check uses a simulated native bridge.

Run `node desktop/tests/local-playback-headless.cjs chrome` and `node desktop/tests/local-playback-headless.cjs msedge` for the web MP4 checks. The bundled six-second test pattern has H.264 video and an AAC tone. The checks measure decoded audio samples, inspect a video frame after seeking, and open a valid file after a corrupt one. Late decoder and Play request failures are simulated. Physical speaker output requires a listening check.

For packaged playback checks, call `checkLocalModes(page)` from `tests/local-mode-qa.cjs` on the initial WebView2 page of each edition in a disposable Windows environment.

## Portable test

`tests/portable-qa.cjs` uses an existing Playwright installation (`PLAYWRIGHT_MODULE`) and locally generated MP4, VP8 WebM, and corrupt MP4 fixtures. Pass, in order, the executable from an extracted portable ZIP, the three fixture paths, and a **new** output directory. It uses a temporary WebView2 profile and refuses to use an existing default export folder or CSV preference. Use only a disposable test environment or a profile confirmed to have no existing Video Tagger data. It uses a local CDP endpoint and an unreachable proxy for web-content offline testing; normal startup has neither test flag. Use `QA_SEED_CUSTOM_FOLDER=1` if Windows dialog automation cannot select a custom directory: seed mode verifies restart, custom writes, failure and reset, not the picker confirmation itself.

Do not run the installer or uninstaller for testing against an existing user installation. Installed launch, uninstall behavior and WebView2-missing fallback require a disposable Windows environment.
