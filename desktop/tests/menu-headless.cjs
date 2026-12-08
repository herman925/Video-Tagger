const assert = require('node:assert/strict');
const path = require('node:path');
const { withWorkbench } = require('./private-workbench.cjs');

async function commands(page, url) {
  page.setDefaultTimeout(3500);
  await page.addInitScript(() => { window.showSaveFilePicker = undefined; });
  await page.goto(url);
  const byId = id => page.locator('#' + id);
  const focused = locator => locator.evaluate(el => document.activeElement === el);
  const file = byId('menu-file');
  const playback = byId('menu-playback');
  const view = byId('menu-view');
  const help = byId('menu-help');
  const press = key => page.keyboard.press(key);
  assert.deepEqual(await page.locator('.command-nav [aria-expanded]').allTextContents(), ['File', 'Playback', 'View', 'Help']);
  await file.focus();
  await press('Enter');
  assert.ok(await focused(page.locator('[data-open-source="local"]')));
  await press('ArrowDown');
  assert.ok(await focused(page.locator('[data-open-source="youtube"]')));
  await press('Escape');
  assert.ok(await focused(file));
  await file.click();
  await byId('youtube-url').click();
  assert.equal(await file.getAttribute('aria-expanded'), 'false');
  assert.ok(await focused(byId('youtube-url')), 'outside input keeps focus');
  await help.click();
  await press('Space');
  const dialog = byId('shortcut-help-modal');
  assert.ok(await dialog.isVisible());
  await press('Shift+Tab');
  assert.ok(await focused(dialog.locator('button').last()));
  await press('Escape');
  assert.ok(await focused(help));

  await view.click();
  await byId('interface-language').selectOption('zh-Hant');
  assert.equal(await file.innerText(), '檔案');
  await byId('interface-language').selectOption('zh-Hans');
  assert.equal(await file.innerText(), '文件');
  await byId('interface-language').selectOption('en');
  await byId('theme-toggle-header').click();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');

  await byId('local-video-input').setInputFiles(path.join(__dirname, 'fixtures/local-mode.webm'));
  await page.locator('body.local-media-active').waitFor();
  await byId('tag-remarks-input').fill('保留 io');
  await page.evaluate(() => document.body.classList.add('source-selecting'));
  await page.locator('.brand-title').click();
  await press('i');
  assert.ok(await byId('end-tag-btn').isDisabled(), 'a retained workspace cannot mark during source selection');
  await page.evaluate(() => document.body.classList.remove('source-selecting'));
  await playback.click();
  await press('i');
  await press('?');
  assert.ok(await byId('end-tag-btn').isDisabled());
  assert.ok(!await dialog.isVisible());
  await page.getByRole('button', { name: 'Mute', exact: true }).click();
  assert.ok(await byId('video').evaluate(video => video.muted));
  await playback.click();
  await page.getByRole('button', { name: 'Unmute', exact: true }).click();
  assert.ok(!await byId('video').evaluate(video => video.muted));
  for (const paused of [false, true]) {
    await playback.click();
    await page.getByRole('button', { name: 'Play/Pause', exact: true }).click();
    await page.waitForFunction(expected => document.querySelector('video').paused === expected, paused);
  }
  await playback.click();
  await page.locator('[data-focus-control="#jump-time-input"]').click();
  assert.ok(await focused(byId('jump-time-input')));
  await byId('jump-time-input').fill('1');
  const previousTime = await byId('video').evaluate(video => video.currentTime);
  await byId('jump-time-input').dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  assert.equal(await byId('video').evaluate(video => video.currentTime), previousTime, 'IME confirmation leaves playback alone');
  await byId('jump-time-btn').click();
  assert.equal(await byId('video').evaluate(video => video.currentTime), 1);
  assert.equal(await byId('tag-remarks-input').inputValue(), '保留 io');
  await byId('open-add-tag-modal-btn').click();
  const tags = byId('add-tag-modal');
  await tags.locator('button').first().focus();
  await press('Shift+Tab');
  assert.ok(await focused(tags.locator('button').last()));
  await press('?');
  assert.ok(!await dialog.isVisible());
  await press('Escape');
  assert.ok(await focused(byId('open-add-tag-modal-btn')));

  await playback.click();
  await page.getByRole('button', { name: 'Playback speed', exact: true }).click();
  assert.ok(await focused(page.locator('.speed-pill.active')));
  await page.locator('[data-speed="1.5"]').click();
  assert.equal(await byId('video').evaluate(video => video.playbackRate), 1.5);
  await playback.click();
  await page.getByRole('button', { name: 'Volume', exact: true }).click();
  await press('Home');
  await press('ArrowRight');
  assert.equal(await byId('video').evaluate(video => video.volume), .01);

  // Mark and export a real interval with the session and spreadsheet commands.
  await byId('start-tag-btn').click();
  await byId('jump-time-input').fill('2');
  await byId('jump-time-btn').click();
  await byId('end-tag-btn').click();
  await byId('add-interval-btn').click();
  await page.getByRole('button', { name: /Edit remarks for interval 1/ }).click();
  await byId('remarks-modal-text').dispatchEvent('keydown', { key: 'Escape', isComposing: true });
  assert.ok(await byId('remarks-modal').isVisible());
  await press('Escape');
  await file.click();
  for (const [selector, extension] of [
    ['#export-btn', '.csv'], ['#export-xlsx-btn', '.xlsx'], ['[data-click-control="#save-btn"]', '.json'],
  ]) {
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator(selector).click()]);
    assert.ok(download.suggestedFilename().endsWith(extension));
    assert.equal(await download.failure(), null);
    if (extension !== '.json') assert.ok((await byId('csv-status').innerText()).includes(download.suggestedFilename()));
  }

  // Check the menu side of the source/layout contracts, including focus at handoff.
  await page.evaluate(() => {
    window.commandCalls = [];
    for (const method of ['openSource', 'setLayout', 'setReview']) {
      VideoTagger.core[method] = value => commandCalls.push([method, value, document.activeElement.id]);
    }
  });
  for (const kind of ['local', 'youtube', 'session']) {
    await file.click();
    await page.locator('[data-open-source="' + kind + '"]').click();
  }
  for (const [kind, value] of [['layout', 'focus'], ['layout', 'workbench'], ['review', 'summary'], ['review', 'list']]) {
    await view.click();
    await page.locator('[data-set-' + kind + '="' + value + '"]').click();
  }
  assert.deepEqual(await page.evaluate(() => commandCalls), [
    ...['local', 'youtube', 'session'].map(value => ['openSource', value, 'menu-file']),
    ['setLayout', 'focus', 'menu-view'], ['setLayout', 'workbench', 'menu-view'],
    ['setReview', 'summary', 'menu-view'], ['setReview', 'list', 'menu-view'],
  ]);
  for (const width of [1240, 440, 320]) {
    await page.setViewportSize({ width, height: 500 });
    for (const trigger of [file, playback, view, help]) {
      await trigger.click();
      const box = await byId(await trigger.getAttribute('aria-controls')).boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1);
      const unobstructed = await page.evaluate(({ x, y }) =>
        !!document.elementFromPoint(x, y)?.closest('.command-panel'), { x: box.x + 8, y: box.y + box.height - 8 });
      assert.ok(unobstructed, 'the command panel remains above the workspace');
      await press('Escape');
    }
  }
}

