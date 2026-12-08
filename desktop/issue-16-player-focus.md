# Where I and O work while tagging

Keep **Mark Start** and **Mark End** beside the player, outside its bounds. Use I/O while a workbench button or the workbench document has focus. Plain I/O stays with the official player while its WebView has focus. Both Windows editions reproduced this boundary with the live YouTube player. Clicking an adjacent marker returned to the workbench reliably. Keyboard return depended on which player control had focus. [Issue #16 and owner comments](https://github.com/herman925/Video-Tagger/issues/16)

## Playback observations

Private headless Chrome 158.0.8127.108 tested checkout `4cddb32`. Edge 158.0.4370.45 tested the same checkout for local video and the published web app for YouTube. Playwright sent browser keyboard and pointer input. The only key listener used for observation was in the workbench document. The checkout fixture served an explicit list of assets inside the browser, without an HTTP listener. [Published workbench](https://herman925.github.io/Video-Tagger/)

| Focus during the check | Observed result in both browsers |
| --- | --- |
| Local playback, then a click on the picture | A generated 320 × 180 H.264 clip played in video mode. Before clicking, trusted I/O targeted the workbench Play button. Afterwards they targeted the document body. Each pair added one interval, for two total. Typing `io ` in Remarks left the text intact and the count at two. |
| Live YouTube, workbench Play button | On the official API sample `M7lc1UVf-VE`, time advanced and trusted I/O added one interval. Chrome recorded 0.159–0.669 s and Edge 0.163–0.669 s. |
| Same playback, after clicking the picture | The workbench's active element was the YouTube iframe. Its parent received zero keydowns for I, O, K, Space and Right Arrow. I left Mark End disabled, O left the count at one, K paused, Space resumed and Right Arrow sought forward. |
| Returning from YouTube | Tab reached **Mark Start** with visible focus. Enter marked the start and moved focus to **Mark End**. After playback advanced, Enter added the second interval. Clicking the two buttons added the third. The number of Tab stops varied between runs. |

The YouTube embed and media requests succeeded. The prior item 83 report used a cross-origin stand-in and a staged Windows layout. Those results motivated this comparison. Neither that simulation nor desktop Chrome or Edge exercises the packaged child WebView.

## Windows feasibility

The local document owns the shortcut handler. Windows creates a separate Wry child WebView and private profile for the hosted player. The native relay accepts validated session messages from the hosted top-level page. Local CSV permissions belong to the main workbench. [Shortcut handler](../js/core/shortcut.js) · [Child and relay](src-tauri/src/youtube.rs) · [CSV capability](src-tauri/capabilities/local-csv.json)

WebView2's `AcceleratorKeyPressed` covers Ctrl/Alt combinations and keys that do not produce a character. Unmodified I and O fall outside it. `MoveFocusRequested` supports Tab traversal at the edge of a WebView. The IFrame Player API exposes playback events without a raw-key or focused-editor event. Neither interface gives the workbench a supported way to distinguish tagging from typing inside YouTube. [WebView2 controller](https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/win32/icorewebview2controller) · [IFrame API events](https://developers.google.com/youtube/iframe_api_reference#Events)

Keep the player's keyboard handling enabled. YouTube documents I for Miniplayer where available and requires clients to preserve player functionality. Redirecting input or putting a focus-catching layer over the player would compromise those requirements. The button fallback needs neither global hooks nor iframe injection nor additional native permissions. [Keyboard shortcuts](https://support.google.com/youtube/answer/7631406?hl=en) · [Player parameters](https://developers.google.com/youtube/player_parameters#disablekb) · [Developer policies](https://developers.google.com/youtube/terms/developer-policies) · [Embedded player requirements](https://developers.google.com/youtube/terms/required-minimum-functionality)

## Windows package observations

The current-user NSIS installer and the portable ZIP were tested on Windows with WebView2 158.0.4370.61. The native checks used app-scoped Windows pointer and keyboard input, with UI Automation recording focus ancestry, clock, controls and row counts. Both final package checks used product commit `d9c32512`. The longer portable keyboard traversal started at `50ea55ce`, whose playback and focus behavior is identical to the final candidate. The candidate changes the localized help guidance. [Final product commit](https://github.com/herman925/Video-Tagger/commit/d9c32512f20fc2e49204213ac440a781c23b58f1)

The installer ZIP SHA-256 was `2906d14a5d20f5fcb72ebf56ac8ff5acd3d5002f8b16f2c5cc942e9b30e11f4a` and the portable ZIP SHA-256 was `5bd1b6e1d37013f56ec010403a499c7073e7493023a69d5ce3968b61410b3f90`. The installed executable and extracted portable executable were checked separately.

| Check | Windows result |
| --- | --- |
| Local playback | The generated H.264/AAC clip played in both final packages and left the picture, markers and Remarks visible at 440 × 700. In installed, physical I and O with focus on the workbench marker buttons staged a draft. Add committed one row and retained the Unicode remark `安裝覆核`. The earlier portable acceptance also verified I/O with the local fixture. |
| Live YouTube and workbench focus | The official `M7lc1UVf-VE` player advanced in both Windows editions. From the installed workbench marker buttons, physical I/O staged a 52.682–54.227 s draft. The row count stayed at one until Add and then increased to two. The earlier portable acceptance also committed a live I/O interval from workbench focus. |
| Live YouTube and child focus | In both editions, the focused official control was a descendant of `youtube-frame` beneath the separate `YouTube player` document. Pressing I or O left Mark End and Add disabled and the committed count at one. |
| Player Space and Right Arrow | Space on the official **Play video** button resumed both editions. On the focused official **Seek slider**, Right Arrow advanced the installed clock from 11.22 to 16.22 s and moved the provider's slider from 0% to 1%. The detailed portable check advanced from 105.14 to 110.58 s and from 7% to 8%. |
| Player K | Physical K resumed playback in both final packages when the official iframe document held focus after a picture click. Installed held at 27.11 s before K and advanced to 28.21 and 29.11 s afterward. Portable held at 62.03 s and advanced to 63.04 s. With focus on the official seek slider instead, K left the paused installed player paused and the playing portable player playing. |
| Keyboard and pointer return | From the official **Seek slider**, the installed forward route stayed among provider controls for 14 presses and the reverse attempt lost the test window's foreground before reaching Mark Start. The portable forward attempt lost the window's foreground after four child stops and its reverse stayed inside provider controls after 23 presses. An earlier portable run returned to Mark Start after seven Shift+Tab presses from a different starting control. Clicking the adjacent workbench markers staged a draft in both editions. At 440 × 700 in the final portable build, pressing Enter on the focused Mark End moved focus to Add Interval without scrolling. A second Enter committed the draft while the official picture stayed at 397 × 246 and the clock advanced. |

`MoveFocusRequested` remains a supported event at a Tab boundary. The observed traversal depends on the official player's starting control and current set of Tab stops, so the workbench help points to the adjacent markers. Once workbench focus is on a marker or its document, I/O is available and **Add Interval** commits the draft.
