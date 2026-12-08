// Intercept only the published UI assets in a fresh headless browser context.
// The fixture opens no HTTP listener and substitutes synthetic preset data.
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const origin = 'https://video-tagger.test';
const fonts = require('../../fonts/manifest.json');
const common = [
  'css/typography.css', ...fonts.flatMap(({ font, license }) => [font, license]),
  'css/menu.css', 'js/core/menu.js', 'js/core/recent-sessions.js',
  'index.html', 'audioControls.js',
  'css/main.css', 'css/tagging.css', 'css/video.css', 'css/modern.css', 'css/tags.css',
  'css/tagsummary.css', 'css/shortcut_help.css', 'css/modals.css', 'css/compact-controls.css',
  'css/opener.css', 'js/core/source.js', 'css/workbench.css', 'js/core/namespace.js', 'js/core/messages.js', 'js/core/i18n.js', 'js/player/state.js', 'js/player/dom.js',
  'js/player/timeline.js', 'js/player/controller.js', 'js/core/utils.js', 'js/tagging/tag.js',
  'js/tagging/tagsummary.js', 'js/tagging/xlsx.js', 'js/tagging/export.js', 'js/tagging/save.js',
  'js/core/shortcut.js', 'js/core/shortcut_help.js', 'js/core/workspace.js', 'js/core/main.js',
];

async function withWorkbench(staged, run, { channel } = {}) {
  const root = path.resolve(__dirname, staged ? '../generated' : '../..');
  const extras = staged ? ['bench-init.js', 'desktop-youtube.js', 'desktop-export.js', 'desktop.css'] : ['js/player/youtubeController.js'];
  const files = new Map([...common, ...extras].map(file => [origin + '/' + file, path.join(root, file)]));
  const browser = await chromium.launch({ headless: true, channel, executablePath: channel ? undefined : process.env.VT_QA_CHROMIUM });
  try {
    const context = await browser.newContext({ viewport: { width: 1240, height: 880 }, serviceWorkers: 'block' });
    await context.route('**/*', async route => {
      const url = route.request().url();
      if (route.request().method() === 'GET') {
        if (url === origin + '/data/preset_tags.txt') return route.fulfill({ contentType: 'text/plain', body: 'OEP\nCCE\nFixture tag' });
        if (files.has(url)) return route.fulfill({ path: files.get(url) });
      }
      await route.abort();
    });
    const page = await context.newPage();
    await run(page, origin + '/index.html');
  } finally {
    await browser.close();
  }
}

async function openMenu(page, name) {
  const trigger = page.locator('#menu-' + name);
  if (await trigger.getAttribute('aria-expanded') === 'false') await trigger.click();
}

async function openSourcePicker(page, kind) {
  await openMenu(page, 'file');
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator(`[data-open-source="${kind}"]`).click(),
  ]);
  return chooser;
}

module.exports = { withWorkbench, openMenu, openSourcePicker };