async function nativeMenus(page, url) {
  await page.addInitScript(() => {
    window.framesSent = [];
    window.__TAURI__ = { core: { invoke: async (command, args) => {
      if (command === 'youtube_open') return 'menu-session';
      if (command === 'youtube_snapshot') {
        framesSent.push(args.frame);
        return { duration: 30, seconds: 0, state: 2, visible: !!args.frame };
      }
      if (command === 'csv_folder') return 'C:/Fixture';
      if (command === 'youtube_control' && args.action.type === 'seek') window.requestedSeconds = args.action.seconds;
      return null;
    } } };
  });
  await page.goto(url);
  await page.locator('#desktop-youtube-url').fill('https://www.youtube.com/watch?v=M7lc1UVf-VE');
  await page.locator('#desktop-youtube-open').click();
  const visibleFrame = () => page.waitForFunction(() => !!framesSent.at(-1));
  await visibleFrame();
  for (const name of ['file', 'playback', 'view', 'help']) {
    await page.locator('#menu-' + name).click();
    await page.waitForFunction(() => framesSent.at(-1) === null);
    if (name === 'playback') {
      assert.ok(await page.locator('.provider-controls').isVisible());
      assert.deepEqual(await page.locator('#playback-commands button:visible').allTextContents(), ['Jump to time']);
    }
    if (name === 'help') {
      await page.locator('[data-keyboard-help]').click();
      assert.ok(await page.locator('#shortcut-help-modal').isVisible());
      assert.ok(!await page.locator('#shortcut-help-modal kbd').filter({ hasText: 'Space' }).isVisible());
      assert.equal(await page.evaluate(() => framesSent.at(-1)), null);
    }
    await page.keyboard.press('Escape');
    await visibleFrame();
  }
  await page.setViewportSize({ width: 440, height: 460 });
  await page.locator('#jump-time-input').fill('2');
  await page.locator('#jump-time-input').scrollIntoViewIfNeeded();
  await page.waitForFunction(() => framesSent.at(-1) === null);
  await page.locator('#jump-time-btn').click();
  await page.waitForFunction(() => window.requestedSeconds === 2, null, { timeout: 3500 });
}

async function webPlayerRates(page, url) {
  await page.addInitScript(() => {
    window.YT = { Player: class {
      constructor(mount, { events, videoId }) {
        this.videoId = videoId;
        this.frame = document.createElement('iframe');
        mount.replaceWith(this.frame);
        this.rate = 1;
        this.events = events;
        setTimeout(() => events.onReady({ target: this }));
      }
      destroy() { this.frame.remove(); }
      getCurrentTime() { return 0; }
      getVideoUrl() { return 'https://www.youtube.com/watch?v=' + this.videoId; }
      getDuration() { return 30; }
      getPlayerState() { return 5; }
      getAvailablePlaybackRates() { return [1, 2]; }
      getPlaybackRate() { return this.rate; }
      setPlaybackRate(value) {
        this.rate = value;
        this.events.onPlaybackRateChange?.({ target: this, data: value });
      }
    }};
  });
  await page.goto(url);
  await page.locator('#youtube-url').fill('https://www.youtube.com/watch?v=M7lc1UVf-VE');
  await page.locator('#load-youtube-btn').click();
  await page.locator('body.youtube-mode').waitFor();
  assert.ok(await page.locator('[data-speed="3"]').isDisabled());
  await page.locator('[data-speed="2"]').click();
  assert.equal(await page.evaluate(() => ytPlayer.rate), 2);
  await page.evaluate(() => ytPlayer.setPlaybackRate(1));
  assert.equal(await page.locator('[data-speed="1"]').getAttribute('aria-pressed'), 'true');
}

(async () => {
  await withWorkbench(false, commands);
  await withWorkbench(false, webPlayerRates);
  await withWorkbench(true, nativeMenus);
  console.log('Web header commands and staged Windows native overlay checks passed');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
