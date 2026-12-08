const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { withWorkbench } = require('./private-workbench.cjs');

const fixture = path.join(__dirname, 'fixtures/local-mode.webm');
const session = (name, vid = 'DEMO') => ({
  name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({vid, videoSource: 'demo.webm', tags: []})),
});
async function drop(page, names) {
  const bytes = [...await readFile(fixture)];
  return page.evaluate(({names, bytes}) => {
    const dataTransfer = new DataTransfer();
    for (const name of names) dataTransfer.items.add(new File([Uint8Array.from(bytes)], name, {type: 'video/webm'}));
    const event = new DragEvent('drop', {bubbles: true, cancelable: true, dataTransfer});
    document.querySelector('#local-video-input').closest('.source-card').dispatchEvent(event);
    return event.defaultPrevented;
  }, {names, bytes});
}
const channel = process.env.VT_LAUNCHER_CHANNEL || 'chrome';

for (const staged of [false, true]) {
  const platform = staged ? 'Windows assets' : 'Web';

  test(platform + ' launcher fills the wide window, stacks at 440px and exposes JSON Browse with recents closed', async () => {
    await withWorkbench(staged, async (page, url) => {
      await page.goto(url);
      assert.ok(await page.locator('.opener-primary').first().evaluate(el =>
        getComputedStyle(el).backgroundColor !== getComputedStyle(document.querySelector('.source-resume')).backgroundColor));
      for (const width of [1280, 440, 370]) {
        await page.setViewportSize({width, height:700});
        const first = await page.locator('.source-card').first().boundingBox();
        const second = await page.locator('form.source-card').boundingBox();
        assert.ok((await page.locator('#video-hero').boundingBox()).width > width * .9);
        if (width === 1280) assert.equal(first.y, second.y);
        else assert.ok(second.y >= first.y + first.height);
        assert.equal(await page.locator('#recent-toggle').getAttribute('aria-expanded'), 'false');
        const browse = await page.locator('#session-file-input').boundingBox();
        assert.ok(browse && (width !== 440 || browse.y + browse.height <= 700));
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      }
      await page.locator('#recent-toggle').click();
      assert.equal(await page.locator('#recent-list li').count(), 0);
      for (const [locale, title] of [['en','Recent sessions'], ['zh-Hant','最近的工作階段'], ['zh-Hans','最近的会话']]) {
        await page.evaluate(l => VideoTagger.core.i18n.setLocale(l), locale);
        assert.match(await page.locator('#recent-toggle').innerText(), new RegExp(title));
      }
    }, {channel});
  });

  test(platform + ' records only committed JSON resumes and routes drops and recent choices through source guards', async () => {
    await withWorkbench(staged, async (page, url) => {
      await page.goto(url);
      const picker = page.locator('#session-file-input');
      await picker.setInputFiles(session('discarded.json'));
      await page.locator('#source-match').filter({hasText:'demo.webm'}).waitFor();
      assert.equal(await drop(page, ['a.webm', 'b.webm']), true);
      await page.locator('#local-media-error').filter({hasText:/one/i}).waitFor();
      await drop(page, ['wrong.webm']);
      await page.locator('#local-media-error').filter({hasText:/named in the session/}).waitFor();
      await page.locator('#cancel-source').click();
      await picker.setInputFiles(session('測試.json'));
      await page.locator('#source-match').filter({hasText:'demo.webm'}).waitFor();
      await drop(page, ['demo.webm']);
      await page.waitForFunction(() => window.currentVID === 'DEMO');
      await page.locator('#tag-remarks-input').fill('Synthetic draft');
      await page.evaluate(() => VideoTagger.core.openSource('youtube'));
      await page.locator('#recent-toggle').click();
      const rows = page.locator('#recent-list li');
      await rows.first().waitFor();
      assert.equal(await rows.count(), 1);
      assert.match(await rows.first().innerText(), /測試.json/);
      const chooser = page.waitForEvent('filechooser');
      await rows.first().getByRole('button').click();
      assert.match(await page.locator('#source-match').innerText(), /測試.json/);
      await (await chooser).setFiles(session('declined.json', 'SECOND'));
      await page.waitForFunction(() => !document.body.classList.contains('source-selecting'));
      assert.equal(await page.locator('#tag-remarks-input').inputValue(), 'Synthetic draft');
      assert.equal(await page.locator('#vid-input').inputValue(), 'DEMO');
      await page.reload();
      await page.locator('#recent-toggle').click();
      await rows.first().waitFor();
      assert.equal(await rows.count(), 1);
      assert.match(await rows.first().innerText(), /測試.json/);
    }, {channel});
  });
}

