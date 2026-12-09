Video Tagger 0.1.71 — Windows x64 portable + optional cleanup
==========================================================

Extract the ZIP to a folder you control. Run video-tagger.exe to tag local
files. No installation is needed. See Windows-README.txt when included for
version-specific notes on the portable app and online playback.
The app requires Microsoft's shared Evergreen WebView2 Runtime, normally present
on Windows 11, and can work offline after that runtime is present. The runtime
is not included; see https://developer.microsoft.com/microsoft-edge/webview2/.

These executables are unsigned. Windows SmartScreen or your organization's
security policy may warn or block them. Verify the ZIP against the accompanying
SHA256SUMS. Do not disable protection or bypass a policy to run either program.

Optional cleanup
----------------
Close the portable and installed copies of Video Tagger first, and leave them
closed. Open video-tagger-cleanup.exe as your normal Windows user. It shows the
exact eligible files and their locations before doing anything. Type DELETE and
press Enter to remove only those files. Press Enter without typing DELETE to
cancel, or close the window. From a terminal use:

    .\video-tagger-cleanup.exe --dry-run

The utility accepts no folder or unattended-delete arguments. If it cannot
read a setting safely, sees an unfamiliar format or folder, encounters a lock,
or detects Video Tagger running, it skips the unsafe location or stops and says
why. If a cleanup reports any error, run another dry run before retrying.

Portable and installed Video Tagger share current-user data. Eligible files:
- %APPDATA%\com.videotagger.desktop\csv-folder.json (the remembered CSV folder).
  Removing it resets the preference, not the CSVs themselves.
- In %LOCALAPPDATA%\com.videotagger.desktop\EBWebView\Default: recognized
  History/legacy rollback journal, browser Preferences/Secure Preferences,
  and recognized entries in GPUCache and Code Cache. A database with a
  WAL/SHM sidecar, an ambiguous cache group, or an unfamiliar format is kept.

This is a targeted cleanup, not a complete profile wipe. It leaves every
folder in place and preserves unknown files, cookies, local and session
storage (which can include the theme), and all other profile databases/caches.
Some files may be recreated next time you launch the app. A custom CSV folder
inside either app-data root is protected, and its preference is retained. If
needed, move/back up exports and select a regular folder outside app data in
Video Tagger before retrying; never manually wipe a folder containing work.

The tool does not remove user media; CSVs (including the default location
%USERPROFILE%\Video Tagger\Exports); saved JSON sessions; installed binaries;
other apps or users; the registry; or shared WebView2. It never deletes the
extracted program folder. To remove the portable program, close both programs,
back up any media/exports in the extraction folder, and manually delete the
extracted executables and accompanying documentation you no longer want. This
does not uninstall an installed copy; use Windows Settings > Apps for that.

In Video Tagger, Export CSV needs a VID and at least one interval. Save session
and Load session use separate JSON files. Load restores tags and metadata, not
the media file. Save work before going Home or changing media.

See ThirdPartyNotices.txt for the application and shared dependency licenses.
