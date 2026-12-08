// Run after desktop staging. Uses synthetic media and the private asset allowlist.
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { openMenu, openSourcePicker, withWorkbench } = require('./private-workbench.cjs');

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
  async function exportBytes(id) {
    await openMenu(page, 'file');
    const downloading = page.waitForEvent('download');
    await byId(id).click();
    return readFile(await (await downloading).path());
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
    const chooser = await openSourcePicker(page, 'session');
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
  const input = picker.getByRole('searchbox');
  for (const name of ['9999', 'VID', '雙;項']) {
    await input.fill(name);
    assert.equal(await button(picker, 'Create “' + name + '”').count(), 0);
    assert.match(await byId('add-initial-tags-list').textContent(), /reserved|CSV/);
  }
  await input.fill('開場');
  for (const key of ['Enter', 'Escape']) await input.dispatchEvent('keydown', { key, isComposing: true });
  assert.ok(await picker.isVisible());
  assert.equal(await button(picker, '開場').count(), 0);
  await input.press('Enter');
  await button(picker, '開場').waitFor();
  assert.equal(await button(picker, '開場').getAttribute('aria-pressed'), 'true');
  assert.equal(await byId('open-add-tag-modal-btn').textContent(), 'Browse tags (1 selected)');
  await confirmChoices.click();
  assert.ok(await draftCancel.isEnabled(), 'A label-only draft can be canceled');
  await draftCancel.click();
  assert.equal(await byId('open-add-tag-modal-btn').textContent(), 'Browse tags');
  await byId('open-add-tag-modal-btn').click();
  await button(picker, '開場').click();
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
  const longLabel = 'Historic-' + 'x'.repeat(112); // A valid 0.1.5 label of 121 characters.
  const legacy = [['a2', '轉場', 'A10', '轉場', longLabel], '開場;安靜', ['A2', 'oep', 'OEP']];
  const expected = ['安靜', '開場', '轉場', 'A2', 'A10', 'OEP'];
  const relevant = new Set([...expected, 'a2', 'oep', '續編']);
  await byId('open-add-tag-modal-btn').click();
  await input.fill('另一錄影');
  await input.press('Enter');
  await button(picker, '另一錄影').waitFor();
  await confirmChoices.click();
  for (const [i, labels] of [legacy, [...legacy].reverse()].entries()) {
    const imported = { ...session, vid: 'IMPORTED-' + i,
      tags: labels.map((label, index) => ({ ...session.tags[0], start: index, end: index + 0.25, label })) };
    await load(imported);
    assert.equal(await byId('open-add-tag-modal-btn').textContent(), 'Browse tags');
    await byId('open-add-tag-modal-btn').click();
    await picker.waitFor({ state: 'visible' });
    assert.deepEqual((await options(picker).allTextContents()).filter(label => relevant.has(label)), expected);
    assert.equal(await button(picker, '另一錄影').count(), 1, 'Reusable labels survive session changes');
    await input.fill('Historic-');
    assert.ok(await button(picker, longLabel).isVisible(), 'Existing long labels are searchable');
    await button(picker, longLabel).click();
    assert.equal(await button(picker, longLabel).getAttribute('aria-pressed'), 'true');
    await button(picker, longLabel).click();
    await confirmChoices.click();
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
  const beforeLibraryEdits = await save();
  const previousCsv = !staged && await exportBytes('export-btn');
  const previousExcel = !staged && await exportBytes('export-xlsx-btn');
  await byId('open-add-tag-modal-btn').click();
  await input.fill('Historic-');
  const promoteLong = button(picker, 'Save “' + longLabel + '” to library');
  await promoteLong.click();
  await promoteLong.waitFor({state:'detached'});
  await input.fill('轉場');
  const promote = button(picker, 'Save “轉場” to library');
  await promote.click();
  await promote.waitFor({state:'detached'});
  const manage = byId('manage-tags-modal');
  await button(picker, 'Manage tags').click();
  assert.equal(await manage.getByText('A10', {exact:true}).count(), 0, 'Loading JSON does not populate the library');
  await button(manage, 'More actions for 轉場').click();
  await button(manage, 'Rename').click();
  await manage.getByRole('textbox').fill('Renamed transition');
  await button(manage, 'Save').click();
  await button(manage, 'More actions for Renamed transition').click();
  await button(manage, 'Archive').click();
  await manage.getByText('Renamed transition', {exact:true}).waitFor({state:'detached'});
  await button(manage, 'Done').click();
  assert.ok(await button(picker,'轉場').isVisible(), 'Historical labels still appear in this session');
  await confirmChoices.click();
  assert.deepEqual(await save(), beforeLibraryEdits, 'Library edits preserve the exact JSON session');
  if (!staged) {
    assert.deepEqual(await exportBytes('export-btn'), previousCsv);
    assert.deepEqual(await exportBytes('export-xlsx-btn'), previousExcel);
  }
  await load({...session, vid:'NEXT', tags:[]});
  await byId('open-add-tag-modal-btn').click();
  assert.ok(await button(picker, longLabel).isVisible(), 'Explicitly promoted historical label survives a new session');
  assert.equal(await button(picker, 'A10').count(), 0);
  assert.equal(await button(picker, '轉場').count(), 0);
  assert.equal(await button(picker, 'Renamed transition').count(), 0);
  console.log((staged ? 'Staged Windows UI (simulated save)' : 'Web download') + ': Chinese round trip, synthetic IME keys, draft badge, stable imported labels and legacy storage passed');
}

(async () => {
  for (const staged of [false, true]) await withWorkbench(staged, (page, url) => checkTags(page, url, staged));
})().catch(error => { console.error(error); process.exitCode = 1; });
