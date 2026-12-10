# Video Tagger — requirements and workflow for 0.2.0

## Open or resume a recording

Use **Choose local file** for video or audio, **Open YouTube** for an HTTPS link to one embeddable video, or **Resume session (.json)** for a saved session. In the workspace, **File** offers the same three routes. The Recording ID defaults to the filename without its final extension or the YouTube video ID. You can edit it before marking, saving or exporting.

Opening JSON restores the saved ID and added intervals after the recording matches. A local session matches by filename, including the extension. YouTube matches by video ID across supported link formats. If the matching recording is already open, the app reuses it. Otherwise, choose the named local file or let the app reopen the saved YouTube video. For older JSON without a source, choose the original recording.

If an active session has unsaved ID or interval changes, or a draft (marked time, selected tags and their scores, selected languages, or remarks), replacing it requires confirmation. This covers opening local media, a YouTube link, or JSON, including JSON for the current recording. The prompt appears once the replacement is ready. Canceling the chooser, declining replacement, a mismatch, invalid JSON or a media load failure preserves the current source, ID, interval rows and draft. Confirming replacement discards those unsaved changes. After an error, retry or select **Cancel** to return.

## Workbench, Focus and playback

**View → Workbench** places the editor beside the player on wide screens and review below. **View → Focus view** gives the player more room. **Edit draft** expands the compact editor and **Review** opens the list or summary below the player. Changing views preserves playback and edits. **View** also contains the theme and interface language (English, Traditional Chinese and Simplified Chinese).

Local media starts in audio-only mode. For a ready file with a video track, **Switch to Video Mode** shows the picture and **Switch to Audio Mode** hides it, keeping position, play/pause state and tags. YouTube stays in video mode on web and Windows.

**Playback** offers play/pause, jump, speed, volume and mute where the player supports them. **Jump to time** focuses a field accepting seconds, `MM:SS.mmm` or `HH:MM:SS.mmm`. Press `Enter` or choose **Go**. On Windows YouTube, use the official frame for play/pause, speed, volume and mute. Jump, timeline and row timestamps can seek from Video Tagger. Keep the full frame visible and wait for a seek to be confirmed before marking. If the frame becomes hidden, covered or too small, show it again and resume playback in the frame.

## Capture and review

1. With a ready recording and a Recording ID, select **Mark Start**, then play or seek and select **Mark End**. Seeking keeps captured times fixed. If the end precedes the start, seek forward and mark the end again.
2. When the interval editor is wide, click a tag to select or deselect it. In compact layouts, use **Browse tags** to open the searchable picker. Use **Find or create a tag** to search or create and select a reusable tag inline. **Manage tags** opens the local library for team pack import, starter tags, renaming and archiving. Select any combination of Cantonese, English and Mandarin, and enter optional remarks. **Add Interval** commits the completed draft to the list, timeline and summary. **Cancel** clears the draft.
3. Select **Tag list** to see the interval count and rows. Each row has separate start and end buttons for seeking. Its tags, languages and remarks open their respective editors. Deleting a row requires confirmation. On the timeline, select an interval to seek to its start. Where intervals overlap, choose the one you want.
4. Select **Tag summary** for label counts in descending frequency. An unlabeled interval counts as `9999`. The list and summary are separate review tabs, also available under **View**.

**Scores are optional.** Enter a score next to each selected label in the interval editor. The same label can have a different score on another interval. Blank means no score; `0` is a score when the scale allows it. You can change the minimum, maximum and increment under **Score scale** in the interval editor. The starter scale is 1–7 in steps of 1; decimal steps are counted from the minimum. Applying a new scale doesn't change old scores. Select an interval's tags in **Tag list** to edit its scores. If a saved score is outside the current scale, you can keep it unchanged, clear it, or replace it with a score on the new scale.

## Keyboard and focus

| Where focus is | Keys and action |
| --- | --- |
| Menu button | Use `Tab` to reach the menus. Left/Right moves between menus. `Enter`, `Space` or Down opens one. Up/Down moves between command buttons. `Escape` closes the menu and returns focus to its button. |
| Workbench | `I` marks start and `O` marks end. `Space` plays or pauses where supported. Left/Right seeks 5 seconds, Alt + Left/Right seeks 1 second and Ctrl + Left/Right seeks 30 seconds. |
| Focused action button | `Enter` or `Space` activates the button. Keyboard activation of Mark Start moves focus to Mark End, then to Add Interval after marking the end. Adding or canceling this way returns focus to Mark Start. |
| Review tab | Left/Right switches list and summary. Home/End selects the first/last tab. In Focus view, opening **Review** focuses the selected tab. Escape from the review panel returns focus to **Review**. |
| Help | Choose **Help → Keyboard Shortcuts** or press `?` on the workbench. `Tab` stays in the dialog. `Escape` closes it and restores focus. |

Text fields, selectors, IME composition, open menus and dialogs keep their own keys. The YouTube frame also handles its own keys. Move focus back to Video Tagger for marking shortcuts or activate its marking buttons directly.

## Session files and spreadsheets

**Save session** beside the Recording ID or **File → Save session (.json)** writes `videoSource`, `vid` and added `tags` (start, end, label, languages, remarks and any scores). `scoreScale` holds the minimum, maximum and increment when configured or used. Older sessions open with the starter scale and no scores. Add a draft first to include it. The status beside the ID distinguishes a new, saved or edited session and flags a draft. A confirmed write shows the saved filename or Windows path. Canceling or failing to save keeps edits unsaved. A browser-managed download reports a request only. Verify it in Downloads. Edits made during a save require another save.

The replacement check runs when you open another recording or session. The browser can warn on navigation or close. Save explicitly before reloading or quitting, including on Windows. Automatic session saving, draft recovery after a crash and guaranteed protection on exit are outside the replacement check.

**File → Export CSV** and **File → Export Excel (.xlsx)** require a Recording ID and at least one added interval. Each row starts with `Video Source`, `VID`, start/end seconds and formatted timestamps, followed by Cantonese, English and Mandarin, then one column per used tag sorted by label, and finally `Remarks`. Language and tag indicators are 0 or 1. Each scored tag has a score column directly after its indicator; absent scores produce blank cells. Exports with no scores keep the original layout. Blank remarks export as `9999`. Spreadsheet exports leave session save status unchanged. Windows shows the export path under **File**. **Choose folder** and **Use default folder** apply to both formats. If the app cannot prepare the file in the selected folder, choose a new folder and retry, use the default folder and retry, or cancel. The retry uses the original export.

## Technical notes

Local playback uses HTML5 media with Plyr or native controls. Web YouTube uses the IFrame API and Windows embeds the hosted player in WebView2. The timeline and summary share the added interval data in `_timelineTags`. Timestamps are displayed to milliseconds. Chrome and Edge are the primary browser targets.

## Optional advanced features

- Drag markers to adjust timestamp
- Filter/search tags
- Multi-user collaboration
