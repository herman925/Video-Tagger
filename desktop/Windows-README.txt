Video Tagger 0.2.0 — Windows x64
==========================================

Extract the entire ZIP to a folder on your computer before running it.

Installer ZIP: Run the supplied -setup.exe. The installer is written to install
for the current Windows user only. It needs internet access only if it has to
fetch Microsoft's Evergreen WebView2 Runtime. Uninstall from Windows Settings >
Apps. Exports are stored outside the installation folder; back up your work.

Portable ZIP: Run video-tagger.exe from the extracted folder. No installation
of Video Tagger is required. The app uses the same per-user settings as the
installed edition; it does not carry settings around in the ZIP.

Both editions require Windows x64 and the Microsoft Edge WebView2 Evergreen
Runtime, normally present on Windows 11. If missing, get Evergreen from
https://developer.microsoft.com/microsoft-edge/webview2/#download-section
or ask your administrator. The portable ZIP does not include WebView2.
Once WebView2 is present, local media works offline. Select Choose local file
to open a video or audio file. Local media starts with the picture hidden.
For files with a video track, Switch to Video Mode shows the picture without
reloading. Hiding the picture does not disable video decoding. Codec support depends on Windows and
WebView2.

For YouTube, paste an HTTPS link to one embeddable video and select Open YouTube.
YouTube needs internet access and uses video mode. Use the official video frame
to play, pause, change speed or adjust sound. If the frame is hidden, covered or
too small, playback pauses. Show the whole frame and press Play again. To mark,
use Video Tagger's buttons outside the frame. To seek, select an interval time
or use Playback > Jump to time. Wait for the player to confirm the seek.

The embedded player uses official YouTube controls. Whether the HTTPS referrer
from the hosted player satisfies YouTube's client identity requirements for
this unsigned, unpackaged Windows app is unconfirmed.

These packages are unsigned. Windows SmartScreen or organizational policy may
warn or block them. Check your ZIP against the supplied SHA256SUMS and follow your
organization's rules. Do not turn off protection to launch this app.

Keep or edit the Recording ID. In Workbench, use Mark Start and Mark End, edit
tags, languages and remarks, then choose Add Interval. Cancel clears the draft.
View > Focus view gives the player more room. Use Edit draft or Review there.
In Tag list, select a time to seek, edit the row, or confirm Delete to remove
it. Tag summary shows counts. View also contains the theme and interface language settings.
Open Help > Keyboard Shortcuts for keys that work when Video Tagger has focus.

Choose Save session beside the Recording ID or File > Save session (.json).
Add any draft you want to keep first. Choose a location and check the saved
path. If newer edits are still unsaved, save again. To resume, choose Resume
session (.json) on the opening screen or File > Open session (.json). The app
reuses a matching open recording, asks for the original local file by filename,
or reconnects to the YouTube video by ID. For an older session with no source,
choose the original recording.

File lets you open another local file, YouTube link or JSON session. Once the
replacement is ready, the app asks before discarding unsaved edits or a draft.
Canceling, declining or failing to open the replacement keeps your recording,
ID, rows and draft. Save explicitly before closing. Crash recovery and
automatic session saves are outside this protection.

Browse tags searches reusable tags and labels from this session. Create saves
a new label to the local library and immediately selects it in the draft.
Manage tags lets you add a tag, rename or archive it using its More button,
and restore it under More > Archived tags. Existing intervals retain their
original labels. Remove from library permanently removes a reusable tag,
not the labels or scores in a draft or existing session. Use More > Load
starter tags for General, Legacy codes, Original CLASS K–3, or CLASS 2nd
Edition Pre-K–3rd. The Traditional Chinese CLASS labels are working
translations, not official wording. Choose Start blank to leave an empty
library unchanged. The library persists in the local WebView2 profile.

Use Score scale to set the minimum, maximum and increment and optionally give
each selected interval label a score. A score of zero is different from
a blank score. Exports add score columns only for labels with scores.

More > Import tag pack accepts a UTF-8 JSON file with this structure:
  {"version":1,"tags":["Observation","Response"]}
Use 1 to 256 labels, up to 120 characters each and 64 KiB per file. Invalid
packs add nothing. Repeated imports keep existing spellings and archived tags.

File > Export Excel (.xlsx) and Export CSV require a Recording ID and at least
one added interval. Both save to %USERPROFILE%\Video Tagger\Exports by default.
Choose folder changes the location for both formats. Use default folder resets
the choice without moving files. Duplicate names get a numbered suffix. If the
app cannot prepare the file in the selected folder, use Choose folder and retry
or Use default folder and retry. These actions retry the original export only
after you choose a destination. Cancel retry discards the pending export.
Check File for the saved path or suggested next steps.

The shared spreadsheet directory setting lives in %APPDATA%\com.videotagger.desktop.
WebView2 stores its local profile (including theme) under
%LOCALAPPDATA%\com.videotagger.desktop by default. Removing the portable folder
does not remove settings or exports.

Video Tagger is free for non-commercial use only; commercial use is not
permitted (see the bundled LICENSE). Modified or redistributed copies must
keep the following Required Notice line:

Required Notice: Copyright 2026 Herman Chan (https://github.com/herman925/Video-Tagger)

Bundled third-party libraries keep their own licences, listed in
ThirdPartyNotices.txt. Shared WebView2
is provided separately by Microsoft under Microsoft's terms.
Source for this version: https://github.com/herman925/Video-Tagger/tree/v0.2.0
