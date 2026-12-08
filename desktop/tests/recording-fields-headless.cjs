// Uses existing Playwright and a synthetic, decodable WebM; no real YouTube or native dialogs.
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');
const { openMenu, openSourcePicker, withWorkbench } = require('./private-workbench.cjs');
const watch = 'https://www.youtube.com/watch?v=M7lc1UVf-VE&t=5';
const expectedId = 'M7lc1UVf-VE';
const fixture = path.join(__dirname, 'fixtures/local-mode.webm');

function withFields(staged, run) {
  return withWorkbench(staged, (page, url) => {
    page.on('dialog', dialog => dialog.type() === 'confirm' ? dialog.accept() : dialog.dismiss());
    return run(page, url);
  });
}

async function loadSession(page, vid, source = '課室.v2.webm') {
  const chooser = await openSourcePicker(page, 'session');
  await chooser.setFiles({ name: 'legacy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({
    videoSource: source, vid,
    tags: [{ start: 1, end: 2, label: '9999', languages: ['Mandarin'], remarks: '備註' }],
  })) });
  await page.locator('#tag-list-body').getByText('備註', { exact: true }).waitFor();
}

async function mockYouTube(page) {
  await page.addInitScript(() => {
    window.YT = { Player: class {
      constructor(_mount, { events, videoId }) { this.videoId = videoId; this.events = events; window.webPlayers ??= []; webPlayers.push(this); }
      emit(name, data) {
        if (name === 'onStateChange') this.state = data;
        this.events[name]({ target: this, data });
      }
      getCurrentTime() { return 0; }
      getVideoUrl() { return 'https://www.youtube.com/watch?v=' + this.videoId; }
      getDuration() { return this.duration ?? 30; }
      getPlayerState() { return this.state ?? -1; }
      destroy() {}
    } };
  });
}

function getId(page) { return page.locator('#vid-input').inputValue(); }
async function chooseYouTube(page) {
  await openMenu(page, 'file');
  await page.locator('[data-open-source="youtube"]').click();
}

async function local(page, name) {
  await page.locator('#local-video-input').setInputFiles({ name, mimeType: 'video/webm', buffer: await readFile(fixture) });
  await page.waitForFunction(() => document.body.classList.contains('local-media-active'));
}

