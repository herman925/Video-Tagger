// Private browser context with in-process routes. Only the listed application assets can be read.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '../..');
const { withWorkbench, openMenu } = require('./private-workbench.cjs');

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

async function selectLocale(page, locale) {
  await openMenu(page, 'view');
  await page.locator('#interface-language').selectOption(locale);
}

async function downloadBytes(page, id) {
  if (id !== '#save-btn') await openMenu(page, 'file');
  const download = page.waitForEvent('download');
  await page.locator(id).click();
  return fs.readFile(await (await download).path());
}

async function checkKeyboardHelp(page) {
  for (const [locale, help, close, youtubeHelp] of [
    ['en', 'Keyboard Shortcuts', 'Close',
      'When the YouTube player has focus, it handles its own keys. To mark a draft, click Mark Start or Mark End beside the player in Video Tagger.'],
    ['zh-Hant', '鍵盤快速鍵', '關閉',
      '焦點位於 YouTube 播放器時，按鍵由播放器處理。要標記片段草稿，請在 Video Tagger 按播放器旁的「標記起點」或「標記終點」。'],
    ['zh-Hans', '键盘快捷键', '关闭',
      '焦点位于 YouTube 播放器时，按键由播放器处理。要标记片段草稿，请在 Video Tagger 中点击播放器旁的“标记起点”或“标记终点”。'],
  ]) {
    const picker = page.locator('#interface-language');
    await selectLocale(page, locale);
    assert.equal(await page.locator('html').getAttribute('lang'), locale);
    await picker.focus();
    await page.keyboard.press('?');
    const dialog = page.getByRole('dialog', { name: help, exact: true });
    assert.equal(await dialog.isVisible(), false);
    const trigger = page.locator('#menu-help');
    await trigger.click();
    assert.ok(await page.getByRole('button', { name: help, exact: true }).evaluate(button => button === document.activeElement));
    await page.keyboard.press('Enter');
    assert.ok(await dialog.getByText(youtubeHelp, { exact: true }).isVisible(), `YouTube focus guidance in ${locale}`);
    const closeButtons = dialog.getByRole('button', { name: close, exact: true });
    assert.ok(await closeButtons.first().evaluate(button => button === document.activeElement), locale);
    assert.deepEqual(await dialog.locator('kbd').allTextContents(),
      ['Space', 'I', '←', 'O', '→', '?', 'Alt + ←', 'Alt + →', 'Ctrl + ←', 'Ctrl + →']);
    await page.keyboard.press('Shift+Tab');
    assert.ok(await closeButtons.last().evaluate(button => button === document.activeElement), locale);
    await page.keyboard.press('Tab');
    assert.ok(await closeButtons.first().evaluate(button => button === document.activeElement), locale);
    await page.keyboard.press('Escape');
    assert.equal(await dialog.isVisible(), false);
    assert.ok(await trigger.evaluate(button => button === document.activeElement), locale);
  }
}

