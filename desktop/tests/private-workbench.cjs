// Intercept only the published UI assets in a fresh headless browser context.
// The fixture opens no HTTP listener and serves only local UI assets.
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const origin = 'https://video-tagger.test';
const fonts = require('../../fonts/manifest.json');
const common = [
  'css/typography.css', ...fonts.flatMap(({ font, license }) => [font, license]),
  'css/menu.css', 'js/core/menu.js', 'js/core/recent-sessions.js',
  'index.html', 'audioControls.js', 'data/preset_tags.txt',
  'css/main.css', 'css/tagging.css', 'css/video.css', 'css/modern.css', 'css/tag-library.css', 'css/tags.css',
  'css/tagsummary.css', 'css/shortcut_help.css', 'css/modals.css', 'css/compact-controls.css',
  'css/opener.css', 'js/core/source.js', 'css/workbench.css', 'js/core/namespace.js', 'js/core/messages.js', 'js/core/i18n.js', 'js/player/state.js', 'js/player/dom.js',
  'js/player/timeline.js', 'js/player/controller.js', 'js/core/utils.js', 'js/tagging/library.js', 'js/tagging/library-dialog.js', 'js/tagging/scoring.js', 'js/tagging/tag.js',
  'js/tagging/tagsummary.js', 'js/tagging/xlsx.js', 'js/tagging/export.js', 'js/tagging/save.js',
  'js/core/shortcut.js', 'js/core/shortcut_help.js', 'js/core/workspace.js', 'js/core/main.js',
];

async function withWorkbench(staged, run, { channel, profile } = {}) {
  const root = path.resolve(__dirname, staged ? '../generated' : '../..');
  const extras = staged ? ['bench-init.js', 'desktop-youtube.js', 'desktop-export.js', 'desktop.css'] : ['js/player/youtubeController.js'];
  const files = new Map([...common, ...extras].map(file => [origin + '/' + file, path.join(root, file)]));
  const launch = { headless:true, channel, executablePath:channel ? undefined : process.env.VT_QA_CHROMIUM };
  const options = {viewport:{width:1240,height:880}, serviceWorkers:'block'};
  const browser = profile ? null : await chromium.launch(launch);
  const context = profile ? await chromium.launchPersistentContext(profile, {...launch, ...options}) : await browser.newContext(options);
  try {
    // Automate the input fallback by default. Grant tests supply a picker backed by real profile files.
    await context.addInitScript(() => { window.showOpenFilePicker = undefined; });
    await context.route('**/*', async route => {
      const url = route.request().url();
      if (route.request().method() === 'GET') {
        if (files.has(url)) return route.fulfill({ path: files.get(url) });
      }
      await route.abort();
    });
    const page = await context.newPage();
    return await run(page, origin + '/index.html');
  } finally {
    if (browser) await browser.close();
    else await context.close();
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

// Explicit opt-in for older flows that exercise the bundled specialist labels.
async function loadLegacyTags(page) {
  await page.locator('#open-add-tag-modal-btn').click();
  await page.locator('#open-library').click();
  const manage = page.locator('#manage-tags-modal');
  if (!await manage.getByText('OEP', {exact:true}).count()) {
    const direct = page.locator('#library-empty-starter');
    if (await direct.isVisible()) await direct.click();
    else {
      await page.locator('#library-more').click();
      await manage.getByRole('button', {name:'Load starter tags'}).click();
    }
    await manage.getByRole('button', {name:'Legacy codes'}).click();
    await manage.getByText('OEP', {exact:true}).waitFor();
  }
  await manage.getByRole('button', {name:'Done'}).click();
  await page.locator('#add-tag-modal-save-btn').click();
}

module.exports = { withWorkbench, openMenu, openSourcePicker, loadLegacyTags };