test('local readiness suggests a Unicode filename stem, never resets a manual clear, and a confirmed replacement starts fresh', async () => {
  await withFields(false, async (page, url) => {
    await page.goto(url);
    await page.locator('#local-video-input').setInputFiles([]);
    assert.equal(await getId(page), '');
    await page.locator('#local-video-input').setInputFiles({ name: 'broken.webm', mimeType: 'video/webm', buffer: Buffer.from('broken') });
    await page.waitForFunction(() => document.querySelector('#local-media-error').textContent.includes('could not be opened'));
    assert.equal(await getId(page), '');
    await local(page, '課室.v2.webm');
    assert.equal(await getId(page), '課室.v2');
    await page.locator('#vid-input').fill('My recording');
    assert.equal(await getId(page), 'My recording');
    await page.locator('#vid-input').fill('');
    await page.locator('#video').dispatchEvent('canplay');
    assert.equal(await getId(page), '');
    await (await openSourcePicker(page, 'local')).setFiles(fixture);
    await page.waitForFunction(() => document.body.classList.contains('local-media-active'));
    await page.waitForFunction(() => window.currentVID === 'local-mode');
    assert.equal(await getId(page), 'local-mode');
    await page.setViewportSize({ width: 370, height: 650 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  });
});

test('language choices identify the marked interval and start unselected', async () => {
  await withFields(false, async (page, url) => {
    await page.goto(url);
    await local(page, 'Fixture.webm');
    assert.ok(await page.getByLabel('Recording ID').isVisible());
    const group = page.getByRole('group', { name: 'Interval languages' });
    assert.ok(await group.isVisible());
    assert.deepEqual(await group.getByRole('button').allTextContents(), ['Cantonese', 'English', 'Mandarin']);
    assert.equal(await group.getByRole('button', { pressed: false }).count(), 3);
    await group.getByRole('button', { name: 'English' }).click();
    assert.equal(await group.getByRole('button', { pressed: true }).textContent(), 'English');
  });
});

test('web YouTube suggests the video ID only on playback readiness and preserves typed edits', async () => {
  await withFields(false, async (page, url) => {
    await mockYouTube(page);
    const open = async () => {
      await page.locator('#youtube-url').fill(watch);
      await page.locator('#load-youtube-btn').click();
    };
    const last = (name, data) => page.evaluate(([name, data]) => webPlayers.at(-1).emit(name, data), [name, data]);
    await page.goto(url);
    await open();
    await last('onReady');
    await last('onError', 100);
    await last('onStateChange', 5);
    assert.equal(await getId(page), '');
    await chooseYouTube(page);
    await open();
    await page.evaluate(() => webPlayers[0].emit('onStateChange', 5));
    assert.equal(await getId(page), '');
    await last('onReady');
    await last('onStateChange', 5);
    assert.equal(await getId(page), expectedId);
    await page.locator('#vid-input').fill('My recording');
    await last('onStateChange', 1);
    assert.equal(await getId(page), 'My recording');
    await chooseYouTube(page);
    await open();
    await page.locator('#cancel-source').click();
    await last('onStateChange', 5);
    assert.equal(await getId(page), 'My recording');
  });
});

test('an existing session keeps its ID even when YouTube becomes ready later', async () => {
  await withFields(false, async (page, url) => {
    await mockYouTube(page);
    for (const vid of ['舊 ID 42', '', undefined]) {
      await page.goto(url);
      const loading = loadSession(page, vid, watch);
      await page.waitForFunction(() => window.webPlayers?.length > 0);
      await page.evaluate(() => webPlayers[0].emit('onReady'));
      await page.evaluate(() => webPlayers[0].emit('onStateChange', 5));
      await loading;
      assert.equal(await getId(page), vid ?? '');
    }
  });
});

test('staged Windows defers the suggestion through failed and cancelled opens', async () => {
  await withFields(true, async (page, url) => {
    await page.addInitScript(() => {
      window.qa = { mode: 'fail', duration: 0 };
      window.__TAURI__ = { core: { async invoke(cmd) {
        if (cmd === 'youtube_open') {
          if (qa.mode === 'fail') throw 'Fixture open failed';
          if (qa.mode === 'wait') return new Promise(resolve => { qa.complete = () => resolve('cancelled'); });
          return 'fixture';
        }
        if (cmd === 'youtube_close') { qa.closed = true; return null; }
        if (cmd === 'youtube_snapshot') return { seconds: 0, duration: qa.duration, state: 5, visible: true, seek: null };
        return null;
      } } };
    });
    const submit = () => page.locator('#desktop-youtube-open').click();
    await page.goto(url);
    await page.locator('#desktop-youtube-url').fill(watch);
    await submit();
    await page.getByText('Fixture open failed').waitFor();
    assert.equal(await getId(page), '');
    await page.evaluate(() => { qa.mode = 'wait'; });
    await submit();
    await page.locator('#cancel-source').click();
    await page.evaluate(() => qa.complete());
    await page.waitForFunction(() => qa.closed);
    assert.equal(await getId(page), '');
    await page.evaluate(() => { qa.mode = 'accept'; });
    await page.locator('#desktop-youtube-url').fill(watch);
    await submit();
    await page.locator('#desktop-youtube-preview').waitFor();
    assert.equal(await getId(page), '');
    await page.evaluate(() => { qa.duration = 30; });
    await page.waitForFunction(() => document.querySelector('#vid-input').value === 'M7lc1UVf-VE', null, { timeout: 4000 });
  });
});

test('a cued YouTube video can report its duration after the state event', async () => {
  await withFields(false, async (page, url) => {
    await mockYouTube(page);
    await page.goto(url);
    await page.locator('#youtube-url').fill(watch);
    await page.locator('#load-youtube-btn').click();
    await page.evaluate(() => {
      const player = webPlayers[0];
      player.duration = 0;
      player.emit('onReady');
      player.emit('onStateChange', 5);
    });
    assert.equal(await getId(page), '');
    await page.evaluate(() => { webPlayers[0].duration = 30; });
    await page.waitForFunction(() => document.querySelector('#vid-input').value === 'M7lc1UVf-VE', null, { timeout: 4000 });
  });
});

async function downloadText(page, buttonId) {
  if (!await page.locator(buttonId).isVisible()) await page.locator('#menu-file').click();
  const nextDownload = page.waitForEvent('download');
  await page.locator(buttonId).click();
  return readFile(await (await nextDownload).path(), 'utf8');
}

test('session JSON and CSV keep the chosen ID and language values for each interval', async () => {
  await withFields(false, async (page, url) => {
    // Exercise the browser download fallback without showing a native picker.
    await page.addInitScript(() => { window.showSaveFilePicker = undefined; });
    await page.goto(url);
    await local(page, '課室.v2.webm');
    await page.locator('#start-tag-btn').click();
    await page.locator('#video').evaluate(video => { video.currentTime = 0.25; });
    await page.waitForFunction(() => !document.querySelector('#video').seeking);
    await page.locator('#end-tag-btn').click();
    await page.locator('#add-interval-btn').click();
    const first = { start: 0, end: 0.25, label: ['9999'], languages: [], remarks: '' };
    const suggested = JSON.parse(await downloadText(page, '#save-btn'));
    assert.deepEqual(suggested, { videoSource: '課室.v2.webm', vid: '課室.v2', tags: [first] });

    await page.getByLabel('Recording ID').fill('手動 42');
    await page.getByRole('button', { name: 'English', exact: true }).click();
    await page.locator('#start-tag-btn').click();
    await page.locator('#video').evaluate(video => { video.currentTime = 0.5; });
    await page.waitForFunction(() => !document.querySelector('#video').seeking);
    await page.locator('#end-tag-btn').click();
    await page.locator('#add-interval-btn').click();
    const edited = JSON.parse(await downloadText(page, '#save-btn'));
    const second = { start: 0.25, end: 0.5, label: ['9999'], languages: ['English'], remarks: '' };
    assert.deepEqual(edited, { videoSource: '課室.v2.webm', vid: '手動 42', tags: [first, second] });
    const header = '\uFEFFVideo Source,VID,Start (s),End (s),Start (HH:MM:SS.mmm),End (HH:MM:SS.mmm),Cantonese,English,Mandarin,Remarks\n';
    assert.equal(await downloadText(page, '#export-btn'), header +
      '"課室.v2.webm","手動 42",0.000,0.250,00:00:00.000,00:00:00.250,0,0,0,"9999"\n' +
      '"課室.v2.webm","手動 42",0.250,0.500,00:00:00.250,00:00:00.500,0,1,0,"9999"\n');

    await loadSession(page, '記錄 42');
    const reopened = JSON.parse(await downloadText(page, '#save-btn'));
    assert.deepEqual(reopened, { videoSource: '課室.v2.webm', vid: '記錄 42',
      tags: [{ start: 1, end: 2, label: '9999', languages: ['Mandarin'], remarks: '備註' }] });
    assert.equal(await downloadText(page, '#export-btn'), header +
      '"課室.v2.webm","記錄 42",1.000,2.000,00:00:01.000,00:00:02.000,0,0,1,"備註"\n');
  });
});
