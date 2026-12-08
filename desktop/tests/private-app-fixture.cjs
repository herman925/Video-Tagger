const path = require('node:path');
const desktopRoot = path.join(__dirname, '../generated');
const webRoot = path.join(__dirname, '../..');

const content = { '.html':'text/html', '.css':'text/css', '.js':'text/javascript', '.txt':'text/plain' };
// Playwright fulfills only these exact URLs, without opening a listening socket.
const sharedAssets = [
  'index.html', 'audioControls.js', 'data/preset_tags.txt',
  'css/main.css', 'css/tagging.css', 'css/video.css', 'css/modern.css', 'css/tags.css',
  'css/tagsummary.css', 'css/shortcut_help.css', 'css/modals.css', 'css/compact-controls.css', 'css/workbench.css',
  'js/core/namespace.js', 'js/player/state.js', 'js/player/dom.js', 'js/player/timeline.js',
  'js/player/controller.js', 'js/core/utils.js', 'js/tagging/tag.js', 'js/tagging/tagsummary.js',
  'js/tagging/export.js', 'js/tagging/save.js', 'js/core/shortcut.js', 'js/core/shortcut_help.js', 'js/core/main.js',
];
const desktopUrl = 'https://desktop.fixture.test/';
const webUrl = 'https://web.fixture.test/';
const files = new Map();
function allowAssets(base, root, assets) {
  files.set(base, path.join(root, 'index.html'));
  for (const asset of [...sharedAssets, ...assets]) files.set(base + asset, path.join(root, asset));
}
allowAssets(desktopUrl, desktopRoot, ['desktop-youtube.js', 'desktop-export.js', 'desktop.css', 'bench-init.js']);
allowAssets(webUrl, webRoot, ['js/player/youtubeController.js']);

async function routeAppAssets(context) {
  await context.route('**/*', route => {
    const file = files.get(route.request().url());
    if (!file || route.request().method() !== 'GET') return route.abort();
    return route.fulfill({ path: file, contentType: content[path.extname(file)] });
  });
}

module.exports = { routeAppAssets, desktopUrl, webUrl };
