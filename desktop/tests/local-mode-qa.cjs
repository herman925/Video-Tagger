const assert = require('node:assert/strict');
const { loadLegacyTags } = require('./private-workbench.cjs');
const path = require('node:path');

async function switchLocalMode(page, expected) {
  const dialogs = [];
  const onDialog = async dialog => {
    dialogs.push(dialog.type());
    await dialog.dismiss();
  };
  page.on('dialog', onDialog);
  let result;
  try {
    result = await page.locator('#audio-mode-toggle').evaluate(button => {
      const video = document.getElementById('video');
      const snapshot = () => ({
        src: video.currentSrc,
        time: video.currentTime,
        paused: video.paused,
        seeking: video.seeking,
      });
      const before = snapshot();
      button.click();
      return { before, after: snapshot(), sameVideo: video === document.getElementById('video') };
    });
  } finally {
    page.off('dialog', onDialog);
  }
  assert.deepEqual(dialogs, [], `Switching to ${expected} must not open a dialog`);
  const nextMode = expected === 'video' ? 'audio' : 'video';
  assert.ok(await page.getByRole('button', { name: `Switch to ${nextMode} mode`, exact: true }).isVisible());
  assert.equal(await page.locator('#video').evaluate(v => v.checkVisibility({ opacityProperty: true, visibilityProperty: true })), expected === 'video');
  assert.ok(result.sameVideo);
  assert.match(result.before.src, /^blob:/);
  assert.deepEqual(result.after, result.before, 'The same source must keep its exact time and playback state during the switch');
}

async function checkLocalModes(page, fixture = path.join(__dirname, 'fixtures/local-mode.webm'), chooser) {
  const click = id => page.locator(`#${id}`).click();
  const video = page.locator('#video');
  const seek = async time => {
    await video.evaluate((v, time) => { v.currentTime = time; }, time);
    await page.waitForFunction(time => {
      const v = document.getElementById('video');
      return !v.seeking && v.currentTime === time;
    }, time);
  };
  if (chooser) await chooser.setFiles(fixture);
  else await page.locator('#local-video-input').setInputFiles(fixture);
  await page.getByRole('button', { name: 'Switch to video mode', exact: true }).waitFor();
  await page.waitForFunction(() => document.querySelector('video').readyState >= 2);
  assert.ok(!await video.isVisible());
  const duration = await video.evaluate(v => v.duration);
  assert.ok(await video.evaluate(v => v.videoWidth > 0), 'Use a decodable video fixture');
  assert.ok(duration >= 1, 'Use a fixture at least one second long');

  await loadLegacyTags(page);
  await page.locator('#vid-input').fill('MODE-QA');
  await seek(0.125);
  await click('start-tag-btn');
  await seek(0.25);
  await click('end-tag-btn');
  const rows = page.locator('#tag-list-body tr');
  assert.equal(await rows.count(), 0);
  await click('add-interval-btn');
  assert.equal(await rows.count(), 1);
  const committed = await rows.first().innerText();

  await click('open-add-tag-modal-btn');
  await page.locator('#add-tag-modal [data-tag-value="OEP"]').click();
  await click('add-tag-modal-save-btn');
  await page.locator('.session-language-pill[data-lang="Mandarin"]').click();
  await page.locator('#tag-remarks-input').fill('Pending mode-switch note');
  await seek(0.375);
  await click('start-tag-btn');
  assert.equal(await page.locator('#bench-mark-status').getAttribute('data-pending'), '');
  assert.equal(await page.locator('#timeline-start-dot').count(), 1);
  assert.ok(await video.evaluate(v => v.paused));
  await switchLocalMode(page, 'video');
  await switchLocalMode(page, 'audio');

  await seek(0.5);
  await click('play-pause-btn');
  await page.waitForFunction(() => { const v = document.getElementById('video'); return !v.paused && v.currentTime > 0.5; });
  await switchLocalMode(page, 'video');
  await switchLocalMode(page, 'audio');
  const resumedAt = await video.evaluate(v => v.currentTime);
  await page.waitForFunction(t => document.getElementById('video').currentTime > t, resumedAt);
  await click('play-pause-btn');
  assert.ok(await video.evaluate(v => v.paused));

  assert.equal(await rows.count(), 1);
  assert.equal(await rows.first().innerText(), committed);
  assert.equal(await page.locator('#vid-input').inputValue(), 'MODE-QA');
  assert.equal(await page.locator('#timeline-start-dot').count(), 1);
  assert.ok(await page.locator('#end-tag-btn').isEnabled());
  await seek(0.25);
  await click('end-tag-btn');
  assert.match(await page.locator('#bench-mark-status').innerText(), /end cannot be before start/i);
  assert.ok(await page.locator('#add-interval-btn').isDisabled());
  assert.ok(await page.locator('#end-tag-btn').isEnabled());
  assert.equal(await rows.first().innerText(), committed);
  await seek(0.75);
  await click('end-tag-btn');
  assert.equal(await rows.count(), 1);
  await page.locator('#tag-remarks-input').fill('Reviewed after marking');
  await seek(0.25);
  await click('open-add-tag-modal-btn');
  await page.locator('#add-tag-modal [data-tag-value="CCE"]').click();
  await click('add-tag-modal-save-btn');
  await page.locator('#add-interval-btn').dblclick();
  assert.equal(await rows.count(), 2);
  assert.equal(await rows.first().innerText(), committed);
  const second = rows.nth(1);
  const times = second.getByRole('button', { name: /^Seek to / });
  assert.equal(await times.nth(0).getAttribute('aria-label'), 'Seek to start of interval 2: 00:00:00.375');
  assert.equal(await times.nth(1).getAttribute('aria-label'), 'Seek to end of interval 2: 00:00:00.750');
  assert.ok(await second.getByText('OEP, CCE', { exact: true }).isVisible());
  assert.ok(await second.getByText('Mandarin', { exact: true }).isVisible());
  assert.ok(await second.getByText('Reviewed after marking', { exact: true }).isVisible());
}

module.exports = { checkLocalModes, switchLocalMode };
