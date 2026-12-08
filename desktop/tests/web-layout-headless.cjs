// Pass a generated video fixture, e.g. a five-second VP8 color card.
// --live-youtube also exercises the official iframe in a separate private context.
const assert = require('node:assert/strict');
const { withWorkbench } = require('./private-workbench.cjs');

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
    await page.locator('#youtube-url').fill('https://www.youtube.com/watch?v=M7lc1UVf-VE');
    await page.locator('#load-youtube-btn').click();
    await page.waitForFunction(() => window.ytPlayer?.getDuration?.() > 0);
  } else {
    await page.locator('#local-video-input').setInputFiles(process.argv[2]);
    await page.waitForFunction(() => document.querySelector('video').videoWidth > 0);
  }
  if (live) assert.ok(await page.locator('#audio-mode-toggle').isHidden());
  else await page.locator('#audio-mode-toggle').click();
  const picture = live ? '#youtube-container iframe' : '#video';
  assert.equal(await page.locator('#bench-mode').textContent(), live ? 'YouTube video' : 'Video mode');
  await page.locator('#vid-input').fill('LAYOUT-FIXTURE');
  for (const [w,h] of [[1240,880], [760,880], [440,700], [370,460]]) {
    await checkLayout(page, picture, w, h);
    await page.locator('#tag-remarks-input').fill('Layout note');
    await page.locator('#start-tag-btn').click();
    const now = () => page.evaluate(() => window.ytPlayer?.getCurrentTime() ?? document.querySelector('video').currentTime);
    const start = await now();
    await page.locator('#play-pause-btn').click();
    await page.waitForFunction(t => (window.ytPlayer?.getCurrentTime() ?? document.querySelector('video').currentTime) > t + 0.6, start);
    await page.locator('#play-pause-btn').click();
    await page.locator('#end-tag-btn').click();
    assert.equal(await page.evaluate(() => window.scrollY), 0, 'capture kept the picture in view');
    assert.equal(await page.locator('#tag-list-body tr').count(), 0);
    await page.getByRole('button', { name: 'Add Interval', exact: true }).click();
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
