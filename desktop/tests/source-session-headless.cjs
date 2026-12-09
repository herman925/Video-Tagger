const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { withWorkbench, openSourcePicker } = require('./private-workbench.cjs');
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

for (const staged of [false, true]) {
  test((staged ? 'Windows' : 'Web') + ' revalidates the same YouTube session before and after discard confirmation', async () => {
    await withWorkbench(staged, async (page, url) => {
      if (!staged) await installWebPlayer(page);
      await page.addInitScript(staged => {
        window.clock = {seconds:4, duration:120, state:2};
        if (!staged) return;
        window.nativeCalls = [];
        window.__TAURI__ = {core:{async invoke(cmd, args) {
          if (cmd.startsWith('youtube_')) nativeCalls.push({cmd, ...args});
          if (cmd === 'youtube_open') return 'original-native-session';
          if (cmd === 'youtube_snapshot') {
            if (window.rejectSnapshot) {
              window.rejectSnapshot = false;
              throw new Error('Disconnected');
            }
            if (window.deferCheck) {
              window.deferCheck = false;
              await new Promise(resolve => { window.releaseSnapshot = resolve; });
            }
            return {...clock, visible:!!args.frame};
          }
        }}};
      }, staged);
      await page.goto(url);
      const source = 'https://youtu.be/M7lc1UVf-VE';
      await page.locator('#session-file-input').setInputFiles(session(source, 'Before reuse'));
      if (!staged) {
        await page.waitForFunction(() => players.length === 1);
        await page.evaluate(() => players[0].play());
      }
      await idIs(page, 'Before reuse');
      await page.evaluate(() => { window.originalPlayer = ytPlayer; });
      await page.locator('#tag-remarks-input').fill('discard on acceptance');
      const healthy = await openSourcePicker(page, 'session');
      page.once('dialog', d => d.accept());
      await healthy.setFiles(session(source, 'Original'));
      await idIs(page, 'Original');
      assert.ok(await page.evaluate(() => originalPlayer === ytPlayer));
      assert.equal(await page.locator('#tag-remarks-input').inputValue(), '');
      await page.locator('#tag-remarks-input').fill('unsaved original');
      await page.evaluate(staged => {
        window.originalRows = _timelineTags;
        if (!staged) {
          ytPlayer.getCurrentTime = () => clock.seconds;
          ytPlayer.getPlayerState = () => clock.state;
        }
      }, staged);
      const imported = {name:'resume.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify({
        videoSource:'https://www.youtube.com/watch?v=M7lc1UVf-VE', vid:'IMPORTED', tags:[]
      }))};
      const scenarios = ['buffering before', 'buffering during', 'invalid time', 'decline', 'cancel', 'failure'];
      if (staged) scenarios.unshift('snapshot rejected');
      for (const scenario of scenarios) {
        const picker = await openSourcePicker(page, 'session');
        await page.evaluate(({scenario, staged}) => {
          clock.state = scenario === 'buffering before' ? 3 : 2;
          clock.seconds = 4;
          window.prompts = 0;
          window.confirm = () => {
            prompts++;
            if (scenario === 'buffering during') clock.state = 3;
            if (scenario === 'invalid time') clock.seconds = clock.duration + 1;
            if (scenario === 'snapshot rejected') window.rejectSnapshot = true;
            if (scenario === 'cancel') {
              if (staged) window.deferCheck = true;
              else document.querySelector('#cancel-source').click();
            }
            if (scenario === 'failure') {
              if (staged) clock.failure = 'The video is unavailable or private.';
              else players[0].videoId = 'aqz-KE-bpKQ';
            }
            return scenario !== 'decline';
          };
          if (staged) window.callOffset = nativeCalls.length;
        }, {scenario, staged});
        await picker.setFiles(imported);
        if (scenario === 'cancel' && staged) {
          await page.waitForFunction(() => window.releaseSnapshot);
          await page.locator('#cancel-source').click();
          await page.evaluate(() => releaseSnapshot());
        }
        await page.waitForFunction(() => document.querySelector('#source-match[data-error]') ||
          !document.body.classList.contains('source-selecting'));
        assert.deepEqual(await page.evaluate(() => [currentVID, _timelineTags === originalRows,
          _timelineTags.length, currentVideoSource, document.querySelector('#tag-remarks-input').value, prompts]),
        ['Original', true, 1, source, 'unsaved original', scenario === 'buffering before' ? 0 : 1], scenario);
        const pickerClosed = scenario === 'decline' || scenario === 'cancel';
        if (staged && !pickerClosed) {
          const calls = await page.evaluate(() => nativeCalls.slice(callOffset));
          assert.ok(calls.length >= (scenario === 'buffering before' ? 1 : 2), scenario);
          assert.ok(calls.every(c => c.cmd === 'youtube_snapshot' && c.session === 'original-native-session' && c.frame === null), scenario);
        }
        if (!pickerClosed) await page.locator('#cancel-source').click();
        if (scenario !== 'failure') assert.ok(await page.evaluate(() => ytPlayer === originalPlayer));
      }
      assert.equal(await page.evaluate(staged => staged ? nativeCalls.filter(c => c.cmd === 'youtube_open').length : players.length, staged), 1);
    });
  });
}

