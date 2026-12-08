// Run after desktop staging. Uses synthetic media and the private asset allowlist.
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { withWorkbench } = require('./private-workbench.cjs');

async function checkTags(page, url, staged) {
  await page.addInitScript(staged => {
    // Exercise the web download and capture the bytes sent to the Windows save bridge.
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined });
    if (staged) window.__TAURI__ = { core: { invoke: async (command, payload) => {
      if (command === 'csv_folder') return 'fixture';
      if (command === 'save_session_json') {
        window.fixtureSavedJson = payload.text;
        return 'fixture/session.json';
      }
      throw new Error('Unexpected native command: ' + command);
    } } };
  }, staged);
  const byId = id => page.locator('#' + id);
  const confirmChoices = byId('add-tag-modal-save-btn');
  const draftCancel = byId('cancel-interval-btn');
  const picker = byId('add-tag-modal');
  const editPicker = byId('tag-label-modal');
  const options = modal => modal.locator('button[aria-pressed]');
  const button = (modal, name) => modal.getByRole('button', { name, exact: true });
  const add = async (modal, label) => {
    await modal.getByLabel('Custom tag').fill(label);
    await button(modal, 'Add and select').click();
  };
  async function openMedia() {
    await byId('local-video-input').setInputFiles(path.join(__dirname, 'fixtures/local-mode.webm'));
    await page.waitForFunction(() => document.querySelector('video').duration > 0);
  }
  async function mark(start, end) {
    for (const [time, id] of [[start, 'start-tag-btn'], [end, 'end-tag-btn']]) {
      await byId('video').evaluate((video, t) => { video.currentTime = t; }, time);
      await page.waitForFunction(t => {
        const video = document.querySelector('video');
        return !video.seeking && Math.abs(video.currentTime - t) < 0.01;
      }, time);
      await byId(id).click();
    }
    await byId('add-interval-btn').click();
  }
  async function save() {
    if (staged) {
      await byId('save-btn').click();
      await page.getByText('Saved session: fixture/session.json', { exact: true }).waitFor();
      return page.evaluate(() => JSON.parse(window.fixtureSavedJson));
    }
    const [download] = await Promise.all([page.waitForEvent('download'), byId('save-btn').click()]);
    return JSON.parse(await readFile(await download.path(), 'utf8'));
  }
  async function checkSummary(expectedRows) {
    await byId('review-summary-tab').click();
    assert.ok(await byId('bench-summary').isVisible());
    assert.ok(await byId('review-list').isHidden());
    const actualRows = await byId('tag-summary-body').locator('tr').evaluateAll(rows =>
      rows.map(row => [...row.cells].map(cell => cell.textContent)));
    assert.deepEqual(actualRows, expectedRows);
    assert.equal(await byId('summary-empty').isVisible(), expectedRows.length === 0);
    await byId('bench-review-title').click();
    assert.ok(await byId('review-list').isVisible());
    assert.ok(await byId('bench-summary').isHidden());
  }
  async function load(session) {
    await byId('menu-file').click();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), byId('menu-open-session').click()]);
    const replace = dialog => dialog.type() === 'confirm' ? dialog.accept() : dialog.dismiss();
    page.on('dialog', replace);
    try {
      await chooser.setFiles({ name: 'fixture.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(session)) });
      await page.waitForFunction(vid => document.querySelector('#vid-input').value === vid, session.vid);
    } finally {
      page.off('dialog', replace);
    }
  }

  await page.goto(url);
  await openMedia();
  await byId('vid-input').fill('CUSTOM-QA');
  await byId('open-add-tag-modal-btn').click();
  assert.equal(await picker.getByLabel('Custom tag').count(), 1, 'Add Tags offers a custom name');
  for (const name of [' oep ', '9999', 'VID', '雙;項']) {
    await add(picker, name);
    assert.equal(await picker.getByLabel('Custom tag').getAttribute('aria-invalid'), 'true');
    assert.ok(await picker.getByRole('status').textContent());
  }
  await add(picker, '未存');
  assert.equal(await button(picker, '未存').getAttribute('aria-pressed'), 'true');
  assert.equal(await byId('open-add-tag-modal-btn').textContent(), '+ Add Tags', 'badge counts only confirmed choices');
  await button(picker, 'Cancel').click();
  await byId('open-add-tag-modal-btn').click();
  assert.equal(await button(picker, '未存').count(), 0);
  const input = picker.getByLabel('Custom tag');
  await input.fill('開場');
  for (const key of ['Enter', 'Escape']) await input.dispatchEvent('keydown', { key, isComposing: true });
  assert.ok(await picker.isVisible());
  assert.equal(await button(picker, '開場').count(), 0);
  await input.press('Enter');
  await confirmChoices.click();
  assert.equal(await byId('open-add-tag-modal-btn').textContent(), 'Edit Tags (1)');
  assert.ok(await draftCancel.isEnabled(), 'Done enables Cancel for a label-only draft');
  await draftCancel.click();
  assert.equal(await byId('open-add-tag-modal-btn').textContent(), '+ Add Tags');
  await byId('open-add-tag-modal-btn').click();
  assert.equal(await button(picker, '開場').count(), 0, 'cancelled label stays out of the catalog');
  await add(picker, '開場');
  await confirmChoices.click();
  await checkSummary([]);
  await mark(0.25, 0.5);
  await checkSummary([['開場', '1']]);
  const session = await save();
  assert.deepEqual(session.tags.map(tag => tag.label), [['開場']]);
  await page.reload();
  await openMedia();
  await load(session);
  await page.getByRole('button', { name: 'Edit tags for interval 1: 開場' }).click();
  assert.equal(await button(editPicker, '開場').getAttribute('aria-pressed'), 'true');
  await add(editPicker, '續編');
  await button(editPicker, 'Cancel').click();
  await page.getByRole('button', { name: 'Edit tags for interval 1: 開場' }).click();
  assert.equal(await button(editPicker, '續編').count(), 0);
  await add(editPicker, '續編');
  await byId('tag-label-save-btn').click();
  assert.deepEqual((await save()).tags[0].label, ['開場', '續編']);

  // Import the same labels in two orders. Picker order and the spelling of a
  // suggested label must be predictable, while saved labels retain exact bytes.
  const legacy = [['a2', '轉場', 'A10', '轉場'], '開場;安靜', ['A2', 'oep', 'OEP']];
  const expected = ['安靜', '開場', '轉場', 'A2', 'A10', 'OEP'];
  const relevant = new Set([...expected, 'a2', 'oep', '另一錄影', '續編']);
  await byId('open-add-tag-modal-btn').click();
  await add(picker, '另一錄影');
  await confirmChoices.click();
  for (const [i, labels] of [legacy, [...legacy].reverse()].entries()) {
    const imported = { ...session, vid: 'IMPORTED-' + i,
      tags: labels.map((label, index) => ({ ...session.tags[0], start: index, end: index + 0.25, label })) };
    await load(imported);
    assert.equal(await byId('open-add-tag-modal-btn').textContent(), '+ Add Tags');
    await byId('open-add-tag-modal-btn').click();
    await picker.waitFor({ state: 'visible' });
    assert.deepEqual((await options(picker).allTextContents()).filter(label => relevant.has(label)), expected);
    await button(picker, 'Cancel').click();
    for (let row = 1; row <= labels.length; ++row) {
      await page.getByRole('button', { name: new RegExp('^Edit tags for interval ' + row + ':') }).click();
      await byId('tag-label-save-btn').click();
    }
    assert.deepEqual((await save()).tags.map(tag => tag.label), labels);
  }
  await page.getByRole('button', { name: /^Edit tags for interval 2:/ }).click();
  await add(editPicker, '回顧');
  await byId('tag-label-save-btn').click();
  assert.equal((await save()).tags[1].label, '開場;安靜;回顧');
  console.log((staged ? 'Staged Windows UI (simulated save)' : 'Web download') + ': Chinese round trip, synthetic IME keys, draft badge, stable imported labels and legacy storage passed');
}

(async () => {
  for (const staged of [false, true]) await withWorkbench(staged, (page, url) => checkTags(page, url, staged));
})().catch(error => { console.error(error); process.exitCode = 1; });
