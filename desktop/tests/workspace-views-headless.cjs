const assert = require('node:assert/strict');
const path = require('node:path');
const { withWorkbench } = require('./private-workbench.cjs');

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
  await page.locator('#tag-remarks-input').fill('觀察');
  await page.getByRole('button', {name: 'Cantonese', exact: true}).click();
  await page.getByRole('searchbox', {name: 'Find or create a tag'}).fill('共同閱讀');
  await page.getByRole('button', {name: 'Create “共同閱讀”'}).click();
  assert.equal(await page.locator('#draft-selected-tags').textContent(), '共同閱讀');
  await page.locator('#end-tag-btn').click();
  for (const width of [1280, 440]) {
    await page.setViewportSize({width, height: width === 440 ? 700 : 1024});
    for (const mode of ['workbench', 'focus']) {
      await page.evaluate(mode => { VideoTagger.core.setLayout(mode); scrollTo(0, 0); }, mode);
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
      assert.ok(bounds.same && bounds.draft === '觀察');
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
  assert.equal(await page.locator('#draft-selected-tags').textContent(), '共同閱讀');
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
  await page.evaluate(() => VideoTagger.core.setReview('list'));
  await page.getByRole('button', {name: /Edit languages for interval 1/}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', {name: 'Mandarin'}).click();
  await dialog.getByRole('button', {name: 'Save Changes'}).click();
  assert.deepEqual(await page.evaluate(() => _timelineTags[0].languages), ['Cantonese','Mandarin']);
  assert.ok(await page.getByRole('button', {name: /Edit languages for interval 1/}).evaluate(el => el === document.activeElement));
  console.log('Desktop and compact layout, draft, review, and language editing passed');
}

async function checkHostedProvider(page, url) {
  await page.addInitScript(() => {
    window.YT = { Player: class {
      constructor(id, {events}) {
        const frame = document.createElement('iframe');
        document.getElementById(id).replaceWith(frame);
        setTimeout(() => events.onReady({target:this}), 0);
      }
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
  await page.waitForSelector('#youtube-container iframe');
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
