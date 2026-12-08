const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { withWorkbench } = require('./private-workbench.cjs');
const fixture = path.join(__dirname, 'fixtures/local-mode.webm');
const session = (source, id) => ({
  name: 'annotations.json', mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify({videoSource: source, vid: id, tags: [
    {start: 0, end: 0.2, label: ['課堂'], languages: ['English'], remarks: 'first row'}
  ]})),
});
const local = async name => ({ name, mimeType: 'video/webm', buffer: await readFile(fixture) });
const idIs = (page, id) => page.waitForFunction(id => document.querySelector('#vid-input').value === id, id);
for (const staged of [false, true]) {
  test((staged ? 'Windows' : 'Web') + ' opener resumes only with matching media and protects active edits on failure or cancel', async () => {
    await withWorkbench(staged, async (page, url) => {
      if (staged) await page.addInitScript(() => { window.__TAURI__ = {core: {invoke: async () => null}}; });
      await page.goto(url);
      assert.ok(await page.locator('#session-file-input').count());
      await page.locator('#session-file-input').setInputFiles(session('課堂.webm', 'A'));
      await page.getByText(/課堂.webm/).first().waitFor();
      const file = page.locator('#local-video-input');
      await file.setInputFiles(await local('other.webm'));
      assert.equal(await page.locator('#tag-list-body tr').count(), 0);
      await file.setInputFiles(await local('課堂.webm'));
      await idIs(page, 'A');
      await page.getByText('first row', {exact:true}).waitFor();
      await page.locator('#vid-input').fill('Edited');
      await page.locator('#tag-remarks-input').fill('draft');
      const before = await page.locator('#video').evaluate(v => v.currentSrc);
      await page.evaluate(() => VideoTagger.core.openSource('youtube'));
      await page.locator('form input[type=url]').fill('https://example.com/watch?v=M7lc1UVf-VE');
      await page.locator('form input[type=url]').press('Enter');
      await page.locator('#cancel-source').click();
      assert.equal(await page.locator('#video').evaluate(v => v.currentSrc), before);
      assert.equal(await page.locator('#tag-remarks-input').inputValue(), 'draft');
      assert.equal(await page.locator('#vid-input').inputValue(), 'Edited');
      await page.evaluate(() => VideoTagger.core.openSource('youtube'));
      await file.setInputFiles({name:'bad.webm', mimeType:'video/webm', buffer:Buffer.from('bad')});
      await page.locator('#local-media-error').filter({hasText:/could not/}).waitFor();
      await file.setInputFiles(await local('Replacement.webm'));
      await page.waitForFunction(() => !document.body.classList.contains('source-selecting'));
      assert.equal(await page.locator('#tag-list-body tr').count(), 1);
      assert.equal(await page.locator('#vid-input').inputValue(), 'Edited');
      assert.equal(await page.locator('#tag-remarks-input').inputValue(), 'draft');
      await page.evaluate(() => VideoTagger.core.openSource('youtube'));
      page.once('dialog', d => d.accept());
      await file.setInputFiles(await local('Replacement.webm'));
      await idIs(page, 'Replacement');
      assert.equal(await page.locator('#tag-list-body tr').count(), 0);
      assert.equal(await page.locator('#tag-remarks-input').inputValue(), '');
    });
  });
}

test('web YouTube candidate stays visible and separate until the correct video is playable', async () => {
  await withWorkbench(false, async (page, url) => {
    await page.addInitScript(() => {
      window.players = [];
      window.YT = {Player:class {
        constructor(node, options) {
          this.frame = document.createElement('iframe');
          node.replaceWith(this.frame);
          this.options = options;
          this.state = -1;
          players.push(this);
          queueMicrotask(() => this.fire('onReady'));
        }
        fire(name, data) { this.options.events[name]({target:this, data}); }
        play() { this.state = 1; this.fire('onStateChange', 1); }
        pauseVideo() { this.state = 2; }
        getCurrentTime() { return 2; }
        getDuration() { return 60; }
        getPlayerState() { return this.state; }
        destroy() { this.frame.remove(); this.destroyed = true; }
      }};
    });
    await page.goto(url);
    const open = async id => {
      await page.locator('#youtube-url').fill('https://youtu.be/' + id);
      await page.locator('#load-youtube-btn').click();
    };
    await page.locator('#local-video-input').setInputFiles(await local('previous.webm'));
    await idIs(page, 'previous');
    await page.evaluate(() => VideoTagger.core.openSource('youtube'));
    await open('M7lc1UVf-VE');
    assert.equal(await page.locator('.source-preview-slot iframe').isVisible(), true);
    await page.evaluate(() => players[0].play());
    await idIs(page, 'M7lc1UVf-VE');
    await page.locator('#vid-input').fill('edited');
    await page.locator('#tag-remarks-input').fill('keep');
    await page.evaluate(() => VideoTagger.core.openSource('youtube'));
    await open('aqz-KE-bpKQ');
    assert.equal(await page.locator('#youtube-container iframe:visible').count(), 1);
    assert.equal(await page.evaluate(() => players[0].state), 2);
    await page.evaluate(() => players[1].fire('onError', 100));
    await page.locator('#youtube-open-status').filter({hasText:/private/}).waitFor();
    await page.locator('#cancel-source').click();
    assert.equal(await page.evaluate(() => ytPlayer === players[0] && !players[0].destroyed && players[1].destroyed), true);
    assert.equal(await page.locator('#tag-remarks-input').inputValue(), 'keep');
    assert.equal(await page.locator('#vid-input').inputValue(), 'edited');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'tag-remarks-input');
  });
});