test('a confirmed browser save checks its retained grant and reads current JSON only on explicit resume', async () => {
  await withWorkbench(false, async (page, url) => {
    await page.goto(url);
    await page.locator('#local-video-input').setInputFiles({name:'demo.webm', mimeType:'video/webm', buffer:await readFile(fixture)});
    await page.waitForFunction(() => window.currentVID === 'demo');
    await page.evaluate(() => {
      window.showSaveFilePicker = async () => (await navigator.storage.getDirectory()).getFileHandle('chosen.json', {create:true});
    });
    await page.locator('#save-btn').click();
    await page.locator('#session-save-status').filter({hasText:/Saved session/}).waitFor();
    await page.evaluate(async () => {
      const handle = await (await navigator.storage.getDirectory()).getFileHandle('chosen.json');
      const write = await handle.createWritable();
      await write.write(JSON.stringify({vid:'UPDATED', videoSource:'demo.webm', tags:[]}));
      await write.close();
    });
    await page.reload();
    assert.equal(await page.locator('body.player-active').count(), 0);
    await page.locator('#recent-toggle').click();
    await page.evaluate(() => {
      window.originalQuery = FileSystemHandle.prototype.queryPermission;
      FileSystemHandle.prototype.queryPermission = async () => 'prompt';
      FileSystemHandle.prototype.requestPermission = () => { throw Error('Unexpected permission request'); };
    });
    await page.locator('#recent-list').getByRole('button', {name:/Resume/}).click();
    await page.locator('#source-match').filter({hasText:'chosen.json'}).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'session-file-input');
    assert.equal(await page.locator('body.player-active').count(), 0);
    await page.locator('#cancel-source').click();
    await page.evaluate(() => { FileSystemHandle.prototype.queryPermission = originalQuery; });
    await page.locator('#recent-list').getByRole('button', {name:/Resume/}).click();
    await page.locator('#source-match').filter({hasText:'demo.webm'}).waitFor();
    await drop(page, ['demo.webm']);
    await page.waitForFunction(() => window.currentVID === 'UPDATED');
  }, {channel});
});

test('Windows recent saves store a filename only and skip canceled saves', async () => {
  await withWorkbench(true, async (page, url) => {
    await page.addInitScript(() => {
      window.__TAURI__ = {core: {invoke: async cmd => cmd === 'save_session_json' ? window.saveResult : null}};
    });
    await page.goto(url);
    await page.locator('#local-video-input').setInputFiles(fixture);
    await page.waitForFunction(() => window.currentVID === 'local-mode');
    await page.evaluate(() => { window.saveResult = null; });
    await page.locator('#save-btn').click();
    await page.locator('#session-save-status').filter({hasText:/No file/}).waitFor();
    await page.evaluate(() => { window.saveResult = 'C:\\Synthetic-private-folder\\Chosen.json'; });
    await page.locator('#save-btn').click();
    await page.locator('#session-save-status').filter({hasText:/Saved session/}).waitFor();
    await page.reload();
    await page.locator('#recent-toggle').click();
    const rows = page.locator('#recent-list li');
    await rows.first().waitFor();
    assert.equal(await rows.count(), 1);
    assert.match(await rows.first().innerText(), /Chosen.json/);
    assert.doesNotMatch(await rows.first().innerText(), /private-folder/);
    assert.match(await rows.first().getByRole('button').innerText(), /Choose/);
  }, {channel});
});

