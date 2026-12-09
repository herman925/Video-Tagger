const assert = require('node:assert/strict');
const path = require('node:path');
const { withWorkbench } = require('./private-workbench.cjs');

async function checkDraftActions(page, width) {
  for (const [locale, add, cancel, browse, search] of [
    ['zh-Hant', '加入片段', '取消', '瀏覽標籤（已選 3 個）', '尋找或建立標籤'],
    ['zh-Hans', '添加片段', '取消', '浏览标签（已选 3 个）', '查找或创建标签'],
    ['en', 'Add Interval', 'Cancel', 'Browse tags (3 selected)', 'Find or create a tag']
  ]) {
    await page.evaluate(locale => VideoTagger.core.i18n.setLocale(locale), locale);
    assert.ok(await page.getByRole('button', {name: browse, exact: true}).isVisible(), locale);
    assert.ok(await page.getByRole('searchbox', {name: search, exact: true}).isVisible(), locale);
    const row = page.locator('.bench-draft-actions');
    for (const name of [add, cancel]) {
      const button = row.getByRole('button', {name, exact: true});
      assert.ok(await button.isEnabled(), name);
      const fits = await button.evaluate(el => {
        const text = document.createRange();
        text.selectNodeContents(el);
        const lines = text.getClientRects();
        const box = el.getBoundingClientRect();
        return lines.length === 1 && lines[0].left >= box.left && lines[0].right <= box.right;
      });
      assert.ok(fits, name + ' must fit on one line at ' + width);
    }
    if (width === 440) {
      const buttons = await row.locator('button').evaluateAll(els => els.map(el => el.getBoundingClientRect().toJSON()));
      const box = await row.boundingBox();
      const [first, second] = buttons;
      assert.equal(first.y, second.y);
      assert.ok(Math.abs(first.width - second.width) <= 1);
      assert.ok(Math.abs(first.left - box.x) <= 1 && Math.abs(second.right - box.x - box.width) <= 1);
    }
  }
}

