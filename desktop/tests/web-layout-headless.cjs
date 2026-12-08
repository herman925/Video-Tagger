// Pass a generated video fixture, e.g. a five-second VP8 color card.
// --live-youtube also exercises the official iframe in a separate private context.
const assert = require('node:assert/strict');
const { withWorkbench } = require('./private-workbench.cjs');

async function checkProvider(page, width, height) {
  const iframe = page.locator('#youtube-container iframe');
  const playback = await page.evaluate(() => window.ytPlayer.getCurrentTime());
  for (const layout of ['focus', 'workbench']) {
    await page.evaluate(view => {
      VideoTagger.core.setLayout(view);
      window.scrollTo({top: 0, behavior: 'instant'});
    }, layout);
    assert.ok(await iframe.evaluate(el => el === window.originalProvider), 'provider stays mounted across resizes and view switches');
    assert.ok(await page.evaluate(t => window.ytPlayer.getCurrentTime() >= t, playback), 'playing provider keeps its position');
    const review = await page.locator('#workspace-review').boundingBox();
    const workspace = await page.locator('#player-panel').boundingBox();
    assert.ok(review && review.y >= workspace.y + workspace.height - 1 && Math.abs(review.width - workspace.width) < 1,
      'open Review stays below the full workspace while the provider plays');
    const stage = await page.locator('#video-player').boundingBox();
    const frame = await iframe.boundingBox();
    const label = `${layout} ${width}×${height}`;
    assert.ok(['x', 'y', 'width', 'height'].every(key => Math.abs(frame[key] - stage[key]) <= 1),
      `${label}: provider ${JSON.stringify(frame)} must fill stage ${JSON.stringify(stage)}`);
    assert.ok(frame.width >= 200 && frame.height >= 200 && frame.x >= 0 && frame.y >= 0 &&
      frame.x + frame.width <= width && frame.y + frame.height <= height, label + ' complete provider viewport');
    assert.ok(await iframe.evaluate(el => {
      const r = el.getBoundingClientRect();
      return [r.left + 2, r.right - 2, r.left + r.width / 2].every(x =>
        [r.top + 2, r.bottom - 2].every(y => document.elementFromPoint(x, y) === el));
    }), label + ' provider edges receive pointer input');
    const play = await page.locator('#play-pause-btn').boundingBox();
    assert.ok(play && play.y >= frame.y + frame.height - 1, label + ' separate app transport');
    if (width === 440) {
      for (const selector of ['#start-tag-btn', '#end-tag-btn', '#tag-remarks-input', '#add-interval-btn', '#cancel-interval-btn']) {
        const box = await page.locator(selector).boundingBox();
        assert.ok(box && box.y >= 0 && box.y + box.height <= height, label + ' ' + selector);
      }
    }

    // Sample a row from the composited page, including anything painted over the iframe.
    const strip = await page.screenshot({clip: {
      x: Math.ceil(frame.x), y: Math.round(frame.y + frame.height * 0.35),
      width: Math.floor(frame.width) - 1, height: 1,
    }});
    const bands = await page.evaluate(async png => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + png;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 80;
      canvas.height = 1;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0, 80, 1);
      const pixels = ctx.getImageData(0, 0, 80, 1).data;
      const colors = [];
      for (let i = 0; i < pixels.length; i += 4) {
        const [r, g, b] = pixels.subarray(i, i + 3);
        const threshold = Math.max(60, Math.max(r, g, b) * 0.65);
        const color = (r > threshold ? 'R' : '') + (g > threshold ? 'G' : '') + (b > threshold ? 'B' : '');
        if (colors.at(-1) !== color) colors.push(color);
      }
      return colors.join(' ');
    }, strip.toString('base64'));
    assert.match(bands, /\bRG\b.*\bGB\b.*\bG\b.*\bRB\b.*\bR\b.*\bB\b/, label + ' visible color bars: ' + bands);
    console.log(label, 'provider', frame.width, '×', frame.height, 'at', frame.x, frame.y, 'pixels', bands);
  }
}

async function checkLayout(page, picture, width, height) {
  await page.setViewportSize({width, height});
  await page.evaluate(() => window.scrollTo(0, 0));
  const box = selector => page.locator(selector).boundingBox();
  const frame = await box(picture);
  const controls = await Promise.all(['#start-tag-btn', '#end-tag-btn', '#tag-remarks-input'].map(box));
  const stage = await box('#video-player');
  const review = await box('#bench-review-title');
  const timeline = await box('#timeline');
  const bottom = r => r.y + r.height;
  assert.ok(review.y >= Math.max(bottom(timeline), ...controls.map(bottom)), 'tag review follows the active workspace');
  assert.ok(frame.width > 0 && frame.y >= 0 && bottom(frame) <= height, 'complete picture visible');
  assert.ok(frame.y >= stage.y - 1 && bottom(frame) <= bottom(stage) + 1, 'picture fits its unclipped playback area');
  assert.ok(controls.every(r => r.y >= 0 && bottom(r) <= height), 'both marks and remarks visible');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits horizontally');
  console.log(width, height, picture, 'frame', frame.y, bottom(frame), 'remark bottom', bottom(controls[2]));
}

