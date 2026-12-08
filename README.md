# Video Tagger

Video Tagger lets you mark the start and end of a segment in a recording and add labels, languages, and notes. It was developed for The Education University of Hong Kong's KeySteps@JC programme.

## Open Video Tagger

- [Web app](https://herman925.github.io/Video-Tagger/): Open it in Chrome or Edge. No installation needed.
- [Windows x64 prerelease (v0.1.0)](https://github.com/herman925/Video-Tagger/releases/tag/v0.1.0): Choose **Installer** for per-user setup or **Portable with Cleanup** to run without installing Video Tagger. Extract the whole ZIP, then run the setup `.exe` or, for portable, `video-tagger.exe`.

Both Windows packages need the [Microsoft Edge WebView2 Evergreen Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). The packages are unsigned, so Windows or your organization may warn or block them. Check the ZIP against `SHA256SUMS` on the release page and follow your organization's rules.

The optional portable cleanup tool previews which app settings and WebView2 files it can remove and asks you to confirm. It does not uninstall the app or wipe the whole profile. It leaves your media, spreadsheet exports, and JSON sessions in place.

In the current source, the language selector in the header offers **English**, **繁體中文** and **简体中文**. You can switch languages while marking an interval. The workbench remembers your choice on this device and preserves shortcut keys, recording IDs, tags, remarks and export values. The linked Windows v0.1.0 packages predate the language selector.

## Tag a recording

1. Open a local video, or paste a YouTube link and select **Open** (**Open YouTube** on Windows). YouTube needs internet access and a video that allows embedding. On Windows, keep the YouTube player visible while tagging.

   Local files start in audio-only mode with the picture hidden. In the current source, **Switch to Video Mode** and **Switch to Audio Mode** work without a password once the local file is ready. The linked Windows v0.1.0 packages predate this change. On Windows, **Open local media** also accepts audio files.
2. Keep the suggested **Recording ID** or enter your own. Local files use the filename without its last extension. YouTube recordings use the video ID. Select **Mark Start** (`I`) and **Mark End** (`O`) to capture the endpoints. You can seek through the recording and edit labels, spoken languages (Cantonese, English, or Mandarin) and remarks before or after marking the end. Select **Add Interval** to add the draft to the tag list, or **Cancel** to discard the draft.
3. In the **Tag list**, click a start or end time to jump back to it. You can edit labels and remarks there. Open **Keyboard Help** for more shortcuts.
4. Choose **Export Excel (.xlsx)** for a workbook, **Export CSV** for a CSV file, or **Save session** for editable JSON. Each includes the intervals you have added. To resume, open the same recording, choose **Load session** and select the JSON file to restore the tags and recording details. Add or cancel any draft and save before going Home or changing recordings.

Spreadsheet export needs a Recording ID and at least one added interval. Each interval gets a row with the source (local filename or YouTube link), VID, start and end times in seconds and `HH:MM:SS.mmm`, and `0`/`1` columns for each language and each label used. Empty remarks export as `9999`.

In Excel workbooks, IDs, labels, and remarks are text cells. Seconds and indicator columns are numeric. The web app downloads the chosen spreadsheet. On Windows, it saves to `Video Tagger\Exports` in your Windows user folder by default. Use **Choose folder** to change the location for both formats.

**Save session** opens a file picker on Windows and in browsers that support it. Choose a location for the editable JSON file. After saving, the app shows its filename or, on Windows, its full path. If your browser manages the download, check the suggested filename in your browser’s **Downloads** before closing the app.

## Run from source

The web app is plain HTML, CSS, and JavaScript. From the repository root, run `python -m http.server 8000`, then visit `http://localhost:8000` in Chrome or Edge. No build step is needed. Use the [player test page](test-player.html) to check local and YouTube playback without the tagging tools or timeline. See [requirements.md](requirements.md) for the original design notes.

For Windows builds, see the [Windows guide on main](https://github.com/herman925/Video-Tagger/blob/main/desktop/README.md). The [guide at v0.1.0](https://github.com/herman925/Video-Tagger/blob/v0.1.0/desktop/README.md) documents the source used for the published ZIPs. The Windows app uses a [separately hosted YouTube player](https://herman925.github.io/Video-Tagger/desktop-player/v1/).

The release page describes what was tested: inline YouTube tagging was tested on the shipped portable executable. Local audio was checked separately in a headless test, not on that exact executable. Setup, installed launch, uninstall, and full live isolation were not tested. The in-app player’s compliance with YouTube’s desktop client identity requirements is unconfirmed.
