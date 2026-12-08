import assert from 'node:assert/strict';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = join(root, 'desktop', 'generated');
const fonts = JSON.parse(await readFile(join(root, 'fonts/manifest.json'), 'utf8'));
const assets = [
  'css/typography.css', ...fonts.flatMap(({ font, license }) => [font, license]),
  'audioControls.js', 'data/preset_tags.txt',
  'css/main.css', 'css/tagging.css', 'css/video.css', 'css/modern.css',
  'css/tags.css', 'css/tagsummary.css', 'css/shortcut_help.css', 'css/modals.css',
  'css/compact-controls.css', 'css/workbench.css',
  'js/core/namespace.js', 'js/core/messages.js', 'js/core/i18n.js', 'js/player/state.js', 'js/player/dom.js', 'js/player/timeline.js',
  'js/player/controller.js', 'js/core/utils.js', 'js/tagging/tag.js', 'js/tagging/tagsummary.js',
  'js/tagging/xlsx.js', 'js/tagging/export.js', 'js/tagging/save.js', 'js/core/shortcut.js', 'js/core/shortcut_help.js', 'js/core/workspace.js', 'js/core/main.js',
];
const read = (path) => readFile(join(root, path), 'utf8');
const change = (html, pattern, replacement) => {
  assert.match(html, pattern, `Desktop staging needs updating: ${pattern}`);
  return html.replace(pattern, replacement);
};

let html = await read('index.html');
html = change(html, /<title>Video Tagger App<\/title>/, '<title>Video Tagger for Windows</title>');
html = html.replace(/^\s*<(?:link|script)\b[^>]*(?:href|src)="https:\/\/[^>\n]*>(?:<\/script>)?\r?\n/gm, '\n');
html = change(html, /Upload a local video or provide a YouTube link to start tagging intervals effortlessly\./,
  'Open a local video or audio file, or tag a YouTube video in the existing video frame.');
html = change(html, /Load Local Video/, 'Open local media');
html = change(html, /accept="video\/\*"/, 'accept="video/*,audio/*"');
html = change(html, /<div class="hero-field">\s*<label class="hero-label" for="youtube-url">[\s\S]*?<\/div>\s*<div class="hero-submit">[\s\S]*?<\/div>/,
  `<form id="desktop-youtube-form" class="hero-field" novalidate>
              <label class="hero-label" for="desktop-youtube-url">YouTube link</label>
              <input type="url" id="desktop-youtube-url" class="hero-input" placeholder="https://www.youtube.com/watch?v=…" aria-describedby="desktop-youtube-help desktop-youtube-open-status">
              <p id="desktop-youtube-help">Connects to YouTube and plays in the video frame. Local files stay in this workbench.</p>
              <button type="submit" id="desktop-youtube-open" class="hero-btn-primary">Open YouTube</button>
              <p id="desktop-youtube-open-status" role="status"></p>
            </form>`);
html = change(html, /<script src="js\/player\/youtubeController\.js"><\/script>/, '<script src="desktop-youtube.js"></script>');
html = change(html, /<div id="youtube-container" hidden><\/div>/,
  '$&\n            <div id="desktop-youtube-frame" role="region" tabindex="-1" aria-label="YouTube video frame"><p id="desktop-youtube-frame-note">Loading YouTube…</p></div>');
html = change(html, /<div class="bench-mode-actions">/,
  '<p id="desktop-youtube-status" role="status"></p>\n            $&');
html = change(html, /<div id="video-layout" class="tagging-grid">/,
  '<p class="bench-hint desktop-youtube-resize"><a href="#desktop-youtube-frame">Bring the video and marking controls into view</a></p>\n      $&');
html = change(html, /<script src="js\/tagging\/export\.js">/, '<script src="desktop-export.js"></script>\n  <script src="js/tagging/export.js">');
html = change(html, /<link rel="stylesheet" href="css\/workbench\.css">/,
  '$&\n  <link rel="stylesheet" href="desktop.css">');
html = change(html, /(<div class="spreadsheet-actions">[\s\S]*?)(\s*<\/div>)/, `$1
                <button id="choose-csv-folder" type="button" class="btn-outline">Choose folder</button>
                <button id="reset-csv-folder" type="button" class="btn-outline">Use default folder</button>$2`);
html = change(html, /Your browser chooses the download location\./, 'Checking spreadsheet folder…');
// Tauri hashes the script assets; do not allow arbitrary inline scripts.
const inline = /<script>\s*([\s\S]*?)<\/script>/;
const init = html.match(inline)?.[1];
assert.ok(init);
html = change(html, inline, '<script src="bench-init.js"></script>');
assert.doesNotMatch(html, /<script(?! src="[\w./-]+"><\/script>)|(?:src|href)=["']https?:/i);

const copied = [...assets, 'desktop-export.js', 'desktop-youtube.js', 'desktop.css'];
const included = new Set([...copied, 'bench-init.js']);
for (const [, resource] of html.matchAll(/<(?:script|link|img|source)\b[^>]*?\s(?:src|href)=["']([^"']+)["']/gi)) {
  if (resource.startsWith('data:') || resource.startsWith('#')) continue;
  assert.ok(included.has(resource), `Missing from desktop staging allowlist: ${resource}`);
}

// Generated output only. Clear stale assets before copying the allowlist.
await rm(output, { recursive: true, force: true });
for (const path of copied) {
  const to = join(output, path);
  await mkdir(dirname(to), { recursive: true });
  const from = assets.includes(path) ? path : `desktop/${path}`;
  if (path === 'css/modern.css') {
    const css = change(await read(from), /^@import "https:\/\/unpkg\.com\/open-props\/easings\.min\.css";\s*/, '');
    await writeFile(to, css);
  } else if (path === 'js/tagging/export.js') {
    // Apply the release's CSV hook only to the Windows build, not the hosted app.
    const script = (await read(from)).replaceAll('\r\n', '\n');
    const download = /    const blob = new Blob\(\[BOM \+ csv\][^\n]*\n    const url = URL\.createObjectURL\(blob\);\n    const a = document\.createElement\('a'\);\n    a\.href = url;\n/;
    const filename = /^    a\.download = `\$\{base\}\.csv`;$/m;
    const block = script.match(download)?.[0];
    assert.ok(block, 'Desktop staging needs the web CSV download block');
    await writeFile(to, change(script.replace(block, ''), filename, () =>
      `    if (window.videoTaggerDesktop) {\n      return window.videoTaggerDesktop.exportCsv(base, BOM + csv);\n    }\n${block}    a.download = \`\${base}.csv\`;`));
  } else {
    await copyFile(join(root, from), to);
  }
}
await writeFile(join(output, 'bench-init.js'), init);
await writeFile(join(output, 'index.html'), html);
