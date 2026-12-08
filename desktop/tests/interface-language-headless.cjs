// Private browser context with in-process routes. Only the listed application assets can be read.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '../..');
const origin = 'http://vt-fixture.invalid';
const assets = [
  'index.html', 'audioControls.js',
  ...['main','tagging','video','modern','tags','tagsummary','shortcut_help','modals','compact-controls','workbench'].map(n => 'css/' + n + '.css'),
  ...['core/namespace','core/i18n','core/messages','core/main','core/utils','core/shortcut','core/shortcut_help',
    'player/state','player/dom','player/timeline','player/controller','player/youtubeController',
    'tagging/tag','tagging/tagsummary','tagging/export','tagging/save'].map(n => 'js/' + n + '.js'),
];

async function openApp(browser, base = root, extra = [], setup) {
  const context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: true });
  const allowed = new Map([...assets, ...extra].map(name => [origin + '/' + name, path.join(base, name)]));
  await context.route('**/*', route => {
    if (route.request().method() !== 'GET') return route.abort();
    if (route.request().url() === origin + '/data/preset_tags.txt') {
      return route.fulfill({ contentType: 'text/plain', body: 'OEP\nFixture tag' });
    }
    const file = allowed.get(route.request().url());
    return file ? route.fulfill({ path: file }) : route.abort();
  });
  if (setup) await context.addInitScript(setup);
  const page = await context.newPage();
  page.setDefaultTimeout(3500);
  await page.goto(origin + '/index.html');
  return page;
}

// Eight seconds of synthetic PCM silence. No files from the user's machine are opened.
function syntheticAudio() {
  const bytes = Buffer.alloc(44 + 8000 * 8);
  bytes.write('RIFF'); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(8000, 24); bytes.writeUInt32LE(8000, 28);
  bytes.writeUInt16LE(1, 32); bytes.writeUInt16LE(8, 34); bytes.write('data', 36);
  bytes.writeUInt32LE(bytes.length - 44, 40); bytes.fill(128, 44);
  return { name: 'fixture.wav', mimeType: 'audio/wav', buffer: bytes };
}

async function downloadBytes(page, id) {
  const download = page.waitForEvent('download');
  await page.locator(id).click();
  return fs.readFile(await (await download).path());
}

