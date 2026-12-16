# Video Tagger

Video Tagger lets you mark segments in video or audio recordings and add tags, scores, spoken languages, and notes. It was developed for The Education University of Hong Kong's KeySteps@JC programme.

## Open Video Tagger

**[Open the web app](https://herman925.github.io/Video-Tagger/)** in Chrome or Edge. No installation needed.

**Windows x64: [stable release v0.2.0](https://github.com/herman925/Video-Tagger/releases/tag/v0.2.0)**

- [Installer ZIP](https://github.com/herman925/Video-Tagger/releases/download/v0.2.0/Video-Tagger-0.2.0-Windows-x64-Installer.zip): Extract the entire ZIP, then run `Video Tagger_0.2.0_x64-setup.exe` to install for the current Windows user.
- [Portable ZIP with optional cleanup tool](https://github.com/herman925/Video-Tagger/releases/download/v0.2.0/Video-Tagger-0.2.0-Windows-x64-Portable-with-Cleanup.zip): Extract the entire ZIP, then run `video-tagger.exe`. You don't need to install Video Tagger. The cleanup tool previews which app settings and WebView2 files it can remove before asking you to confirm. It does not uninstall the app and leaves media, spreadsheet exports, and JSON sessions in place.
- [SHA256SUMS](https://github.com/herman925/Video-Tagger/releases/download/v0.2.0/SHA256SUMS): Use this file to verify the ZIP you downloaded.

Both Windows versions require the [Microsoft Edge WebView2 Evergreen Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). They are unsigned, so Windows SmartScreen or your organization's policy may warn or block them. Follow your organization's rules and don't turn off protection to run the app.

![Video Tagger opener screen showing local media dropzone, YouTube URL loader, and recent JSON sessions](docs/screenshots/01-opener.png)

## Tag and score a recording

1. Select **Choose local file** for video or audio, or paste a link to a single embeddable YouTube video and select **Open YouTube**. YouTube needs internet access. The **Recording ID** starts with the local filename without its last extension, or the YouTube video ID. You can edit it.
2. Choose **Mark Start** (`I`), play or seek to the end of the segment, then choose **Mark End** (`O`). Select tags directly in the editor or use **Browse tags** to search. You can also select any spoken languages (Cantonese, English, or Mandarin) and add remarks.
3. To score a tag, open **Score scale** in the interval editor and set the minimum, maximum, and increment. Enter an optional score next to each selected tag. The same tag can have different scores on different intervals. A blank means no score; zero counts as a score when the scale allows it. Changing the scale doesn't alter existing scores.
4. Choose **Add Interval** to keep the segment. **Cancel** clears just the draft. In **Tag list**, select a timestamp to seek or select a row's tags, languages, or remarks to edit them. **Tag summary** shows counts by label.

![Video Tagger workbench in video mode with timeline intervals, 1-to-7 score scale, language pills, remarks, and tag list](docs/screenshots/02-workbench-tagging-scoring.png)

**View → Focus view** gives the player more room without losing your edits. **View** also offers light and dark themes and remembers your interface language (English, 繁體中文, or 简体中文). Open **Help → Keyboard Shortcuts** or press `?` in the workbench for shortcuts.

Local media starts with the picture hidden. For a file with a video track, **Switch to Video Mode** shows it and **Switch to Audio Mode** hides it without reloading. YouTube stays in video mode. On Windows, use the YouTube frame for play/pause, volume, mute, and speed. Keep the whole frame visible and use Video Tagger's marking buttons or move focus back to the workbench to use shortcuts. After seeking, wait for the player to confirm the position before marking. See the [workflow and keyboard guide](requirements.md) for details.

| Focus view | Dark theme + Audio mode |
|---|---|
| ![Video Tagger Focus view with expanded video player](docs/screenshots/05-focus-view.png) | ![Video Tagger Dark theme in audio-only mode](docs/screenshots/06-dark-audio-mode.png) |

## Manage reusable tags

A fresh library is empty. In **Manage tags → More → Load starter tags**, choose an optional pack or choose **Start blank** to leave an empty library unchanged. Loading a pack adds tags without replacing existing ones. Each pack can be loaded once.

- **Original CLASS K–3** uses the ten dimension labels from the K–3 column in Teachstone's [The CLASS® System](https://info.teachstone.com/hubfs/CLASS-System-Paper-FINAL.pdf?t=1495735615702).
- **CLASS 2nd Edition Pre-K–3rd** uses the ten Pre-K–Third dimension labels from Teachstone's [2nd Edition Crosswalk](https://teachstone.com/wp-content/uploads/2025/09/CLASS-2nd-Edition-Crosswalk_v1.1_Print.pdf).
- **General** contains common labels such as Question and Response. **Legacy codes** contains the bundled research codes.

The CLASS packs are separate, even where dimension names match. They pair English labels with **draft Traditional Chinese translations**, not official wording. They do not include scoring guidance.

![Video Tagger Manage tags dialog showing starter packs and reusable CLASS tags](docs/screenshots/03-manage-tags.png)

Use **Manage tags** to add, rename, or archive reusable tags. Restore an archived tag from **More → Archived tags**. To permanently remove a tag from the library, choose **Remove from library** and confirm. This does not change the labels or scores in drafts or existing intervals. Importing a tag pack can add a removed tag again, but it won't restore an archived tag. The library is stored in your current browser or Windows app profile.

To share tags, choose **Manage tags → More → Import tag pack** and select a UTF-8 JSON file like the [sample team pack](desktop/tests/fixtures/team-tags.json). A pack can contain 1–256 labels, each up to 120 Unicode characters, in a file up to 64 KiB. A rejected pack adds nothing. Tags found only in an open session are available in that session's picker; use **Save … to library** to reuse them in future recordings.

## Save a session or export a spreadsheet

Choose **Save session** to keep an editable `.json` file with the recording details, added intervals, and any scores. Add any draft you want to keep first. Check the saved path on Windows or verify the file in your browser's Downloads. Save again if you made edits during the write.

To resume, choose **Browse session (.json)…** on the opening screen or **File → Open session (.json)…** while tagging. Video Tagger reuses a matching open recording, asks for the original local file by filename, or reconnects to the saved YouTube video by ID. You can also pick a file from **Recent sessions**. If the app can't reopen it directly, choose the named JSON file again.

If you open another recording or session with unsaved edits or a draft, Video Tagger asks before replacing them once the new source is ready. Canceling, declining, or failing to open the replacement keeps your current work. Save before reloading or closing; there is no autosave or crash recovery.

Choose **File → Export Excel (.xlsx)** or **File → Export CSV**. Both require a Recording ID and at least one added interval. Each row contains the source, ID, start and end times, language and tag presence (`0` or `1`), and remarks. Empty remarks export as `9999`. A tag with any scores gets a score column next to its presence column in both formats. Blank scores and recorded zeros stay distinct. If there are no scores, the export keeps the original column layout.

![Video Tagger Tag summary table with the File menu open for saving JSON sessions and exporting CSV or Excel spreadsheets](docs/screenshots/04-summary-and-export.png)

![Exported Video Tagger Excel worksheet showing recording metadata, binary language and tag flags, per-tag scores, and remarks across 24 columns](docs/screenshots/07-exported-dataset.png)

*Screenshots use synthetic classroom observation data.*

CSV uses UTF-8 with a byte order mark so Excel can recognize Traditional and Simplified Chinese. CSV prefixes formula-like text (and text already starting with the marker) with `[text] ` and adds suffixes to distinguish colliding headings. Use `.xlsx` if you want the original text without those CSV changes.

The browser downloads the spreadsheet. On Windows, both formats default to `Video Tagger\Exports` in your Windows user folder. Use **File → Choose folder** to change it. If that folder is unavailable, you can retry the same export in another folder, use the default, or cancel.

## Run from source

The web app is plain HTML, CSS, and JavaScript. From the repository root, run `python -m http.server 8000`, then visit `http://localhost:8000` in Chrome or Edge. No build step is needed. Use the [player test page](test-player.html) to check local and YouTube playback without the tagging tools or timeline.

See the [Windows build guide](desktop/README.md) for build instructions and details about the separately hosted YouTube player. Whether the Windows player meets YouTube's desktop client identity requirements is unconfirmed.

## Licence

Video Tagger is licensed under [PolyForm Noncommercial 1.0.0](https://spdx.org/licenses/PolyForm-Noncommercial-1.0.0.html). It is free to use for non-commercial purposes only. Commercial use is not permitted. Modified or redistributed copies must carry the Required Notice from [LICENSE](LICENSE):

> Required Notice: Copyright 2026 Herman Chan (https://github.com/herman925/Video-Tagger)

Bundled third-party libraries keep their own licences.
