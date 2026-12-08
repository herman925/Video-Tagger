# Video Tagger 0.1.6 browser verification

Recorded from product commit `12d32bef3d3a56d9d6d625023fe299a40bc36a87` in fresh Chrome and Edge profiles at 1280 × 800 and 440 × 700. Windows-staged views show the packaged frontend running in a browser. The recordings, session filenames, notes and tags in these images are synthetic.

The browser run passed 900 assertions over 30 scenarios. The live YouTube test measured an advancing clock and inspected the pixels of the color-bar video. Eight browser restarts checked that the library, recent sessions and locale persisted. The file-picker test supplied a real browser file handle through a test chooser.

| View | Dimensions | SHA-256 |
|---|---|---|
| [Launcher desktop](01-launcher-desktop.png) | 1280 × 800 | `6065d23e65a35280124af090781ea190379a849c16a1619c5b8a3bcad887b936` |
| [Launcher narrow](02-launcher-narrow.png) | 440 × 700 | `c4e1b90c6433f5a38d2fa0969c2a4a6aa82305e6461ab4abdf1991925ce942ee` |
| [Workbench desktop](03-workbench-desktop.png) | 1280 × 800 | `d8ee5d92bbbb1cc2b1c005301e9e50667c4b00d004d3069123332bbfc15b2bce` |
| [Workbench narrow](04-workbench-narrow.png) | 440 × 700 | `59ad14d06cb12c4f675900b0963010ec734c112d7f54dae78335b7d16283482c` |
| [Focus desktop](05-focus-desktop.png) | 1280 × 800 | `0cc9ca24d3d195e905ce228f3c075de1d2887770f90585d352d4995b151d6751` |
| [Focus narrow](06-focus-narrow.png) | 440 × 700 | `cd9ad87f91ed9331ca8f29fac2a80d58e4cbda110a9ea45e0dbf37c3e99abad0` |
| [Review open](07-review-open.png) | 440 × 700 | `7dd492bb22ed77364cc4e15f2798ee727d5612cc777558a4fcb71e361df3a305` |
| [Dark audio](08-dark-audio.png) | 1280 × 800 | `925ac1316fcc863bff7cb994637ea32d3e7d00bfee12501bf4fa9c1d4657b732` |
| [Empty library](09-empty-library.png) | 1280 × 800 | `3aaec5394dd851253c8df629ca77f211b8c753a55ca23cc6287632ce9f2e19d3` |
| [Library desktop](10-library-desktop.png) | 1280 × 800 | `eabc80de5af9340c697e9cb9e243ef8db271c796f0852f58133f67f5b918fcb7` |
| [Library narrow](11-library-narrow.png) | 440 × 700 | `8d0a368053d3a31972693c5714ba8064e783a381a25616350b90c1fe8317fb2f` |
| [Traditional chinese](12-traditional-chinese.png) | 1280 × 800 | `fd59c92533b2c7ee3d89c4e3a960739d24464479e1e40f3c267140312c8cb237` |
| [Simplified chinese](13-simplified-chinese.png) | 440 × 700 | `81cd2ad2a1f4f98a678dd1062ef3291d071bd970e7d9c3e2465f2d689a244ebe` |
| [Recent after restart](14-recent-after-restart.png) | 440 × 700 | `d38f11b4ba54a30c1aaed6f943d39651b3a73e9dc907ddfa315a94c2f02a2c7f` |
| [Empty library narrow](15-empty-library-narrow.png) | 440 × 700 | `f49b5731c683d7770a0831bf07ee4c603f99b17332f0c259278fa63eeab87135` |
| [Picker desktop](16-picker-desktop.png) | 1280 × 800 | `f715540cb37f2e7febb3797b61e2a8969d2d868a620ac17965714d2d5b512baa` |
| [Picker narrow](17-picker-narrow.png) | 440 × 700 | `bfc3f0392b04088a3aad5a752f19cb384b8416b37fee6909cef3c44f3ca48ee6` |
