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

async function installWebPlayer(page) {
  await page.addInitScript(() => {
    window.players = [];
    window.YT = {Player:class {
      constructor(node, options) {
        this.frame = document.createElement('iframe');
        node.replaceWith(this.frame);
        this.options = options;
        this.videoId = options.videoId;
        this.state = -1;
        players.push(this);
        queueMicrotask(() => this.fire('onReady'));
      }
      fire(name, data) { this.options.events[name]({target:this, data}); }
      play() { this.state = 1; this.fire('onStateChange', 1); }
      playVideo() { this.play(); }
      pauseVideo() { this.state = 2; }
      getCurrentTime() { return 2; }
      getVideoUrl() { return this.videoId ? 'https://www.youtube.com/watch?v=' + this.videoId : ''; }
      getDuration() { return 60; }
      getPlayerState() { return this.state; }
      destroy() { this.frame.remove(); this.destroyed = true; }
    }};
  });
}

test('web YouTube candidate stays visible and separate until the correct video is playable', async () => {
  await withWorkbench(false, async (page, url) => {
    await installWebPlayer(page);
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
    await page.evaluate(() => players[0].play()); // Late callback from the hidden predecessor.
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

test('native buffering and failure after confirmation preserve the original decoder, rows and draft', async () => {
  await withWorkbench(true, async (page, url) => {
    await page.addInitScript(() => {
      window.telemetry = {seconds:2, duration:120, state:3};
      window.prompts = window.snapshots = window.closedCandidates = 0;
      window.confirm = () => {
        prompts++;
        telemetry.failure = 'The video is unavailable or private.';
        return true;
      };
      window.__TAURI__ = {core:{async invoke(cmd) {
        if (cmd === 'youtube_open') return 'native-candidate';
        if (cmd === 'youtube_close') closedCandidates++;
        if (cmd === 'youtube_snapshot') {
          snapshots++;
          return {...telemetry, visible:true};
        }
      }}};
    });
    await page.goto(url);
    await page.locator('#local-video-input').setInputFiles(fixture);
    await idIs(page, 'local-mode');
    for (const id of ['start-tag-btn', 'end-tag-btn', 'add-interval-btn']) await page.locator('#'+id).click();
    await page.locator('#tag-remarks-input').fill('original draft');
    await page.evaluate(() => {
      window.originalDecoder = document.querySelector('#video');
      VideoTagger.core.openSource('youtube');
    });
    await page.locator('#desktop-youtube-url').fill('https://youtu.be/M7lc1UVf-VE');
    await page.locator('#desktop-youtube-open').click();
    await page.waitForFunction(() => snapshots >= 2 || prompts > 0);
    assert.equal(await page.evaluate(() => prompts), 0, 'buffering cannot confirm replacement');
    await page.evaluate(() => { telemetry.failure = 'The video is unavailable or private.'; });
    await page.locator('#desktop-youtube-open-status').filter({hasText:/private/}).waitFor();
    assert.equal(await page.evaluate(() => prompts), 0);
    await page.evaluate(() => { delete telemetry.failure; telemetry.state = 2; });
    await page.locator('#desktop-youtube-open').click();
    await page.locator('#desktop-youtube-open-status').filter({hasText:/private/}).waitFor();
    await page.locator('#cancel-source').click();
    assert.deepEqual(await page.evaluate(() => [prompts,closedCandidates,originalDecoder === document.querySelector('#video'),
      !!originalDecoder.currentSrc,_timelineTags.length]), [1,2,true,true,1]);
    assert.equal(await page.locator('#vid-input').inputValue(), 'local-mode');
    assert.equal(await page.locator('#tag-remarks-input').inputValue(), 'original draft');
  });
});

test('web requires the reported ID before activation and stops if it changes before a mark', async () => {
  await withWorkbench(false, async (page, url) => {
    await installWebPlayer(page);
    await page.goto(url);
    const id = 'M7lc1UVf-VE', other = 'aqz-KE-bpKQ';
    await page.locator('#youtube-url').fill('https://youtu.be/' + id);
    await page.locator('#load-youtube-btn').click();
    await page.evaluate(() => { players[0].videoId = ''; players[0].play(); });
    assert.equal(await page.locator('#vid-input').inputValue(), '', 'unidentified recording cannot activate');
    await page.evaluate(other => { players[0].videoId = other; players[0].play(); }, other);
    await page.locator('#youtube-open-status[data-error]').waitFor();
    assert.equal(await page.evaluate(() => players[0].destroyed), true);
    await page.locator('#load-youtube-btn').click();
    await page.evaluate(() => players[1].play());
    await idIs(page, id);
    await page.evaluate(other => {
      players[1].videoId = other; // No provider state event before the marking click.
      document.querySelector('#start-tag-btn').click();
    }, other);
    assert.equal(await page.evaluate(() => hasIntervalDraft()), false);
    assert.equal(await page.locator('#start-tag-btn').isDisabled(), true);
    assert.equal(await page.evaluate(() => players[1].destroyed), true);
  });
});

test('terminal web provider error cannot rearm marking through Cancel or a stale state event', async () => {
  await withWorkbench(false, async (page, url) => {
    await installWebPlayer(page);
    await page.goto(url);
    await page.locator('#youtube-url').fill('https://youtu.be/M7lc1UVf-VE');
    await page.locator('#load-youtube-btn').click();
    await page.evaluate(() => players[0].play());
    await idIs(page, 'M7lc1UVf-VE');
    await page.locator('#start-tag-btn').click();
    await page.evaluate(() => players[0].fire('onError', 100));
    await page.locator('#cancel-interval-btn').click();
    await page.evaluate(() => players[0].play());
    assert.equal(await page.locator('#start-tag-btn').isDisabled(), true);
    assert.equal(await page.locator('#end-tag-btn').isDisabled(), true);
    await page.keyboard.press('i');
    await page.keyboard.press('o');
    assert.equal(await page.evaluate(() => hasIntervalDraft()), false);
    assert.equal(await page.locator('#tag-list-body tr').count(), 0);
  });
});

test('Focus preserves remarks input through deletion and shows the committed count in every locale', async () => {
  await withWorkbench(false, async (page, url) => {
    await page.goto(url);
    await page.locator('#local-video-input').setInputFiles(fixture);
    await idIs(page, 'local-mode');
    await page.evaluate(() => VideoTagger.core.setLayout('focus'));
    await page.locator('#editor-toggle').click();
    await page.locator('#tag-remarks-input').fill('x');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('io');
    assert.equal(await page.locator('#tag-remarks-input').inputValue(), 'io');
    assert.equal(await page.locator('#end-tag-btn').isDisabled(), true);
    for (const id of ['start-tag-btn', 'end-tag-btn', 'add-interval-btn']) await page.locator('#'+id).click();
    for (const [locale, label] of [['en','Review (1)'],['zh-Hant','檢閱（1）'],['zh-Hans','审阅（1）']]) {
      await page.evaluate(locale => VideoTagger.core.i18n.setLocale(locale), locale);
      assert.equal(await page.locator('#review-toggle').getAttribute('aria-expanded'), 'false');
      assert.equal(await page.locator('#review-toggle').innerText(), label);
    }
  });
});

test('IME boundary Escape stays in the source URL until ordinary Escape returns to File', async () => {
  await withWorkbench(false, async (page, url) => {
    await page.goto(url);
    await page.locator('#local-video-input').setInputFiles(fixture);
    await idIs(page, 'local-mode');
    await page.locator('#menu-file').click();
    await page.locator('[data-open-source="youtube"]').click();
    await page.locator('#youtube-url').dispatchEvent('keydown', {key:'Escape',keyCode:229,isComposing:false});
    assert.equal(await page.evaluate(() => document.activeElement.id), 'youtube-url');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'menu-file');
  });
});

test('web identity drift stops active playback on polling, state changes and provider errors', async () => {
  await withWorkbench(false, async (page, url) => {
    await installWebPlayer(page);
    for (const event of ['poll', 'onStateChange', 'onError']) {
      await page.goto(url);
      await page.locator('#youtube-url').fill('https://youtu.be/M7lc1UVf-VE');
      await page.locator('#load-youtube-btn').click();
      await page.evaluate(() => players[0].play());
      await idIs(page, 'M7lc1UVf-VE');
      await page.locator('#start-tag-btn').click();
      await page.evaluate(event => {
        players[0].videoId = 'aqz-KE-bpKQ';
        if (event !== 'poll') players[0].fire(event, event === 'onError' ? 100 : 1);
      }, event);
      await page.locator('#local-playback-error').filter({hasText:/different video/}).waitFor();
      assert.equal(await page.locator('#end-tag-btn').isDisabled(), true);
      assert.equal(await page.evaluate(() => players[0].destroyed && hasIntervalDraft()), true);
    }
  });
});

test('the native hosted page emits clocks only for the actual video and ends on an ID change', async () => {
  await withWorkbench(true, async page => {
    const origin = 'https://vt-player.test';
    for (const file of ['index.html', 'player.js', 'player.css']) {
      await page.route(origin + '/' + file, route => route.fulfill({path:path.join(__dirname, '../../desktop-player/v1', file)}));
    }
    await page.route('https://www.youtube.com/iframe_api', route => route.fulfill({
      contentType:'application/javascript', body:'window.onYouTubeIframeAPIReady()',
    }));
    await page.addInitScript(() => {
      window.messages = [];
      const bridge = new EventTarget();
      bridge.postMessage = msg => messages.push(msg);
      window.chrome ??= {};
      window.chrome.webview = bridge;
      window.YT = {Player:class {
        constructor(frame, {events}) {
          this.events = events;
          window.provider = this;
          queueMicrotask(events.onReady);
        }
        getVideoUrl() { return 'https://www.youtube.com/watch?v=' + (this.id || ''); }
        getCurrentTime() { return 1; }
        getDuration() { return 120; }
        getPlayerState() { return 3; }
        destroy() { this.destroyed = true; }
      }};
    });
    await page.goto(origin + '/index.html#video=M7lc1UVf-VE&session=fixture1234567890');
    await page.waitForFunction(() => messages.some(m => m.type === 'ready'));
    assert.equal(await page.evaluate(() => messages.some(m => m.type === 'clock')), false);
    await page.evaluate(() => { provider.id = 'M7lc1UVf-VE'; provider.events.onStateChange(); });
    assert.equal(await page.evaluate(() => messages.at(-1).state), 3);
    await page.evaluate(() => { provider.id = 'aqz-KE-bpKQ'; provider.events.onStateChange(); });
    assert.deepEqual(await page.evaluate(() => [messages.at(-1).type, messages.at(-1).code, provider.destroyed]), ['error',1001,true]);
  });
});