test('ordinary JSON Browse retains the selected file only after its recording commits', async () => {
  await withWorkbench(false, async (page, url) => {
    await page.goto(url);
    await page.evaluate(async () => {
      const handle = await (await navigator.storage.getDirectory()).getFileHandle('opened.json', {create:true});
      const writer = await handle.createWritable();
      await writer.write(JSON.stringify({vid:'OPENED', videoSource:'demo.webm', tags:[]}));
      await writer.close();
      window.showOpenFilePicker = async () => [handle];
    });
    await page.locator('#session-file-input').click();
    await page.locator('#source-match').filter({hasText:'demo.webm'}).waitFor({timeout:3000});
    await page.locator('#recent-toggle').click();
    assert.equal(await page.locator('#recent-list li').count(), 0);
    await drop(page, ['demo.webm']);
    await page.waitForFunction(() => window.currentVID === 'OPENED');
    await page.locator('#recent-list button').filter({hasText:'Resume'}).waitFor({state:'attached'});
    await page.reload();
    await page.locator('#recent-toggle').click();
    await page.getByRole('button', {name:'Resume opened.json'}).click();
    await page.locator('#source-match').filter({hasText:'demo.webm'}).waitFor();
    await drop(page, ['demo.webm']);
    await page.waitForFunction(() => window.currentVID === 'OPENED');
  }, {channel});
});

test('a restricted grant picker falls back to the file input and a canceled picker preserves the draft', async () => {
  await withWorkbench(false, async (page, url) => {
    await page.goto(url);
    await drop(page, ['demo.webm']);
    await page.waitForFunction(() => window.currentVID === 'demo');
    await page.locator('#tag-remarks-input').fill('Keep this draft');
    await page.evaluate(() => {
      window.showOpenFilePicker = async () => { throw new DOMException('Canceled', 'AbortError'); };
      VideoTagger.core.openSource('session');
    });
    await page.locator('body:not(.source-selecting)').waitFor();
    assert.equal(await page.locator('#tag-remarks-input').inputValue(), 'Keep this draft');
    await page.evaluate(() => {
      window.showOpenFilePicker = async () => { throw new DOMException('Restricted', 'SecurityError'); };
    });
    const choosing = page.waitForEvent('filechooser', {timeout:3000});
    await page.locator('#menu-file').click();
    await page.locator('#menu-open-session').click();
    await (await choosing).setFiles(session('fallback.json', 'Declined'));
    await page.locator('body:not(.source-selecting)').waitFor();
    assert.equal(await page.locator('#tag-remarks-input').inputValue(), 'Keep this draft');
    assert.equal(await page.locator('#vid-input').inputValue(), 'demo');
  }, {channel});
});

test('same-named granted files stay separately resumable and repeated saves to one file deduplicate', async () => {
  await withWorkbench(false, async (page, url) => {
    await page.goto(url);
    await drop(page, ['demo.webm']);
    await page.waitForFunction(() => window.currentVID === 'demo');
    await page.evaluate(() => {
      window.showSaveFilePicker = async () => {
        const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(window.currentVID, {create:true});
        return dir.getFileHandle('session.json', {create:true});
      };
    });
    for (const vid of ['FIRST','SECOND','FIRST']) {
      await page.locator('#vid-input').fill(vid);
      await page.locator('#save-btn').click();
      await page.locator('#session-save-status').filter({hasText:/Saved session/}).waitFor();
    }
    await page.reload();
    await page.locator('#recent-toggle').click();
    const resume = page.getByRole('button', {name:'Resume session.json'});
    await resume.first().waitFor();
    assert.equal(await resume.count(), 2);
    for (const [index, vid] of [[0,'FIRST'],[1,'SECOND']]) {
      await resume.nth(index).click();
      if (!index) await drop(page, ['demo.webm']);
      await page.waitForFunction(expected => window.currentVID === expected, vid);
      if (!index) await page.evaluate(() => VideoTagger.core.openSource('youtube'));
    }
  }, {channel});
});

test('a browser that cannot store the save handle keeps a filename hint and a successful save', async () => {
  await withWorkbench(false, async (page, url) => {
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.goto(url);
    await page.locator('#local-video-input').setInputFiles(fixture);
    await page.waitForFunction(() => window.currentVID === 'local-mode');
    await page.evaluate(() => {
      window.showSaveFilePicker = async () => ({
        kind:'file', name:'uncloneable.json',
        createWritable: async () => ({async write() {}, async close() {}}),
      });
    });
    await page.locator('#save-btn').click();
    await page.locator('#session-save-status').filter({hasText:/Saved session/}).waitFor();
    await page.reload();
    await page.locator('#recent-toggle').click();
    await page.getByRole('button', {name:'Choose uncloneable.json'}).waitFor();
    assert.deepEqual(pageErrors, []);
  }, {channel});
});