async function sessionWorkflow(page) {
  page.on('dialog', dialog => dialog.accept());
  await selectLocale(page, 'zh-Hant');
  assert.equal(await page.locator('#local-file-caption').innerText(), '選擇本機檔案');
  await page.locator('#load-youtube-btn').click();
  assert.equal(await page.locator('#youtube-open-status').innerText(), '請輸入連至單一 YouTube 影片的 HTTPS 網址。');
  await page.locator('#local-video-input').setInputFiles(syntheticAudio());
  await page.locator('body.local-media-active').waitFor();
  assert.equal(await page.locator('[data-message="recording.id"]').innerText(), '錄製識別碼');
  assert.equal(await page.locator('#session-languages-label').innerText(), '片段語言');
  assert.equal(await page.locator('#vid-input').inputValue(), 'fixture');
  await openMenu(page, 'file');
  await page.locator('#export-btn').click();
  assert.equal(await page.locator('#csv-status').innerText(), '沒有可匯出的標籤。');
  await page.locator('#vid-input').fill('測試-Open');
  await page.locator('#open-add-tag-modal-btn').click();
  const custom = page.locator('#picker-tag-search');
  await custom.fill('Open');
  await page.getByRole('button', {name:'建立「Open」'}).click();
  await page.locator('#picker-tag-status').filter({hasText:'已新增並選取：Open'}).waitFor();
  await custom.fill('ＯＰＥＮ');
  assert.equal(await page.locator('#add-tag-modal').getByRole('button', {name:'Open', exact:true}).getAttribute('aria-pressed'), 'true');
  assert.equal(await page.getByRole('button', {name:'建立「ＯＰＥＮ」'}).count(), 0);
  await page.locator('#add-tag-modal-save-btn').click();
  await page.locator('#tag-remarks-input').fill('Keyboard Help');
  const language = page.locator('[data-lang="Mandarin"]');
  if (await language.getAttribute('aria-pressed') !== 'true') await language.click();
  await page.locator('#bench-capture-title').click();
  await page.keyboard.press('i');
  assert.ok(await page.locator('#end-tag-btn').isEnabled());
  const draftSave = JSON.parse(await downloadBytes(page, '#save-btn'));
  assert.equal(draftSave.tags.length, 0);
  assert.match(await page.locator('#session-save-status').innerText(), /未包括片段草稿/);
  await selectLocale(page, 'zh-Hans');
  assert.match(await page.locator('#bench-mark-status').innerText(), /已标记起点/);
  assert.equal(await page.locator('#vid-input').inputValue(), '測試-Open');
  assert.equal(await page.locator('#tag-remarks-input').inputValue(), 'Keyboard Help');
  await page.locator('#bench-capture-title').click();
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => document.querySelector('video').currentTime >= 4.9);
  await page.keyboard.press('o');
  assert.equal(await page.locator('#bench-mark-status').innerText(), '草稿片段：00:00:00.000 – 00:00:05.000');
  assert.equal(await page.locator('#tag-list-body tr').count(), 0);
  await page.locator('#add-interval-btn').click();
  const row = page.locator('#tag-list-body tr');
  assert.match(await row.innerText(), /Keyboard Help/);
  const referenceJSON = await downloadBytes(page, '#save-btn');
  const referenceCSV = await downloadBytes(page, '#export-btn');
  const referenceExcel = await downloadBytes(page, '#export-xlsx-btn');
  assert.equal(referenceExcel.readUInt32LE(0), 0x04034b50);
  const saved = JSON.parse(referenceJSON);
  assert.equal(saved.vid, '測試-Open');
  assert.equal(saved.tags[0].remarks, 'Keyboard Help');
  assert.deepEqual(saved.tags[0].label, ['Open']);
  assert.ok(saved.tags[0].languages.includes('Mandarin'));
  assert.equal(saved.tags[0].end, 5);
  assert.match(referenceCSV.toString(), /Cantonese,English,Mandarin/);
  for (const [locale, play, pause] of [
    ['en', 'Play audio', 'Pause audio'],
    ['zh-Hant', '播放音訊', '暫停音訊'],
    ['zh-Hans', '播放音频', '暂停音频'],
  ]) {
    await selectLocale(page, locale);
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
    const playIcon = '[href="#bench-play"]';
    const pauseIcon = '[href="#bench-pause"]';
    await page.getByRole('button', { name: play }).locator(playIcon).waitFor({ state: 'visible' });
    await page.keyboard.press('Space');
    await page.waitForFunction(() => !document.querySelector('video').paused);
    const pauseButton = page.getByRole('button', { name: pause });
    await pauseButton.locator(pauseIcon).waitFor({ state: 'visible' });
    assert.equal(await pauseButton.locator(playIcon).isVisible(), false, locale);
    await page.keyboard.press('Space');
    await page.waitForFunction(() => document.querySelector('video').paused);
    const playButton = page.getByRole('button', { name: play });
    await playButton.locator(playIcon).waitFor({ state: 'visible' });
    assert.equal(await playButton.locator(pauseIcon).isVisible(), false, locale);
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('video').currentTime >= 5);
    assert.deepEqual(await downloadBytes(page, '#save-btn'), referenceJSON);
    assert.deepEqual(await downloadBytes(page, '#export-btn'), referenceCSV);
    assert.deepEqual(await downloadBytes(page, '#export-xlsx-btn'), referenceExcel);
  }
  // Ordinary English words may also be researchers' literal tag and remark values.
  saved.tags[0].label = ['Save'];
  await openMenu(page, 'file');
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#menu-open-session').click();
  await (await chooser).setFiles({ name: 'fixture.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(saved)) });
  await page.locator('#tag-list-body .bench-tag-label').filter({ hasText: /^Save$/ }).waitFor();
  await selectLocale(page, 'zh-Hans');
  assert.equal(await page.locator('#tag-list-body .bench-tag-label').innerText(), 'Save');
  assert.equal(await page.locator('#tag-list-body .bench-remarks').innerText(), 'Keyboard Help');
  assert.deepEqual(JSON.parse(await downloadBytes(page, '#save-btn')), saved);
  assert.match((await downloadBytes(page, '#export-btn')).toString(), /Mandarin,Save,Remarks/);
  for (const [locale, customAction, added, commit] of [
    ['en', 'Create “{label}”', 'Added and selected: ', 'Add Interval'],
    ['zh-Hant', '建立「{label}」', '已新增並選取：', '加入片段'],
    ['zh-Hans', '创建“{label}”', '已添加并选择：', '添加片段'],
  ]) {
    await selectLocale(page, locale);
    const label = 'Fixture-' + locale;
    await page.locator('#open-add-tag-modal-btn').click();
    await custom.fill(label);
    await page.locator('#add-tag-modal').getByRole('button', { name: customAction.replace('{label}', label) }).click();
    await page.locator('#picker-tag-status').filter({hasText:added + label}).waitFor();
    await page.locator('#add-tag-modal-save-btn').click();
    await page.locator('#tag-remarks-input').fill('Save');
    await page.locator('#bench-capture-title').click();
    await page.keyboard.press('i');
    await page.keyboard.press('o');
    await page.getByRole('button', { name: commit, exact: true }).click();
    const session = JSON.parse(await downloadBytes(page, '#save-btn'));
    assert.deepEqual(session.tags.at(-1).label, [label]);
    assert.equal(session.tags.at(-1).remarks, 'Save');
    assert.ok((await downloadBytes(page, '#export-btn')).toString().includes(label));
    assert.ok((await downloadBytes(page, '#export-xlsx-btn')).includes(Buffer.from(label)));
  }
  await page.setViewportSize({ width: 370, height: 640 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  console.log('PASS real local media, I / Right / O, editable values and byte-identical JSON, CSV and XLSX');
}

(async () => {
  await withWorkbench(false, async (page, url) => {
    page.setDefaultTimeout(4500);
    // Exercise actual downloads through the supported fallback without invoking an OS picker.
    await page.addInitScript(() => { window.showSaveFilePicker = undefined; });
    await page.goto(url);
    for (const [locale, open] of [['en', 'Open YouTube'], ['zh-Hant', '開啟 YouTube'], ['zh-Hans', '打开 YouTube']]) {
      await selectLocale(page, locale);
      assert.equal(await page.locator('#load-youtube-btn').innerText(), open);
    }
    await checkKeyboardHelp(page);
    console.log('PASS language picker and keyboard help in three languages');
    await sessionWorkflow(page);
  });
  await withWorkbench(true, async (desktop, url) => {
    desktop.setDefaultTimeout(4500);
    await desktop.addInitScript(() => {
      window.__TAURI__ = { core: { async invoke(command) {
        if (command === 'csv_folder') return 'C:/fixture/Open';
        if (command === 'choose_csv_folder') throw 'Could not read or update the spreadsheet folder setting: fixture detail. Try Use default folder or check your app settings permissions.';
        throw Error('unexpected native command');
      } } };
    });
    await desktop.goto(url);
    await checkKeyboardHelp(desktop);
    await selectLocale(desktop, 'zh-Hant');
    assert.equal(await desktop.locator('#desktop-youtube-open').innerText(), '開啟 YouTube');
    assert.equal(await desktop.locator('#choose-csv-folder').textContent(), '選擇資料夾');
    await desktop.locator('#desktop-youtube-open').click();
    assert.equal(await desktop.locator('#desktop-youtube-open-status').innerText(), '請輸入連至單一 YouTube 影片的 HTTPS 網址。');
    await selectLocale(desktop, 'zh-Hans');
    assert.equal(await desktop.locator('#desktop-youtube-open-status').innerText(), '请输入指向单个 YouTube 视频的 HTTPS 网址。');
    assert.equal(await desktop.locator('#csv-status').textContent(), '电子表格文件夹：C:/fixture/Open');
    await desktop.locator('#local-video-input').setInputFiles(syntheticAudio());
    await desktop.waitForSelector('body.local-media-active');
    await openMenu(desktop, 'file');
    await desktop.locator('#choose-csv-folder').click();
    assert.match(await desktop.locator('#csv-status').innerText(), /无法读取或更新电子表格文件夹设置：fixture detail/);
    await selectLocale(desktop, 'zh-Hant');
    await openMenu(desktop, 'file');
    assert.match(await desktop.locator('#csv-status').innerText(), /無法讀取或更新試算表資料夾設定：fixture detail/);
    console.log('PASS staged Windows controls and live status switch with simulated native bridge');
  });
  const browser = await chromium.launch({ headless: true, executablePath: process.env.VT_QA_CHROMIUM });
  try {
    const child = await browser.newContext({ serviceWorkers: 'block' });
    const playerOrigin = 'https://vt-player.invalid';
    const playerFiles = new Map(['index.html', 'player.js', 'player.css'].map(name =>
      [playerOrigin + '/' + name, path.join(root, 'desktop-player/v1', name)]));
    await child.route('**/*', route => {
      const file = playerFiles.get(route.request().url());
      return file && route.request().method() === 'GET' ? route.fulfill({ path: file }) : route.abort();
    });
    await child.addInitScript(() => {
      const bridge = new EventTarget();
      bridge.postMessage = () => {};
      window.chrome ??= {};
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