async function check(page, url) {
  await page.goto(url);
  await page.locator('#local-video-input').setInputFiles(path.join(__dirname, 'fixtures/local-mode.webm'));
  await page.waitForSelector('body.local-media-active');
  assert.ok(await page.locator('.bench-source #vid-input').count(), 'editable Recording ID belongs with the source');
  assert.ok(await page.locator('.bench-source #save-btn').count());
  assert.ok(await page.locator('.bench-source #session-save-status').count());

  await page.evaluate(() => { window.originalMedia = document.querySelector('video'); });
  await page.locator('#audio-mode-toggle').click();
  await page.locator('#start-tag-btn').click();
  const remarks = '觀察：共同閱讀。 A longer observation that wraps in the review card. '.repeat(5).trim();
  await page.locator('#tag-remarks-input').fill(remarks);
  await page.getByRole('button', {name: 'Cantonese', exact: true}).click();
  const search = page.getByRole('searchbox', {name: 'Find or create a tag'});
  for (const tag of ['Reading', 'Play']) {
    await search.fill(tag);
    await page.locator('#draft-tag-results').getByRole('button', {name: 'Create “' + tag + '”'}).click();
    await page.waitForFunction(tag => document.querySelector('#draft-selected-tags').textContent.includes(tag), tag);
  }
  const inline = page.locator('#draft-tag-options');
  const playChip = inline.getByRole('button', {name:'Play', exact:true});
  assert.equal(await playChip.getAttribute('aria-pressed'), 'true');
  await playChip.click();
  assert.equal(await playChip.getAttribute('aria-pressed'), 'false');
  await playChip.press('Space');
  assert.equal(await playChip.getAttribute('aria-pressed'), 'true');
  assert.ok(await playChip.evaluate(el => el === document.activeElement), 'The one-click chip keeps focus');

  await search.fill('Reading');
  assert.ok(!await inline.isVisible());
  assert.ok(await page.locator('#draft-tag-results').getByRole('button', {name:'Reading', exact:true}).isVisible());
  assert.equal(await page.locator('#draft-tag-results').getByRole('button', {name:/Create/}).count(), 0);
  await search.press('Escape');
  assert.ok(await inline.isVisible());
  const manage = page.locator('#draft-manage-tags');
  await manage.click();
  await page.locator('#manage-tags-modal').getByRole('button', {name:'Done', exact:true}).click();
  assert.ok(await manage.evaluate(el => el === document.activeElement), 'Direct Manage returns to the interval editor');
  assert.equal(await playChip.getAttribute('aria-pressed'), 'true');

  const browse = page.getByRole('button', {name: /^Browse tags/});
  await browse.press('Enter');
  const picker = page.getByRole('dialog', {name: 'Browse tags'});
  assert.ok(await picker.getByRole('button', {name: 'Play', exact: true}).isVisible());
  await picker.getByRole('button', {name: 'Done'}).press('Enter');
  assert.ok(await browse.evaluate(el => el === document.activeElement));
  await search.fill('共同閱讀');
  for (const key of ['ArrowDown', 'Escape']) await search.dispatchEvent('keydown', {key, isComposing: true});
  assert.ok(await search.evaluate(el => el === document.activeElement));
  assert.equal(await search.inputValue(), '共同閱讀');
  await search.press('ArrowDown');
  assert.ok(await page.getByRole('button', {name: 'Create “共同閱讀”'}).evaluate(el => el === document.activeElement));
  await page.keyboard.press('Enter');
  const selection = 'Reading, Play, 共同閱讀';
  await inline.getByRole('button', {name:'共同閱讀', exact:true, pressed:true}).waitFor();
  await page.locator('#end-tag-btn').click();
  await page.locator('#vid-input').fill('LAYOUT-FIXTURE');
  await page.locator('video').evaluate(el => { el.pause(); el.currentTime = 1.75; });
  await page.waitForFunction(() => !document.querySelector('video').seeking);
  await page.locator('#tag-remarks-input').focus();
  await page.evaluate(() => { window.originalDraft = document.activeElement; });
  for (const [width, height] of [[1280, 900], [1280, 600], [320, 460], [440, 700]]) {
    await page.setViewportSize({width, height});
    let workbenchWidth;
    for (const mode of ['workbench', 'focus']) {
      await page.evaluate(mode => { VideoTagger.core.setLayout(mode); scrollTo(0, 0); }, mode);
      await checkDraftActions(page, width);
      const wide = width === 1280 && height === 900;
      assert.equal(await inline.isVisible(), wide, 'the one-click chips appear only in the wide editor');
      assert.equal(await manage.isVisible(), wide, 'direct management is reserved for the wide editor');
      assert.ok(await browse.isVisible(), 'Browse tags stays available');
      assert.equal(await inline.locator('[data-tag-value="Play"]').getAttribute('aria-pressed'), 'true',
        'changing the layout preserves the selection');
      const {playerWidth} = await checkPlacement(page, width, height);
      if (mode === 'workbench') workbenchWidth = playerWidth;
      else if (width === 1280 && height === 900) assert.ok(playerWidth > workbenchWidth, 'Focus gives the player more room');
      await checkDraftState(page, remarks, selection);
    }
  }
  await page.evaluate(() => VideoTagger.core.i18n.setLocale('zh-Hant'));
  assert.equal(await page.getByRole('button', {name: '收合草稿'}).count(), 1);
  assert.equal(await page.locator('#draft-selected-tags').textContent(), selection);
  await page.evaluate(() => VideoTagger.core.i18n.setLocale('en'));
  const review = page.locator('.bench-review');
  assert.ok(await review.isHidden(), 'Focus review starts closed');
  await page.locator('#review-toggle').click();
  await page.locator('#tag-remarks-input').focus();
  for (const [width, height] of [[1280, 900], [440, 700]]) {
    await page.setViewportSize({width, height});
    for (const mode of ['workbench', 'focus']) {
      await page.evaluate(mode => { VideoTagger.core.setLayout(mode); scrollTo(0, 0); }, mode);
      assert.ok(await review.isVisible(), 'open Review persists through a layout change');
      await checkPlacement(page, width, height);
      await checkDraftState(page, remarks, selection);
    }
  }
  await page.getByRole('tab', {name: 'Tag list'}).focus();
  await page.keyboard.press('ArrowRight');
  assert.ok(await page.getByRole('tabpanel', {name: 'Tag summary'}).isVisible());
  await page.keyboard.press('Escape');
  assert.ok(await review.isHidden());
  assert.ok(await page.locator('#review-toggle').evaluate(node => node === document.activeElement));
  await page.locator('#add-interval-btn').click();
  assert.deepEqual(await page.evaluate(() => _timelineTags[0].label), ['Reading', 'Play', '共同閱讀']);
  await page.evaluate(() => VideoTagger.core.setReview('list'));
  await page.getByRole('button', {name: /Edit languages for interval 1/}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', {name: 'Mandarin'}).click();
  await dialog.getByRole('button', {name: 'Save Changes'}).click();
  assert.deepEqual(await page.evaluate(() => _timelineTags[0].languages), ['Cantonese','Mandarin']);
  assert.ok(await page.getByRole('button', {name: /Edit languages for interval 1/}).evaluate(el => el === document.activeElement));
  await page.evaluate(() => VideoTagger.core.setLayout('workbench'));
  await page.getByRole('button', {name: 'Review (1)', exact: true}).click();
  assert.ok(await page.getByRole('tab', {name: 'Tag list'}).evaluate(el => el === document.activeElement));
  await checkPopulatedReview(page, remarks);
  await page.locator('#audio-mode-toggle').click();
  await page.locator('#menu-view').click();
  await page.locator('#theme-toggle-header').click();
  assert.ok(await page.locator('body.dark-theme.audio-mode-active').count());
  for (const [width, height] of [[1280, 900], [440, 700]]) {
    await page.setViewportSize({width, height});
    for (const mode of ['workbench', 'focus']) {
      await page.evaluate(mode => { VideoTagger.core.setLayout(mode); VideoTagger.core.setReview('list'); scrollTo(0, 0); }, mode);
      if (await page.locator('#draft-fields').isHidden()) await page.locator('#editor-toggle').click();
      assert.ok(await page.locator('#video-player').isHidden());
      await checkPlacement(page, width, height);
    }
  }
  console.log('Desktop and compact layout, draft, review, and language editing passed');
}

async function checkPlacement(page, width, height) {
  const bounds = await page.evaluate(() => {
    const rect = selector => document.querySelector(selector).getBoundingClientRect().toJSON();
    return {
      picture: rect('#video-player'), transport: rect('.bench-transport'), marks: rect('.bench-marking'),
      editor: rect('.bench-capture'), workspace: rect('#player-panel'), review: rect('#workspace-review'),
      shortcut: rect('#review-toggle'), recordingId: rect('#vid-input'), overflow: document.documentElement.scrollWidth > innerWidth,
      capture: ['#tag-remarks-input', '#start-tag-btn', '#end-tag-btn', '#add-interval-btn', '#cancel-interval-btn',
        '#open-add-tag-modal-btn', '.session-language-pill'].map(rect)
    };
  });
  const {picture, transport, marks, editor, workspace, review, shortcut} = bounds;
  assert.ok(!bounds.overflow && shortcut.width > 0 && shortcut.height > 0, 'Review shortcut visible without horizontal overflow');
  assert.ok(bounds.recordingId.width >= 48, 'Recording ID leaves room to edit at ' + width);
  if (width === 1280 && height === 900) {
    assert.ok(editor.left >= marks.right && editor.left >= transport.right, 'editor sits to the right of playback and marks');
    const stage = picture.height ? picture : transport;
    assert.ok(Math.abs(editor.top - stage.top) < 2, 'editor aligns with the top of the player');
  } else {
    assert.ok(editor.top >= marks.bottom - 1 && Math.abs(editor.width - workspace.width) <= 1,
      'constrained workspace stacks the editor after marking');
    if (width === 440 && height === 700) {
      assert.ok(bounds.capture.every(r => r.height >= 24 && r.top >= 0 && r.bottom <= height), JSON.stringify(bounds));
    }
  }
  if (review.width) {
    assert.ok(review.top >= workspace.bottom - 1 && Math.abs(review.width - workspace.width) <= 1,
      'open Review spans the workspace below the player and editor');
  }
  return { playerWidth: transport.width };
}

async function checkDraftState(page, remarks, selection) {
  assert.deepEqual(await page.evaluate(() => ({
    samePlayer: document.querySelector('video') === window.originalMedia,
    sameEditor: document.activeElement === window.originalDraft,
    time: document.querySelector('video').currentTime,
    id: document.querySelector('#vid-input').value,
    notes: document.querySelector('#tag-remarks-input').value,
    language: document.querySelector('.session-language-pill[aria-pressed=true]')?.dataset.lang,
    tags: document.querySelector('#draft-selected-tags').textContent
  })), {samePlayer: true, sameEditor: true, time: 1.75, id: 'LAYOUT-FIXTURE', notes: remarks,
    language: 'Cantonese', tags: selection});
}

async function checkPopulatedReview(page, remarks) {
  const video = page.locator('video');
  await video.evaluate(el => { el.pause(); el.currentTime = 1.75; });
  await page.waitForFunction(() => !document.querySelector('video').seeking);
  for (const width of [1280, 440]) {
    await page.setViewportSize({width, height: width === 440 ? 700 : 1024});
    for (const mode of ['workbench', 'focus']) {
      await page.evaluate(mode => { VideoTagger.core.setLayout(mode); VideoTagger.core.setReview('list'); }, mode);
      for (const locale of ['en', 'zh-Hant', 'zh-Hans']) {
        await page.evaluate(locale => VideoTagger.core.i18n.setLocale(locale), locale);
        const row = page.locator('#tag-list-body tr').first();
        assert.equal(await row.locator('.bench-remarks').textContent(), remarks);
        const bounds = await row.evaluate(tr => {
          const languages = tr.querySelector('.bench-languages');
          const text = document.createRange();
          text.selectNodeContents(languages);
          return {
            display: getComputedStyle(tr).display, languageLines: text.getClientRects().length,
            overflow: document.documentElement.scrollWidth > innerWidth
          };
        });
        assert.equal(bounds.display, width === 1280 ? 'table-row' : 'grid');
        assert.equal(bounds.overflow, false);
        assert.equal(bounds.languageLines, 1, [width, mode, locale, 'language names should fit'].join(' '));
      }
      if (mode === 'focus') {
        await page.locator('#review-close').click();
        assert.ok(await page.locator('#workspace-review').isHidden());
        assert.ok(await page.locator('#review-toggle').evaluate(el => el === document.activeElement));
        const player = await page.locator('#video-player').boundingBox();
        assert.ok(player.y >= 0 && player.y < 200, 'closing review returns to the player');
        assert.equal(await video.evaluate(el => el.currentTime), 1.75);
      }
    }
  }
}

async function checkHostedProvider(page, url) {
  await page.addInitScript(() => {
    window.YT = { Player: class {
      constructor(mount, {events, videoId}) {
        this.videoId = videoId;
        this.frame = document.createElement('iframe');
        mount.replaceWith(this.frame);
        setTimeout(() => events.onReady({target:this}), 0);
      }
      destroy() { this.frame.remove(); }
      getVideoUrl() { return 'https://www.youtube.com/watch?v=' + this.videoId; }
      getDuration() { return 30; }
      getCurrentTime() { return 0; }
      getPlayerState() { return 2; }
      getVolume() { return 100; }
      setPlaybackRate() {}
    } };
  });
  await page.goto(url);
  await page.locator('#youtube-url').fill('https://www.youtube.com/watch?v=M7lc1UVf-VE');
  await page.locator('#load-youtube-btn').click();
  await page.locator('body.youtube-mode #youtube-container iframe').waitFor();
  assert.ok(await page.locator('#audio-mode-toggle').isHidden());
  assert.equal(await page.locator('#bench-mode').textContent(), 'YouTube video');
  assert.equal(await page.locator('#youtube-container').evaluate(el => getComputedStyle(el).pointerEvents), 'auto');
  assert.equal(await page.locator('#youtube-container').evaluate(el => getComputedStyle(el).opacity), '1');
  assert.equal(await page.locator('#play-pause-btn').getAttribute('aria-label'), 'Play');
  await page.setViewportSize({width: 440, height: 700});
  const provider = page.locator('#youtube-container iframe');
  await provider.evaluate(el => { window.originalProvider = el; });
  await page.locator('#vid-input').fill('PROVIDER');
  await page.locator('#start-tag-btn').click();
  for (const mode of ['workbench','focus']) {
    await page.evaluate(mode => { VideoTagger.core.setLayout(mode); scrollTo(0,0); }, mode);
    const box = await provider.boundingBox();
    assert.ok(box.height >= 200 && box.width >= 200 && box.y >= 0 && box.y + box.height <= 700);
    assert.ok(await provider.evaluate(el => el === window.originalProvider));
  }
  console.log('Hosted YouTube adapter remains in picture mode');
}

(async () => {
  for (const staged of [false, true]) await withWorkbench(staged, check);
  await withWorkbench(false, checkHostedProvider);
})().catch(error => { console.error(error); process.exitCode = 1; });