async function exercise(page, url, live) {
  if (live) {
    const hosts = ['youtube.com', 'youtube-nocookie.com', 'ytimg.com', 'googlevideo.com', 'ggpht.com', 'gstatic.com'];
    await page.route('**/*', route => {
      const {protocol, hostname} = new URL(route.request().url());
      if (protocol === 'https:' && hosts.some(h => hostname === h || hostname.endsWith('.' + h))) return route.continue();
      return route.fallback();
    });
  }
  await page.goto(url);
  if (live) {
    await page.locator('#youtube-url').fill('https://www.youtube.com/watch?v=UyxMMAlB-e0');
    await page.locator('#load-youtube-btn').click();
    const iframe = page.locator('#youtube-container iframe');
    await iframe.contentFrame().getByRole('button', {name: /^play(?: video)?(?: \(k\))?$/i}).first().click();
    await iframe.evaluate(el => { window.originalProvider = el; });
    assert.match(await iframe.getAttribute('src'), /^https:\/\/www\.youtube(?:-nocookie)?\.com\/embed\/UyxMMAlB-e0\b/);
    await page.waitForFunction(() => window.ytPlayer?.getCurrentTime() > 0);
    await page.evaluate(() => window.ytPlayer.seekTo(25, true)); // The opening frames are black.
    await page.waitForFunction(() => window.ytPlayer.getCurrentTime() > 25.5);
    await page.locator('#play-pause-btn').click();
    await page.waitForFunction(() => window.ytPlayer.getPlayerState() === 2);
  } else {
    await page.locator('#local-video-input').setInputFiles(process.argv[2]);
    await page.waitForFunction(() => document.querySelector('video').videoWidth > 0);
  }
  if (live) assert.ok(await page.locator('#audio-mode-toggle').isHidden());
  else await page.locator('#audio-mode-toggle').click();
  const picture = live ? '#youtube-container iframe' : '#video';
  assert.equal(await page.locator('#bench-mode').textContent(), live ? 'YouTube video' : 'Video mode');
  await page.locator('#vid-input').fill('LAYOUT-FIXTURE');
  for (const [w,h] of [[1280,900], [760,880], [440,700], [370,460]]) {
    await checkLayout(page, picture, w, h);
    await page.locator('#tag-remarks-input').fill('Layout note');
    await page.locator('#start-tag-btn').click();
    const now = () => page.evaluate(() => window.ytPlayer?.getCurrentTime() ?? document.querySelector('video').currentTime);
    const start = await now();
    await page.locator('#play-pause-btn').click();
    await page.waitForFunction(t => (window.ytPlayer?.getCurrentTime() ?? document.querySelector('video').currentTime) > t + 0.6, start);
    if (live) {
      await page.evaluate(() => VideoTagger.core.setReview('list'));
      await checkProvider(page, w, h);
    }
    await page.locator('#play-pause-btn').click();
    await page.locator('#end-tag-btn').click();
    assert.equal(await page.evaluate(() => window.scrollY), 0, 'capture kept the picture in view');
    assert.equal(await page.locator('#tag-list-body tr').count(), 0);
    const add = page.getByRole('button', { name: 'Add Interval', exact: true });
    await add.scrollIntoViewIfNeeded();
    await add.click();
    const edit = page.getByRole('button', {name: 'Edit remarks for interval 1: Layout note'});
    await edit.click();
    await page.locator('#remarks-modal-text').fill('Updated note');
    await page.locator('#remarks-save-btn').click();
    const updated = page.getByRole('button', {name: 'Edit remarks for interval 1: Updated note'});
    assert.ok(await updated.evaluate(el => el === document.activeElement));
    await page.getByRole('button', {name: /^Seek to start of interval 1:/}).click();
    await page.waitForFunction(t => Math.abs((window.ytPlayer?.getCurrentTime() ?? document.querySelector('video').currentTime) - t) < 0.3, start);
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', {name: 'Delete interval 1'}).click();
  }
}

(async () => {
  await withWorkbench(false, (page, url) => exercise(page, url, false));
  if (process.argv.includes('--live-youtube')) {
    await withWorkbench(false, (page, url) => exercise(page, url, true));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
