# Where I and O work while tagging

Keep **Mark Start** and **Mark End** beside the player, outside its bounds. Use I/O while the workbench has focus. We found no supported way for this Windows app to mark on plain I/O inside the official player while preserving its keyboard controls and typing. The browser focus boundary was reproduced with live playback. Both Windows editions still need a native focus check. [Issue #16 and owner comment](https://github.com/herman925/Video-Tagger/issues/16)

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

## Installed and portable acceptance

Run this sequence separately in each exact package with guest OS input. Record package SHA, WebView2 version, focused control, pending mark and interval count. Windows Sandbox was absent locally and this account lacked Hyper-V guest access.

The browser observations above used the workflow at `4cddb32`, where Mark End added a row. In a build containing #9, Mark End records the draft endpoint. For each valid pair in the steps below, verify that the row count stays the same until you activate **Add Interval**, then increases by exactly one.

1. Open the generated clip, enter a fixture VID and play in video mode. Press I, wait for time to advance, then O. Repeat after clicking the picture. Expect two intervals. Type `io ` in Remarks and verify the count stays at two.
2. Open the official sample, start playback and confirm the clock advances. Mark one interval from the workbench. Click the live child. Press I and O separately and record the focus and mark state after each. Check K, Space on a play/pause control, and an arrow on the seek bar. Player behavior and typing should remain available without adding marks.
3. Tab or Shift+Tab back to the marking controls. Check visible focus and activate the pair with Enter, then with the pointer. Expect one new interval per pair. After seeking, wait for the clock to advance before marking. In one browser run a buffering timestamp moved backwards and the workbench correctly rejected the end time. Record a blocked playback or focus return as a failed or untested step.