for (const [scenario, expectedPrompts] of [
  ['decline', 1], ['accept', 1], ['reject after acceptance', 1],
  ['reject before confirmation', 0], ['cancel', 0], ['supersede', 0],
]) {
  test(`Windows opener protects a draft selected during readiness: ${scenario}`, () => withWorkbench(true, async (page, url) => {
    await page.addInitScript(scenario => {
      window.prompts = 0;
      window.confirm = () => {
        prompts++;
        return scenario === 'accept' || scenario === 'reject after acceptance';
      };
      window.__TAURI__ = {core:{async invoke(cmd, args) {
        if (cmd === 'youtube_open') return 'original-native-session';
        if (cmd !== 'youtube_snapshot') return null;
        // Hold the shared commit's readiness snapshot, not a background poll.
        if (window.holdReadiness && /at commit \(.*\/js\/core\/source\.js:/.test(new Error().stack)) {
          window.holdReadiness = false;
          await new Promise(resolve => { window.releaseReadiness = resolve; });
          if (scenario === 'reject before confirmation') throw new Error('Disconnected');
        } else if (scenario === 'reject after acceptance' && prompts &&
            /at commit \(.*\/js\/core\/source\.js:/.test(new Error().stack)) {
          throw new Error('Disconnected');
        }
        return {seconds:4, duration:120, state:2, visible:!!args.frame};
      }}};
    }, scenario);
    await page.goto(url);
    const source = 'https://youtu.be/M7lc1UVf-VE';
    await page.locator('#session-file-input').setInputFiles(session(source, 'Original'));
    await idIs(page, 'Original');
    await page.evaluate(() => {
      window.originalRows = _timelineTags;
      const library = VideoTagger.tagging.library;
      const transaction = library.transaction;
      library.transaction = async change => {
        if (change) {
          library.transaction = transaction;
          await new Promise(resolve => { window.releaseTagWrite = resolve; });
        }
        return transaction(change);
      };
    });
    const label = 'Delayed draft label';
    const search = page.locator('#draft-tag-search');
    await search.fill(label);
    await search.press('Enter');
    await page.waitForFunction(() => window.releaseTagWrite);

    const picker = await openSourcePicker(page, 'session');
    await page.evaluate(() => { window.holdReadiness = true; });
    await picker.setFiles(session(source, 'Replacement'));
    await page.waitForFunction(() => window.releaseReadiness);
    assert.deepEqual(await page.evaluate(() => [currentVID, hasUnsavedChanges, hasIntervalDraft(), prompts]),
      ['Original', false, false, 0]);
    await page.evaluate(() => releaseTagWrite());
    await page.waitForFunction(() => hasIntervalDraft());
    const selection = page.locator('#draft-selected-tags');
    assert.equal(await selection.textContent(), label);

    if (scenario === 'cancel') await page.locator('#cancel-source').click();
    if (scenario === 'supersede') {
      await page.locator('#desktop-youtube-url').fill('https://example.com/invalid');
      await page.locator('#desktop-youtube-open').click();
      await page.locator('#desktop-youtube-open-status[data-error]').waitFor();
    }
    await page.evaluate(async () => {
      releaseReadiness();
      // Let the resolved snapshot and its commit continuation drain, even on abort.
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    if (scenario.startsWith('reject')) await page.locator('#source-match[data-error]').waitFor();
    if (scenario === 'decline' || scenario === 'accept') await page.locator('#cancel-source').waitFor({state:'hidden'});

    const state = await page.evaluate(() => ({prompts, vid:currentVID, draft:hasIntervalDraft()}));
    assert.equal(state.prompts, expectedPrompts, `Unexpected confirmation count; final state: ${JSON.stringify(state)}`);
    if (scenario === 'accept') {
      assert.equal(state.vid, 'Replacement');
      assert.equal(state.draft, false);
    } else {
      assert.equal(state.vid, 'Original');
      assert.equal(state.draft, true);
      assert.equal(await selection.textContent(), label);
      assert.ok(await page.evaluate(() => _timelineTags === originalRows));
    }
  }));
}

for (const scenario of ['clean candidate', 'draft canceled during readiness', 'selection canceled during readiness']) {
  test(`Windows candidate visibility lease: ${scenario} (controlled native boundary)`, () => withWorkbench(true, async (page, url) => {
    await page.addInitScript(() => {
      window.prompts = 0;
      window.leases = [];
      window.closedCandidates = [];
      window.nativeClock = {seconds:4, duration:120, state:1};
      window.confirm = () => { prompts++; return false; };
      window.__TAURI__ = {core:{async invoke(cmd, args) {
        if (cmd === 'youtube_open') return 'candidate';
        if (cmd === 'youtube_close') closedCandidates.push(args.session);
        if (cmd !== 'youtube_snapshot') return null;
        // Model the existing native/hosted visibility contract: hiding pauses,
        // granting a visible lease again does not autoplay the official player.
        leases.push(args.frame);
        if (!args.frame) nativeClock.state = 2;
        if (window.holdReadiness && /at commit \(.*\/js\/core\/source\.js:/.test(new Error().stack)) {
          window.holdReadiness = false;
          await new Promise(resolve => { window.releaseReadiness = resolve; });
        }
        return {...nativeClock, visible:!!args.frame};
      }}};
    });
    await page.goto(url);
    await page.locator('#session-file-input').setInputFiles(session('original.webm', 'Original'));
    await page.locator('#local-video-input').setInputFiles(await local('original.webm'));
    await idIs(page, 'Original');
    if (scenario !== 'clean candidate') await page.locator('#tag-remarks-input').fill('Temporary draft');
    await page.evaluate(() => {
      window.originalRows = _timelineTags;
      window.originalDecoder = document.querySelector('#video');
      window.holdReadiness = true;
      VideoTagger.core.openSource('youtube');
    });
    await page.locator('#desktop-youtube-url').fill('https://youtu.be/M7lc1UVf-VE');
    await page.locator('#desktop-youtube-open').click();
    await page.waitForFunction(() => window.releaseReadiness);
    assert.equal(await page.locator('#cancel-interval-btn').isVisible(), false);
    assert.equal(await page.evaluate(() => leases.at(-1) === null), scenario !== 'clean candidate',
      'Only the initially pending draft revokes the candidate preview lease at the held check');
    assert.deepEqual(await page.evaluate(() => [currentVID, hasUnsavedChanges, hasIntervalDraft(), _timelineTags === originalRows]),
      ['Original', false, scenario !== 'clean candidate', true]);
    if (scenario === 'draft canceled during readiness') {
      // Controlled, not a user-reachable click: the opener hides draft controls.
      // Invoke the real Cancel handler rather than injecting clean/draft flags.
      await page.locator('#cancel-interval-btn').evaluate(button => button.click());
      assert.deepEqual(await page.evaluate(() => [currentVID, hasUnsavedChanges, hasIntervalDraft(), _timelineTags === originalRows]),
        ['Original', false, false, true]);
    }
    if (scenario === 'selection canceled during readiness') await page.locator('#cancel-source').click();
    await page.evaluate(async () => {
      releaseReadiness();
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    assert.equal(await page.evaluate(() => prompts), 0);
    if (scenario === 'selection canceled during readiness') {
      assert.deepEqual(await page.evaluate(() => [currentVID, hasUnsavedChanges, hasIntervalDraft(),
        _timelineTags === originalRows, document.querySelector('#video') === originalDecoder, closedCandidates]),
      ['Original', false, true, true, true, ['candidate']]);
      assert.equal(await page.locator('#tag-remarks-input').inputValue(), 'Temporary draft');
    } else {
      await idIs(page, 'M7lc1UVf-VE');
      await page.waitForFunction(() => leases.at(-1) !== null && ytPlayer.getPlayerState() === 2);
      assert.deepEqual(await page.evaluate(() => [currentVideoSource, hasUnsavedChanges, hasIntervalDraft(), _timelineTags.length,
        document.querySelector('#tag-remarks-input').value, closedCandidates]),
      ['https://youtu.be/M7lc1UVf-VE', false, false, 0, '', []]);
      // Both clean and canceled-draft paths regain a visible lease and remain
      // paused: ordinary activation also hides the frame before leaving opener.
      assert.ok(await page.evaluate(() => leases.some(frame => frame === null)));
      assert.equal(await page.locator('#desktop-youtube-frame').isVisible(), true);
    }
  }));
}

for (const reuse of [false, true]) {
  test('local decoder failure during confirmation preserves the session when ' + (reuse ? 'resuming the same file' : 'opening a replacement'), async () => {
    await withWorkbench(false, async (page, url) => {
      await page.goto(url);
      await page.locator('#session-file-input').setInputFiles(session('old.webm', 'Original'));
      await page.locator('#local-video-input').setInputFiles(await local('old.webm'));
      await idIs(page, 'Original');
      await page.locator('#tag-remarks-input').fill('local draft');
      await page.evaluate(reuse => {
        window.originalDecoder = document.querySelector('#video');
        window.originalRows = _timelineTags;
        let decoder = originalDecoder;
        if (!reuse) originalDecoder.cloneNode = function(deep) {
          return decoder = HTMLVideoElement.prototype.cloneNode.call(this, deep);
        };
        window.confirm = () => {
          Object.defineProperty(decoder, 'readyState', {value:0});
          return true;
        };
      }, reuse);
      const picker = await openSourcePicker(page, reuse ? 'session' : 'local');
      await picker.setFiles(reuse ? session('old.webm', 'IMPORTED') : await local('new.webm'));
      await page.waitForFunction(() => document.querySelector('#source-match[data-error]') ||
        document.querySelector('#local-media-error').textContent || !document.body.classList.contains('source-selecting'));
      assert.deepEqual(await page.evaluate(() => [currentVID, currentVideoSource, _timelineTags === originalRows,
        document.querySelector('#video') === originalDecoder, document.querySelector('#tag-remarks-input').value]),
      ['Original', 'old.webm', true, true, 'local draft']);
    });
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
        window.frameDuringConfirm = window.previewFrame;
        telemetry.failure = 'The video is unavailable or private.';
        return true;
      };
      window.__TAURI__ = {core:{async invoke(cmd, args) {
        if (cmd === 'youtube_open') return 'native-candidate';
        if (cmd === 'youtube_close') closedCandidates++;
        if (cmd === 'youtube_snapshot') {
          snapshots++;
          window.previewFrame = args.frame;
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
    assert.equal(await page.evaluate(() => frameDuringConfirm), null);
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

test('the candidate stays paused through replacement confirmation and is destroyed on decline', async () => {
  await withWorkbench(false, async (page, url) => {
    await installWebPlayer(page);
    await page.goto(url);
    await page.locator('#local-video-input').setInputFiles(fixture);
    await idIs(page, 'local-mode');
    await page.locator('#tag-remarks-input').fill('keep this draft');
    await page.evaluate(() => {
      window.confirm = () => {
        window.statesDuringConfirm = [players[0].state];
        players[0].play(); // The provider can deliver a late PLAYING callback.
        statesDuringConfirm.push(players[0].state);
        return false;
      };
      VideoTagger.core.openSource('youtube');
    });
    await page.locator('#youtube-url').fill('https://youtu.be/M7lc1UVf-VE');
    await page.locator('#load-youtube-btn').click();
    await page.evaluate(() => players[0].play());
    assert.deepEqual(await page.evaluate(() => statesDuringConfirm), [2,2]);
    assert.equal(await page.evaluate(() => players[0].destroyed), true);
    assert.equal(await page.locator('#tag-remarks-input').inputValue(), 'keep this draft');
  });
});
