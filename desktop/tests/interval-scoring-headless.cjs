// Run with the existing Playwright cache; all media, routing and writes are private.
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { withWorkbench, openMenu, openSourcePicker } = require('./private-workbench.cjs');

async function exercise(page, url, staged) {
  await page.addInitScript(staged => {
    window.capture = {};
    if (staged) window.__TAURI__ = { core: { invoke: async (command, payload) => {
      if (command === 'csv_folder') return 'fixture';
      if (command === 'export_csv') { window.capture.csv = payload.text; return 'fixture/score.csv'; }
      if (command === 'export_xlsx') {
        window.capture.xlsx = new TextDecoder().decode(payload.subarray(payload.indexOf(0) + 1));
        return 'fixture/score.xlsx';
      }
      if (command === 'save_session_json') {
        window.capture.json = payload.text;
        return 'fixture/session.json';
      }
      throw new Error(`Unexpected native command: ${command}`);
    } } };
    else window.showSaveFilePicker = async () => ({ name: 'session.json', async createWritable() {
      return { async write(text) { window.capture.json = text; }, async close() {} };
    } });
  }, staged);
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const id = name => page.locator('#' + name);
  const button = (at, name) => at.getByRole('button', { name, exact: true });
  const score = (at, name) => at.getByRole('textbox', { name: 'Score for ' + name, exact: true });
  const draft = id('draft-fields');
  const edit = id('tag-label-modal');
  const draftPicker = id('add-tag-modal');
  const select = async label => {
    const inline = button(id('draft-tag-options'), label);
    if (await inline.count()) await inline.click();
    else {
      await id('open-add-tag-modal-btn').click();
      const search = draftPicker.getByRole('searchbox');
      await search.fill(label);
      await search.press('Enter');
      await button(draftPicker, label).waitFor();
      await id('add-tag-modal-save-btn').click();
    }
    await score(draft, label).waitFor();
  };
  const scale = async (min, max, increment) => {
    if (!await draft.getByLabel('Minimum').isVisible()) await draft.locator('summary').click();
    await draft.getByLabel('Minimum').fill(min);
    await draft.getByLabel('Maximum').fill(max);
    await draft.getByLabel('Increment').fill(increment);
    await button(draft, 'Apply scale').click();
  };
  const save = async () => {
    await page.evaluate(() => { window.capture.json = null; });
    await id('save-btn').click();
    await id('session-save-status').filter({ hasText: /^Saved session:/ }).waitFor();
    return page.evaluate(() => JSON.parse(window.capture.json));
  };
  const load = async file => {
    const chooser = await openSourcePicker(page, 'session');
    await chooser.setFiles({ name: 'scoring.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
    await id('session-save-status').filter({ hasText: /^Session loaded!$/ }).waitFor();
  };
  const mark = async (start, end) => {
    for (const [time, which] of [[start, 'start'], [end, 'end']]) {
      await id('video').evaluate((video, t) => { video.currentTime = t; }, time);
      await page.waitForFunction(t => {
        const video = document.querySelector('video');
        return !video.seeking && Math.abs(video.currentTime - t) < 0.01;
      }, time);
      await id(which + '-tag-btn').click();
    }
  };
  const editRow = index => page.getByRole('button', { name: new RegExp(`^Edit tags for interval ${index}:`) }).click();
  async function download(menuId, kind) {
    await openMenu(page, 'file');
    if (staged) {
      await page.evaluate(kind => { delete window.capture[kind]; }, kind);
      await id(menuId).click();
      await page.waitForFunction(kind => window.capture[kind], kind);
      return page.evaluate(kind => window.capture[kind], kind);
    }
    const item = page.waitForEvent('download');
    await id(menuId).click();
    return readFile(await (await item).path(), 'utf8');
  }
  const dirty = () => id('session-state').textContent();
  await page.goto(url);
  await id('local-video-input').setInputFiles(path.join(__dirname, 'fixtures/local-mode.webm'));
  await page.locator('body.local-media-active').waitFor();
  const legacy = { videoSource: 'local-mode.webm', vid: 'QA', tags: [] };
  await load(legacy);
  await draft.locator('summary').click();
  assert.deepEqual(await Promise.all(['Minimum', 'Maximum', 'Increment'].map(label => draft.getByLabel(label).inputValue())), ['1', '7', '1']);
  await scale('0', '1', '0');
  assert.match(await id('score-scale-status').textContent(), /positive/i);
  assert.equal(await dirty(), 'Saved');
  await scale('0', '1', '0.1');
  assert.equal(await dirty(), 'Unsaved changes');
  await draft.locator('summary').click();
  assert.deepEqual((await save()).scoreScale, { min: 0, max: 1, step: 0.1 });

  await select('Focus');
  await score(draft, 'Focus').fill('0');
  assert.equal(await dirty(), 'Saved · Interval draft');
  await id('open-add-tag-modal-btn').click();
  await button(draftPicker, 'Focus').click();
  await id('add-tag-modal-save-btn').click();
  assert.equal(await score(draft, 'Focus').count(), 0);
  await select('Focus');
  assert.equal(await score(draft, 'Focus').inputValue(), '0');
  await id('cancel-interval-btn').click();
  assert.equal(await dirty(), 'Saved');
  await select('Focus');
  assert.equal(await score(draft, 'Focus').inputValue(), '');
  await score(draft, 'Focus').press('0');
  await score(draft, 'Focus').press('Tab');
  assert.equal(await score(draft, 'Focus').inputValue(), '0');
  await select('Other');
  await score(draft, 'Focus').fill('0');
  await score(draft, 'Other').fill('0.25');
  await mark(0.1, 0.4);
  await id('add-interval-btn').click();
  assert.equal(await score(draft, 'Other').getAttribute('aria-invalid'), 'true');
  assert.equal(await id('tag-list-body').locator('tr').count(), 0);
  await score(draft, 'Other').fill('0.3');
  await id('add-interval-btn').click();
  await select('Focus');
  await score(draft, 'Focus').fill('0.5');
  await mark(0.5, 0.8);
  await id('add-interval-btn').click();
  const scored = await save();
  assert.deepEqual(scored.tags.map(row => row.scores), [{ Focus: 0, Other: 0.3 }, { Focus: 0.5 }]);

  await scale('1', '7', '1');
  await draft.locator('summary').click();
  const historical = await save();
  assert.deepEqual(historical.tags, scored.tags);
  assert.match(await id('tag-list-body').locator('tr').first().textContent(), /Focus.*0.*Other.*0\.3/);
  await editRow(1);
  assert.equal(await score(edit, 'Focus').inputValue(), '0');
  await button(edit, 'Focus').click();
  await button(edit, 'Focus').click();
  assert.equal(await score(edit, 'Focus').inputValue(), '0');
  await score(edit, 'Focus').fill('2');
  await button(edit, 'Cancel').click();
  assert.equal(await dirty(), 'Saved');
  await editRow(1);
  assert.equal(await score(edit, 'Focus').inputValue(), '0');
  await score(edit, 'Focus').fill('2');
  await button(edit, 'Save Changes').click();
  assert.equal(await dirty(), 'Unsaved changes');
  const changed = await save();
  assert.deepEqual(changed.tags.map(row => row.scores), [{ Focus: 2, Other: 0.3 }, { Focus: 0.5 }]);
  await editRow(1);
  await button(edit, 'Other').click();
  await button(edit, 'Save Changes').click();
  assert.deepEqual((await save()).tags[0].scores, { Focus: 2 });
  await load(changed);
  assert.deepEqual(await save(), changed);

  const csv = await download('export-btn', 'csv');
  assert.match(csv, /Focus,Focus \(score\),Other,Other \(score\),Remarks\n/);
  assert.match(csv, /,0,0,0,1,2,1,0\.3,"9999"\n/);
  assert.match(csv, /,0,0,0,1,0\.5,0,,"9999"\n/);
  const xlsx = await download('export-xlsx-btn', 'xlsx');
  assert.match(xlsx, /<c r="K2" t="n"><v>2<\/v><\/c>/);
  assert.match(xlsx, /<c r="M2" t="n"><v>0.3<\/v><\/c>/);
  assert.doesNotMatch(xlsx, /<c r="M3" t="n">/);
  assert.equal(await dirty(), 'Saved');
  await load(scored);
  assert.match(await download('export-btn', 'csv'), /,0,0,0,1,0,1,0\.3,"9999"\n/);
  assert.match(await download('export-xlsx-btn', 'xlsx'), /<c r="K2" t="n"><v>0<\/v><\/c>/);

  await load(legacy);
  await draft.locator('summary').click();
  assert.equal(await draft.getByLabel('Minimum').inputValue(), '1');
  assert.deepEqual(await save(), legacy);
  assert.deepEqual(errors, []);
}

(async () => {
  for (const staged of process.argv.includes('--staged') ? [false, true] : [false]) {
    await withWorkbench(staged, (page, url) => exercise(page, url, staged));
    console.log(`Interval scoring passed (${staged ? 'staged Windows' : 'web'}).`);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