test('opener fits the narrow layout and localizes matching instructions in both Chinese interfaces', async () => {
  await withWorkbench(false, async (page, url) => {
    await page.setViewportSize({width:440,height:700});
    await page.goto(url);
    await page.locator('#session-file-input').setInputFiles(session('活動.webm', 'A'));
    await page.locator('#source-match').filter({hasText:'活動.webm'}).waitFor();
    for (const [locale, title, prompt] of [
      ['zh-Hant','開啟錄影或繼續工作階段','請選擇相符的本機檔案：活動.webm'],
      ['zh-Hans','打开录像或继续会话','请选择匹配的本地文件：活動.webm'],
    ]) {
      await page.evaluate(locale => VideoTagger.core.i18n.setLocale(locale), locale);
      assert.equal(await page.locator('#opener-title').textContent(),title);
      assert.equal(await page.locator('#source-match').textContent(),prompt);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
    }
  });
});

test('web YouTube API failure is reported inline and the next attempt requests the API again', async () => {
  await withWorkbench(false, async (page, url) => {
    await page.goto(url);
    let requests = 0;
    page.on('request', request => { if (request.url() === 'https://www.youtube.com/iframe_api') requests++; });
    await page.locator('#youtube-url').fill('https://youtu.be/M7lc1UVf-VE');
    for (let attempt = 1; attempt <= 2; attempt++) {
      await page.locator('#load-youtube-btn').click();
      await page.locator('#youtube-open-status').filter({hasText:/check your connection/i}).waitFor();
      assert.equal(requests, attempt);
      assert.equal(await page.evaluate(() => document.activeElement.id), 'youtube-url');
    }
  });
});

test('native YouTube replaces only the verified session and closes canceled or failed candidates', async () => {
  await withWorkbench(true, async (page, url) => {
    await page.addInitScript(() => {
      window.opened = [];
      window.closedSessions = [];
      window.responses = {};
      window.__TAURI__ = {core:{async invoke(cmd, args) {
        if (cmd === 'youtube_open') { opened.push(args); return args.video; }
        if (cmd === 'youtube_close') { closedSessions.push(args.session); return; }
        if (cmd === 'youtube_snapshot') return responses[args.session] || {seconds:0, duration:0, state:-1, visible:!!args.frame};
      }}};
    });
    const first = 'M7lc1UVf-VE', next = 'aqz-KE-bpKQ';
    const open = async id => {
      await page.evaluate(() => VideoTagger.core.openSource('youtube'));
      await page.locator('#desktop-youtube-url').fill('https://youtu.be/' + id);
      await page.locator('#desktop-youtube-open').click();
    };
    const ready = id => page.evaluate(id => {responses[id] = {state:2, seconds:2, duration:30, visible:true};}, id);
    await page.goto(url);
    await ready(first);
    await open(first);
    await idIs(page, first);
    await page.locator('#vid-input').fill('keep');
    await open(next);
    assert.equal(await page.evaluate(() => opened[1].replacing), first);
    await page.evaluate(id => {responses[id] = {failure:'The video is unavailable or private.'};}, next);
    await page.locator('#desktop-youtube-open-status').filter({hasText:/private/}).waitFor();
    await page.locator('#cancel-source').click();
    assert.equal(await page.evaluate(() => ytPlayer.getDuration()), 30);
    assert.deepEqual(await page.evaluate(() => closedSessions), [next]);
    await ready(next);
    await open(next); // The browser dismisses an unhandled confirm.
    await idIs(page, 'keep');
    await page.waitForFunction(() => closedSessions.length === 2);
    assert.deepEqual(await page.evaluate(() => closedSessions), [next,next]);
    page.once('dialog', d => d.accept());
    await open(next);
    await idIs(page, next);
    assert.deepEqual(await page.evaluate(() => closedSessions), [next,next,first]);
  });
});
