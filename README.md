# Video Tagger

Video Tagger lets you mark the start and end of a segment in a recording and add labels, languages, and notes. It was developed for The Education University of Hong Kong's KeySteps@JC programme.

## Open Video Tagger

- [Web app](https://herman925.github.io/Video-Tagger/): Open it in Chrome or Edge. No installation needed.
- [Windows x64 releases](https://github.com/herman925/Video-Tagger/releases): Choose **Installer** for per-user setup or **Portable with Cleanup** to run without installing Video Tagger. Extract the whole ZIP, then run the setup `.exe` or, for portable, `video-tagger.exe`.

Both Windows packages need the [Microsoft Edge WebView2 Evergreen Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). The packages are unsigned, so Windows or your organization may warn or block them. Check the ZIP against `SHA256SUMS` on the release page and follow your organization's rules.

The optional portable cleanup tool previews which app settings and WebView2 files it can remove and asks you to confirm. It does not uninstall the app or wipe the whole profile. It leaves your media, spreadsheet exports, and JSON sessions in place.

## Tag a recording in 0.2.0

These instructions describe the 0.2.0 source. Older Windows releases use earlier interfaces. Video Tagger also checks for edits made while a replacement source is loading, adds one-click tags in the wide interval editor, and lets Windows users retry Excel and CSV exports when the selected folder is unavailable.

1. Select **Choose local file** for video or audio, or paste a link to one embeddable video and select **Open YouTube**. YouTube needs internet access. The **Recording ID** starts with the local filename without its last extension, or the YouTube video ID. You can edit it.
2. In **Workbench**, the interval editor sits beside the player on wide screens, with review below. For a larger player, choose **View → Focus view**. Use **Edit draft** and **Review** as needed. Switching views keeps the recording, draft and added intervals. **View** also offers light and dark themes and remembers your interface language (English, 繁體中文 or 简体中文).
3. Choose **Mark Start** (`I`), seek or play to the end, then choose **Mark End** (`O`). Add tags, select any spoken languages (Cantonese, English or Mandarin), and enter optional remarks. **Add Interval** commits the draft. **Cancel** clears just the draft.
4. In **Tag list**, select either timestamp to seek. Select a row’s tags, languages or remarks to edit them, or confirm **Delete** to remove the interval. **Tag summary** shows counts by label. Both are available in **View**.

Local media starts in audio-only mode. For a file with a video track, use **Switch to Video Mode** to show the picture or **Switch to Audio Mode** to hide it again without a password or reload. YouTube uses video mode on both platforms. On Windows, use the YouTube frame for play/pause, volume, mute and speed. Keep the whole frame visible while marking. You can seek from the timeline, a row timestamp, or **Playback → Jump to time**. After a seek, wait for the player to confirm the position before marking.

Open **Help → Keyboard Shortcuts** or press `?` in the workbench. `Space` plays or pauses local media or web YouTube when the workbench has focus. On a focused button, `Space` or `Enter` activates that button. Menus, text entry (including Chinese input) and the YouTube frame handle their own keys. To mark from YouTube, move focus back to Video Tagger or click its marking buttons.

## Reusable tags

Choose a tag directly in the interval editor when the window has room, or open **Browse tags** for the full picker. Search for a name, select a match, or choose **Create** to save a new reusable label and select it immediately. Choose a selected label again to remove it from the draft. A label found only in an open JSON session appears in that session’s picker. Choose **Save … to library** to use it in future recordings.

**Manage tags** opens the local library. Choose **Add tag**, or use a row’s **More** button to rename or archive a tag. **More → Archived tags** lets you restore it. To permanently remove a tag from either list, choose **Remove from library** and confirm. Removing a tag does not change labels in drafts or existing intervals, including in JSON, CSV and Excel. Reimporting a JSON tag pack can add a removed tag back; it does not restore archived tags. The library is stored in the current browser or Windows app profile and persists when you close and reopen the app. Clearing that profile’s site data removes its library.

A fresh library is empty. **Load starter tags** offers four optional packs, each added once. **Start blank** closes the starter chooser without changing the library. It is shown only when the library has no active or archived tags. Adding a pack never replaces existing tags.

- **General** contains Question, Response, Transition, Follow-up, Clarification and Encouragement.
- **Legacy codes** contains the bundled research codes.
- **Original CLASS K–3** contains the ten dimension labels from the original 2008 K–3 edition. See Teachstone’s [The CLASS® System](https://info.teachstone.com/hubfs/CLASS-System-Paper-FINAL.pdf?t=1495735615702), K–3 column of its age-level chart. The parenthetical RSP is [Teachstone’s published shorthand](https://info.teachstone.com/blog/regard-for-student-perspectives), not a legacy-code mapping.
- **CLASS 2nd Edition Pre-K–3rd** contains the ten dimension labels from Teachstone’s [2nd Edition Crosswalk](https://teachstone.com/wp-content/uploads/2025/09/CLASS-2nd-Edition-Crosswalk_v1.1_Print.pdf), Pre-K–Third dimension headings. Its Educator Sensitivity and Regard for Child Perspectives labels differ from the original pack’s Teacher Sensitivity and Regard for Student Perspectives.

The two CLASS packs are separate even where dimension names match. Their tags pair the English name with a **draft Traditional Chinese translation pending review**, not official wording, and do not include scoring guidance. You can edit the resulting tags individually; a starter pack stays marked as loaded even if you later change or remove its tags.

To share team terminology, choose **More → Import tag pack** in Manage tags and select a UTF-8 JSON file shaped like this:

```json
{"version": 1, "tags": ["Joint attention", "輪流發言"]}
```

A pack can contain 1–256 labels, each up to 120 Unicode characters, in a file up to 64 KiB. Blank names, reserved spreadsheet headers, control characters, commas, semicolons, double quotes and names starting with `=`, `+`, `@` or `-` are rejected. A rejected pack adds nothing. Importing equivalent names (after trimming, Unicode normalization and conversion to lowercase) keeps the existing spelling. Archived names stay archived. See the [sample team pack](desktop/tests/fixtures/team-tags.json).

## Save, resume or change recordings

Choose **Save session** beside the Recording ID, or **File → Save session (.json)**, to keep an editable copy of the recording details and added intervals. Add any draft you want to keep first. Check the filename or Windows path after saving. If the browser reports a download request, verify the file in **Downloads**. Save again if you edited the session during the write.

Choose **Browse session (.json)…** on the opening screen or **File → Open session (.json)…** while tagging. The app reuses a matching open recording, asks for the original local file by filename, or reconnects to the saved YouTube video by ID. You can drop the matching local file onto the local media card. If an older session has no source, choose the original recording yourself.

**Recent sessions** lists up to eight sessions opened or successfully saved in this profile, most recent first. On Windows, choose the named JSON file again. A browser can resume a file directly when its open or save picker supplied a handle and read permission is still granted. Files with the same name retain separate entries when the browser has a handle for each. Otherwise, browse for the file. Unconfirmed browser downloads do not enter the list.

Use **File** to open another local file, YouTube link or session. If there are unsaved changes or an interval draft, the app asks before replacing them once the new source is ready. Canceling or declining keeps the current recording, ID, intervals and draft. A failed or mismatched selection also leaves them available while you retry. Save explicitly before reloading or closing the app. The replacement prompt does not provide autosave or crash recovery.

For a spreadsheet, choose **File → Export Excel (.xlsx)** or **File → Export CSV**. Both require a Recording ID and at least one added interval. Each row includes the source, VID, start and end in seconds and `HH:MM:SS.mmm`, and a `0`/`1` column for each language and each label used. Empty remarks export as `9999`. In Excel, IDs, labels and remarks are text cells. Seconds and indicators are numeric.

Use **Score scale** to set the minimum, maximum and increment, then optionally score individual labels on an interval. In CSV and Excel, a label with any scores gets a score column next to its 0/1 column. A blank score stays blank; zero is a recorded score. Sessions with no scores keep the existing export format.

CSV downloads use UTF-8 with a byte order mark so Excel can recognize Chinese text. CSV adds a visible `[text] ` prefix to formula-like text and to text already starting with that marker. For a protected data cell, strip exactly one leading marker only if decoding outside a spreadsheet. CSV adds numeric suffixes when column names collide. Use Excel (`.xlsx`) for the original text without CSV markers or suffixes added by this protection.

The browser downloads the spreadsheet. On Windows the default folder is `Video Tagger\Exports` in your Windows user folder. Open **File → Choose folder** to change it for both formats. If the selected folder is unavailable, you can retry the original export in another folder or the default folder, or cancel the retry.

## Run from source

The web app is plain HTML, CSS, and JavaScript. From the repository root, run `python -m http.server 8000`, then visit `http://localhost:8000` in Chrome or Edge. No build step is needed. Use the [player test page](test-player.html) to check local and YouTube playback without the tagging tools or timeline. See [requirements.md](requirements.md) for the workflow and keyboard reference.

For Windows builds, see the [Windows guide on main](https://github.com/herman925/Video-Tagger/blob/main/desktop/README.md). Each release includes source archives for the published version. The Windows app uses a [separately hosted YouTube player](https://herman925.github.io/Video-Tagger/desktop-player/v1/).

For the older v0.1.0 release, inline YouTube tagging was tested on the shipped portable executable. Local audio was checked separately in a headless test, not on that exact executable. Setup, installed launch, uninstall, and full live isolation were not tested. The in-app player’s compliance with YouTube’s desktop client identity requirements is unconfirmed.

## Licence

Video Tagger is free to use for any non-commercial purpose. Commercial use is not permitted. Modified or redistributed copies must carry the Required Notice line from [LICENSE](LICENSE).

The app is licensed under [PolyForm Noncommercial 1.0.0](https://spdx.org/licenses/PolyForm-Noncommercial-1.0.0.html). Bundled third-party libraries keep their own licences.
