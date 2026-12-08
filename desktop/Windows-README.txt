Video Tagger 0.1.0 — Windows x64 prerelease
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
Once WebView2 is present, local media works offline. For YouTube, choose Open
YouTube, paste an HTTPS link to one video and click Open YouTube. Use the official
controls in the existing video frame; keep the whole frame visible while tagging. Mark Start
and Mark End in Video Tagger, then click a tag time to seek back. Save your work
before going Home to change sources. YouTube needs internet and does not play in
audio-only mode. If the player is hidden, covered or too small, it pauses;
press Play again once the full frame is visible. Some videos cannot be embedded.

The embedded player uses official YouTube controls. Whether the HTTPS referrer
from the hosted player satisfies YouTube's client identity requirements for
this unsigned, unpackaged Windows app is unconfirmed.

These packages are unsigned. Windows SmartScreen or organizational policy may
warn or block them. Verify SHA256SUMS from the release page and follow your
organization's rules. Do not turn off protection to launch this app.

Open a supported local video or audio file. Picture is hidden by default;
use the existing video mode control to show it. This does not disable video
decoding. The available codecs depend on Windows and WebView2.

Export Excel (.xlsx) and Export CSV need a VID and at least one interval. Both save to
%USERPROFILE%\Video Tagger\Exports, created on the first successful write attempt.
Use Choose folder to remember a different folder; Use default folder resets the
choice without moving files. Exports with the same name get a numbered suffix.
A missing custom folder does not redirect exports to the default. The app shows
the full saved path or an error with suggested next steps. Use Save session to keep editing later.

Use Save session to choose a location for the editable JSON file. The app shows
the full path after saving. To resume, open the recording, then choose Load
session and select that JSON file to restore your tags, times, and remarks.
Save your work before going Home or changing media.

The shared spreadsheet directory setting lives in %APPDATA%\com.videotagger.desktop.
WebView2 stores its local profile (including theme) under
%LOCALAPPDATA%\com.videotagger.desktop by default. Removing the portable folder
does not remove settings or exports.

See ThirdPartyNotices.txt for locked application dependencies. Shared WebView2
is provided separately by Microsoft under Microsoft's terms.
