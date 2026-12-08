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
  const browse = page.getByRole('button', {name: /^Browse tags/});
  await browse.press('Enter');
  const picker = page.getByRole('dialog', {name: 'Browse tags'});
  for (const name of ['OEP', 'CCE']) await picker.getByRole('button', {name, exact: true}).press('Space');
  await picker.getByRole('button', {name: 'Done'}).press('Enter');
  assert.ok(await browse.evaluate(el => el === document.activeElement));
  const search = page.getByRole('searchbox', {name: 'Find or create a tag'});
  await search.fill('共同閱讀');
  for (const key of ['ArrowDown', 'Escape']) await search.dispatchEvent('keydown', {key, isComposing: true});
  assert.ok(await search.evaluate(el => el === document.activeElement));
  assert.equal(await search.inputValue(), '共同閱讀');
  await search.press('ArrowDown');
  assert.ok(await page.getByRole('button', {name: 'Create “共同閱讀”'}).evaluate(el => el === document.activeElement));
  await page.keyboard.press('Enter');
  const selection = 'OEP, CCE, 共同閱讀';
  assert.equal(await page.locator('#draft-selected-tags').textContent(), selection);
  await page.locator('#end-tag-btn').click();
  for (const width of [1280, 440]) {
    await page.setViewportSize({width, height: width === 440 ? 700 : 1024});
    for (const mode of ['workbench', 'focus']) {
      await page.evaluate(mode => { VideoTagger.core.setLayout(mode); scrollTo(0, 0); }, mode);
      await checkDraftActions(page, width);
      const bounds = await page.evaluate(() => {
        const rect = id => document.getElementById(id).getBoundingClientRect().toJSON();
        return {
          player: rect('video-player'), editor: rect('tag-remarks-input'),
          controls: ['open-add-tag-modal-btn', 'tag-remarks-input', 'start-tag-btn', 'end-tag-btn', 'add-interval-btn']
            .map(rect).concat(document.querySelector('.session-language-pill').getBoundingClientRect().toJSON()),
          overflow: document.documentElement.scrollWidth > innerWidth,
          same: window.originalMedia === document.querySelector('video'),
          draft: document.getElementById('tag-remarks-input').value
        };
      });
      assert.ok(bounds.same && bounds.draft === remarks);
      assert.equal(bounds.overflow, false);
      if (width === 440) assert.ok(bounds.controls.every(r => r.height >= 24 && r.y >= 0 && r.bottom <= 700), JSON.stringify(bounds));
      if (width === 1280) {
        if (mode === 'workbench') assert.ok(bounds.editor.x >= bounds.player.right);
        else assert.ok(bounds.editor.y >= bounds.player.bottom && bounds.player.width > 900);
      }
    }
  }
  await page.evaluate(() => VideoTagger.core.i18n.setLocale('zh-Hant'));
  assert.equal(await page.getByRole('button', {name: '收合草稿'}).count(), 1);
  assert.equal(await page.locator('#draft-selected-tags').textContent(), selection);
  await page.evaluate(() => VideoTagger.core.i18n.setLocale('en'));
  const review = page.locator('.bench-review');
  assert.ok(await review.isHidden(), 'Focus review starts closed');
  await page.locator('#review-toggle').click();
  await page.getByRole('tab', {name: 'Tag list'}).focus();
  await page.keyboard.press('ArrowRight');
  assert.ok(await page.getByRole('tabpanel', {name: 'Tag summary'}).isVisible());
  await page.keyboard.press('Escape');
  assert.ok(await review.isHidden());
  assert.ok(await page.locator('#review-toggle').evaluate(node => node === document.activeElement));
  await page.locator('#add-interval-btn').click();
  assert.deepEqual(await page.evaluate(() => _timelineTags[0].label), ['OEP', 'CCE', '共同閱讀']);
  await page.evaluate(() => VideoTagger.core.setReview('list'));
  await page.getByRole('button', {name: /Edit languages for interval 1/}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', {name: 'Mandarin'}).click();
  await dialog.getByRole('button', {name: 'Save Changes'}).click();
  assert.deepEqual(await page.evaluate(() => _timelineTags[0].languages), ['Cantonese','Mandarin']);
  assert.ok(await page.getByRole('button', {name: /Edit languages for interval 1/}).evaluate(el => el === document.activeElement));
  await checkPopulatedReview(page, remarks);
  console.log('Desktop and compact layout, draft, review, and language editing passed');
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
        assert.equal(bounds.display, width === 1280 && mode === 'workbench' ? 'table-row' : 'grid');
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