async function sessionWorkflow(page) {
  const picker = page.locator('#interface-language');
  const dialogs = [];
  page.on('dialog', async dialog => { dialogs.push(dialog.message()); await dialog.accept(); });
  await picker.selectOption('zh-Hant');
  assert.equal(await page.locator('#local-file-caption').innerText(), '選擇檔案');
  await page.locator('#load-youtube-btn').click();
  assert.equal(dialogs.pop(), '請輸入 YouTube 網址。');
  await page.locator('#local-video-input').setInputFiles(syntheticAudio());
  await page.locator('body.local-media-active').waitFor();
  await page.locator('#vid-input').fill('測試-Open');
  await page.locator('#tag-remarks-input').fill('Keyboard Help');
  const language = page.locator('[data-lang="Mandarin"]');
  if (await language.getAttribute('aria-pressed') !== 'true') await language.click();
  await page.locator('#bench-capture-title').click();
  await page.keyboard.press('i');
  assert.ok(await page.locator('#end-tag-btn').isEnabled());
  await picker.selectOption('zh-Hans');
  assert.match(await page.locator('#bench-mark-status').innerText(), /已标记起点/);
  assert.equal(await page.locator('#vid-input').inputValue(), '測試-Open');
  assert.equal(await page.locator('#tag-remarks-input').inputValue(), 'Keyboard Help');
  await page.locator('#bench-capture-title').click();
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => document.querySelector('video').currentTime >= 4.9);
  await page.keyboard.press('o');
  const row = page.locator('#tag-list-body tr');
  assert.match(await row.innerText(), /Keyboard Help/);
  const referenceJSON = await downloadBytes(page, '#save-btn');
  const referenceCSV = await downloadBytes(page, '#export-btn');
  const saved = JSON.parse(referenceJSON);
  assert.equal(saved.vid, '測試-Open');
  assert.equal(saved.tags[0].remarks, 'Keyboard Help');
  assert.ok(saved.tags[0].languages.includes('Mandarin'));
  assert.equal(saved.tags[0].end, 5);
  assert.match(referenceCSV.toString(), /Cantonese,English,Mandarin/);
  for (const locale of ['en', 'zh-Hant']) {
    await picker.selectOption(locale);
    await page.locator('#bench-capture-title').click();
    await page.keyboard.press('?');
    assert.ok(await page.locator('#shortcut-help-modal').isVisible());
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+ArrowLeft');
    await page.waitForFunction(() => document.querySelector('video').currentTime === 0);
    await page.keyboard.press('Alt+ArrowRight');
    await page.waitForFunction(() => document.querySelector('video').currentTime === 1);
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('video').currentTime === 6);
    await page.keyboard.press('ArrowLeft');
    await page.waitForFunction(() => document.querySelector('video').currentTime === 1);
    await page.keyboard.press('Control+ArrowRight');
    await page.waitForFunction(() => document.querySelector('video').currentTime === 8);
    await page.keyboard.press('Control+ArrowLeft');
    await page.waitForFunction(() => document.querySelector('video').currentTime === 0);
    await page.keyboard.press('Space');
    await page.waitForFunction(() => !document.querySelector('video').paused);
    await page.keyboard.press('Space');
    await page.waitForFunction(() => document.querySelector('video').paused);
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('video').currentTime >= 5);
    assert.deepEqual(await downloadBytes(page, '#save-btn'), referenceJSON);
    assert.deepEqual(await downloadBytes(page, '#export-btn'), referenceCSV);
  }
  // Ordinary English words may also be researchers' literal tag and remark values.
  saved.tags[0].label = ['Open'];
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#load-btn').click();
  await (await chooser).setFiles({ name: 'fixture.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(saved)) });
  await page.locator('#tag-list-body .bench-tag-label').filter({ hasText: /^Open$/ }).waitFor();
  await picker.selectOption('zh-Hans');
  assert.equal(await page.locator('#tag-list-body .bench-tag-label').innerText(), 'Open');
  assert.equal(await page.locator('#tag-list-body .bench-remarks').innerText(), 'Keyboard Help');
  assert.deepEqual(JSON.parse(await downloadBytes(page, '#save-btn')), saved);
  assert.match((await downloadBytes(page, '#export-btn')).toString(), /Mandarin,Open,Remarks/);
  await page.setViewportSize({ width: 370, height: 640 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  console.log('PASS real local media, I / Right / O, editable values and byte-identical JSON and CSV');
}

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.VT_QA_CHROMIUM });
  try {
    const page = await openApp(browser);
    for (const [locale, open, help] of [
      ['en', 'Open', 'Keyboard Shortcuts'],
      ['zh-Hant', '開啟', '鍵盤快速鍵'],
      ['zh-Hans', '打开', '键盘快捷键'],
    ]) {
      await page.locator('#interface-language').selectOption(locale);
      assert.equal(await page.locator('html').getAttribute('lang'), locale);
      assert.equal(await page.locator('#load-youtube-btn').innerText(), open);
      await page.locator('[data-keyboard-help]').click();
      assert.equal(await page.locator('#shortcut-modal-title').innerText(), help);
      assert.ok(await page.locator('kbd').allTextContents().then(keys => keys.includes('I') && keys.includes('O')));
      await page.keyboard.press('Escape');
    }
    console.log('PASS language picker and keyboard help in three languages');
    await sessionWorkflow(page);
    const desktop = await openApp(browser, path.join(root, 'desktop/generated'),
      ['bench-init.js', 'desktop-export.js', 'desktop-youtube.js', 'desktop.css'], () => {
        window.__TAURI__ = { core: { async invoke(command) {
          if (command === 'csv_folder') return 'C:/fixture/Open';
          if (command === 'choose_csv_folder') throw 'Could not read or update the CSV folder setting: fixture detail. Try Use default folder or check your app settings permissions.';
          throw Error('unexpected native command');
        } } };
      });
    await desktop.locator('#interface-language').selectOption('zh-Hant');
    assert.equal(await desktop.locator('#desktop-youtube-open').innerText(), '開啟 YouTube');
    assert.equal(await desktop.locator('#choose-csv-folder').textContent(), '選擇資料夾');
    await desktop.locator('#desktop-youtube-open').click();
    assert.equal(await desktop.locator('#desktop-youtube-open-status').innerText(), '請輸入連至單一 YouTube 影片的 HTTPS 網址。');
    await desktop.locator('#interface-language').selectOption('zh-Hans');
    assert.equal(await desktop.locator('#desktop-youtube-open-status').innerText(), '请输入指向单个 YouTube 视频的 HTTPS 网址。');
    assert.equal(await desktop.locator('#csv-folder').textContent(), 'C:/fixture/Open');
    await desktop.locator('#local-video-input').setInputFiles(syntheticAudio());
    await desktop.locator('#choose-csv-folder').click();
    assert.match(await desktop.locator('#csv-status').innerText(), /无法读取或更新 CSV 文件夹设置：fixture detail/);
    await desktop.locator('#interface-language').selectOption('zh-Hant');
    assert.match(await desktop.locator('#csv-status').innerText(), /無法讀取或更新 CSV 資料夾設定：fixture detail/);
    console.log('PASS staged Windows controls and live status switch with simulated native bridge');
    const child = await browser.newContext({ serviceWorkers: 'block' });
    const playerOrigin = 'https://vt-player.invalid';
    const playerFiles = new Map(['index.html', 'player.js', 'player.css'].map(name =>
      [playerOrigin + '/' + name, path.join(root, 'desktop-player/v1', name)]));
    await child.route('**/*', route => {
      const file = playerFiles.get(route.request().url());
      return file ? route.fulfill({ path: file }) : route.abort();
    });
    await child.addInitScript(() => {
      const bridge = new EventTarget();
      bridge.postMessage = () => {};
      window.chrome.webview = bridge;
    });
    const childPage = await child.newPage();
    await childPage.goto(playerOrigin + '/index.html#video=fixture0001&session=fixture1234567890&locale=zh-Hant');
    await childPage.getByText('無法載入 YouTube 播放器。請檢查網絡連線。').waitFor({ timeout: 2500 });
    await childPage.evaluate(() => window.chrome.webview.dispatchEvent(new MessageEvent('message', {
      data: { video: 'fixture0001', session: 'fixture1234567890', type: 'locale', locale: 'zh-Hans' },
    })));
    assert.equal(await childPage.locator('#status').innerText(), '无法加载 YouTube 播放器。请检查网络连接。');
    console.log('PASS hosted child page with simulated WebView2 messages and blocked external API');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
