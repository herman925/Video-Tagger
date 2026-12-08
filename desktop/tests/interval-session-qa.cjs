const assert = require('node:assert/strict');

async function checkIntervalSession(page, desktop) {
  const control = id => page.locator('#' + id);
  const rows = page.locator('#tag-list-body tr');
  const before = await rows.allInnerTexts();
  const cancel = control('cancel-interval-btn');
  const start = control('start-tag-btn');
  const end = control('end-tag-btn');
  const add = control('add-interval-btn');
  const remarks = control('tag-remarks-input');
  const unloadWarns = () => page.evaluate(() =>
    !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));

  // Stub the OS file picker and destination only. All workbench actions are real.
  await page.evaluate(() => {
    window.showSaveFilePicker = async () => ({
      name: 'Fixture session.json',
      createWritable: async () => ({
        write: async text => { window.savedJson = text; },
        close: async () => {
          if (window.deferSave) await new Promise(resolve => { window.finishSave = resolve; });
        },
      }),
    });
  });

  await start.click();
  await end.click();
  await cancel.press('Enter');
  assert.deepEqual(await rows.allInnerTexts(), before);
  assert.equal(await control('vid-input').inputValue(), 'MODE-QA');
  assert.ok(await unloadWarns(), 'Cancel keeps unsaved committed intervals dirty');

  await page.evaluate(() => { window.deferSave = true; });
  await control('save-btn').click();
  await page.waitForFunction(() => typeof window.finishSave === 'function');
  await start.click();
  await remarks.fill('Draft only');
  await end.click();
  await page.evaluate(() => { window.deferSave = false; window.finishSave(); });
  await page.waitForFunction(() => !document.getElementById('save-btn').disabled);
  assert.match(await control('session-save-status').innerText(), /Fixture session\.json.*draft/i);
  const saved = JSON.parse(await page.evaluate(() => window.savedJson));
  assert.equal(saved.vid, 'MODE-QA');
  assert.deepEqual(saved.tags.map(({start, end, remarks}) => [start, end, remarks]), [
    [0.125, 0.25, ''], [0.375, 0.75, 'Reviewed after marking'],
  ]);

  const dialogEvent = page.waitForEvent('dialog');
  await page.evaluate(() => { setTimeout(() => location.reload(), 0); });
  const dialog = await dialogEvent;
  const type = dialog.type();
  await dialog.dismiss();
  assert.equal(type, 'beforeunload');
  assert.ok(await add.isEnabled());

  if (!await control('export-btn').isVisible()) await control('menu-file').click();
  let csv;
  if (desktop) {
    await control('export-btn').click();
    csv = await page.evaluate(() => window.savedCsv);
  } else {
    const downloading = page.waitForEvent('download');
    await control('export-btn').click();
    const download = await downloading;
    const stream = await download.createReadStream();
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    csv = Buffer.concat(chunks).toString('utf8');
  }
  assert.equal(csv.trimEnd().split('\n').length, 3);
  assert.match(csv, /Reviewed after marking/);
  assert.doesNotMatch(csv, /Draft only/);

  await cancel.click();
  assert.deepEqual(await rows.allInnerTexts(), before);
  assert.equal(await unloadWarns(), false, 'Cancel after a confirmed save leaves a clean session');

  const tagsButton = control('open-add-tag-modal-btn');
  const picker = control('add-tag-modal');
  const preset = picker.getByRole('button', { name: 'Fixture tag', exact: true });
  await tagsButton.click();
  await preset.waitFor();
  assert.equal(await unloadWarns(), false, 'Opening the picker leaves a saved session clean');
  await preset.click();
  assert.ok(await unloadWarns(), 'A selected preset warns before Mark Start or Done');
  await preset.click();
  assert.equal(await unloadWarns(), false, 'Reversing a selection leaves the session clean');
  await picker.getByLabel('Custom tag').fill('Draft custom label');
  await picker.getByRole('button', { name: 'Add and select' }).click();
  const custom = picker.getByRole('button', { name: 'Draft custom label', exact: true });
  assert.equal(await custom.getAttribute('aria-pressed'), 'true');
  assert.ok(await unloadWarns(), 'A selected custom label warns before Mark Start or Done');
  await picker.getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.equal(await unloadWarns(), false, 'Cancel drops unconfirmed picker changes');
  await tagsButton.click();
  await preset.waitFor();
  assert.equal(await custom.count(), 0);
  assert.equal(await unloadWarns(), false, 'Reopening a canceled picker leaves the session clean');
  await preset.click();
  await picker.getByRole('button', { name: 'Done', exact: true }).click();
  assert.ok(await unloadWarns(), 'Confirmed labels are part of the draft');
  await tagsButton.click();
  await preset.click();
  assert.ok(await unloadWarns(), 'Cancel could still restore a deselected draft label');
  await picker.getByRole('button', { name: 'Done', exact: true }).click();
  assert.equal(await unloadWarns(), false, 'Confirming the deselection clears the label-only draft');

  await start.click();
  await end.click();
  const chooseSession = async () => {
    const choosing = page.waitForEvent('filechooser');
    await page.evaluate(() => VideoTagger.core.openSource('session'));
    return choosing;
  };
  const load = async data => {
    const choosing = await chooseSession();
    await choosing.setFiles({
      name:'fixture.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(data)),
    });
  };
  await (await chooseSession()).setFiles([]);
  assert.ok(await add.isEnabled());
  for (const invalid of [{tags:[], vid:42}, {tags:[42], vid:'BAD'}]) {
    await load(invalid);
    await control('source-match').filter({hasText:/failed/i}).waitFor();
    await control('cancel-source').click();
  }
  assert.deepEqual(await rows.allInnerTexts(), before);
  assert.ok(await add.isEnabled(), 'A failed replacement preserves the draft');
  await control('save-btn').click();
  assert.deepEqual(JSON.parse(await page.evaluate(() => window.savedJson)), saved);
  page.once('dialog', dialog => dialog.accept());
  await load(saved);
  await control('session-save-status').filter({hasText:/session loaded/i}).waitFor();
  assert.deepEqual(await rows.allInnerTexts(), before);
  assert.ok(await start.isEnabled());
  assert.ok(await add.isDisabled());
  assert.ok(await cancel.isDisabled());
  assert.equal(await unloadWarns(), false);
  await remarks.fill('Details before marking');
  assert.ok(await unloadWarns(), 'Unmarked details also belong to the draft');
  await cancel.click();
  assert.equal(await unloadWarns(), false);

  await remarks.fill('Keep this draft');
  await page.evaluate(() => VideoTagger.core.openSource('youtube'));
  await control('local-video-input').setInputFiles({
    name:'invalid.webm', mimeType:'video/webm', buffer:Buffer.from('Invalid fixture'),
  });
  await control('local-media-error').filter({hasText:/could not be opened/i}).waitFor();
  await control('cancel-source').click();
  assert.equal(await unloadWarns(), true);
  assert.deepEqual(await rows.allInnerTexts(), before);
  assert.equal(await remarks.inputValue(), 'Keep this draft');
}
module.exports = { checkIntervalSession };
