// Run after desktop/stage.mjs with an existing headless Playwright install.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { withWorkbench, openMenu, openSourcePicker } = require('./private-workbench.cjs');

const editions = [
  ['class-2008-k3', 'Original CLASS K–3', 'CLASS 2008 K–3', 'Teacher Sensitivity'],
  ['class-2e-prek3', 'CLASS 2nd Edition Pre-K–3rd', 'CLASS 2nd Edition Pre-K–3rd', 'Educator Sensitivity'],
];
const source = 'local-mode.webm';
const fixture = { videoSource: source, vid: 'Combined QA', tags: [] };

async function checkExports(page, csv, xlsx, zero, fractional, blank) {
  const [header, first, second] = csv.toString('utf8').replace(/^﻿/, '').trimEnd().split('\n').map(row => row.split(','));
  const expected = [[zero, '0', '0'], [fractional, '0.75', '0.25'], [blank, '', '']];
  for (const [label, firstScore, secondScore] of expected) {
    const column = header.indexOf(label);
    assert.ok(column >= 0, label);
    assert.equal(first[column], '1');
    assert.equal(second[column], label === zero ? '0' : '1');
    if (label === blank) assert.ok(!header.includes(`${label} (score)`));
    else {
      assert.equal(header[column + 1], `${label} (score)`);
      assert.equal(first[column + 1], firstScore);
      assert.equal(second[column + 1], label === zero ? '' : secondScore);
    }
  }
  // Read the worksheet from the uncompressed ZIP, then inspect its typed XML cells.
  let sheet;
  for (let offset = 0; xlsx.readUInt32LE(offset) === 0x04034b50;) {
    assert.equal(xlsx.readUInt16LE(offset + 8), 0);
    const size = xlsx.readUInt32LE(offset + 18);
    const nameLength = xlsx.readUInt16LE(offset + 26);
    const start = offset + 30 + nameLength + xlsx.readUInt16LE(offset + 28);
    if (xlsx.toString('utf8', offset + 30, offset + 30 + nameLength) === 'xl/worksheets/sheet1.xml') {
      sheet = xlsx.toString('utf8', start, start + size);
      break;
    }
    offset = start + size;
  }
  assert.ok(sheet);
  const rows = await page.evaluate(sheet => {
    const xml = new DOMParser().parseFromString(sheet, 'application/xml');
    return Array.from(xml.querySelectorAll('row'), row => Array.from(row.children, cell =>
      cell.getAttribute('t') === 'n' ? Number(cell.textContent) : cell.textContent));
  }, sheet);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], header);
  for (const [label, firstScore, secondScore] of expected) {
    const column = header.indexOf(label);
    assert.equal(rows[1][column], 1);
    assert.equal(rows[2][column], label === zero ? 0 : 1);
    if (label !== blank) {
      assert.equal(rows[1][column + 1], Number(firstScore));
      assert.equal(rows[2][column + 1], label === zero ? '' : Number(secondScore));
    }
  }
}

async function exercise(page, url, staged, [packId, packName, prefix, sensitivity]) {
  await page.addInitScript(staged => {
    window.libraryWrites = [];
    const transaction = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (stores, mode, ...args) {
      if (this.name === 'video-tagger-library' && mode === 'readwrite') window.libraryWrites.push(mode);
      return transaction.call(this, stores, mode, ...args);
    };
    window.captured = {};
    if (staged) window.__TAURI__ = { core: { invoke: async (command, payload) => {
      if (command === 'csv_folder') return 'fixture';
      if (command === 'export_csv') window.captured.csv = payload.text;
      else if (command === 'export_xlsx') window.captured.xlsx = Array.from(payload.subarray(payload.indexOf(0) + 1));
      else if (command === 'save_session_json') window.captured.json = payload.text;
      else throw Error(`Unexpected native command: ${command}`);
      return 'fixture/qa';
    } } };
    else window.showSaveFilePicker = undefined;
  }, staged);
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const id = name => page.locator('#' + name);
  const button = (root, name) => root.getByRole('button', { name, exact: true });
  const picker = id('add-tag-modal'), manage = id('manage-tags-modal'), draft = id('draft-fields');
  const score = label => draft.getByRole('textbox', { name: `Score for ${label}`, exact: true });
  const browse = () => id('open-add-tag-modal-btn').click();
  const openManager = () => button(picker, 'Manage tags').click();
  const library = () => page.evaluate(() => VideoTagger.tagging.library.transaction());
  const writes = () => page.evaluate(() => window.libraryWrites.length);
  const row = label => manage.locator('#library-list > li').filter({ has:page.getByText(label, { exact:true }) });
  const status = message => manage.getByRole('status').filter({ hasText: message }).waitFor();
  async function openMedia() {
    await id('local-video-input').setInputFiles(path.join(__dirname, 'fixtures', source));
    await page.waitForFunction(() => document.querySelector('video').duration > 0);
  }
  async function load(buffer, { confirmReplacement = false } = {}) {
    const chooser = await openSourcePicker(page, 'session');
    const pending = confirmReplacement ? page.waitForEvent('dialog').then(async dialog => {
      const prompt = dialog.message();
      await dialog.accept();
      assert.match(prompt, /^Replace this session and discard unsaved changes/);
    }) : Promise.resolve();
    await Promise.all([pending, chooser.setFiles({ name:'combined.json', mimeType:'application/json', buffer })]);
    await id('session-save-status').filter({ hasText:/^Session loaded!$/ }).waitFor();
  }
  async function output(element, kind) {
    if (kind !== 'json') await openMenu(page, 'file');
    if (staged) {
      await page.evaluate(kind => { delete window.captured[kind]; }, kind);
      await id(element).click();
      await page.waitForFunction(kind => window.captured[kind], kind);
      return Buffer.from(await page.evaluate(kind => window.captured[kind], kind));
    }
    const pending = page.waitForEvent('download');
    await id(element).click();
    return fs.readFile(await (await pending).path());
  }
  async function choose(...labels) {
    await browse();
    for (const label of labels) await button(picker, label).click();
    await button(picker, 'Done').click();
  }
  async function mark(start, end) {
    for (const [time, name] of [[start,'start'], [end,'end']]) {
      await id('video').evaluate((el, time) => { el.currentTime = time; }, time);
      await page.waitForFunction(time => {
        const el = document.querySelector('video');
        return !el.seeking && Math.abs(el.currentTime - time) < 0.01;
      }, time);
      await id(name + '-tag-btn').click();
    }
  }
  async function upload(label) {
    await button(manage, 'More').click();
    const pending = page.waitForEvent('filechooser');
    await button(manage, 'Import tag pack').click();
    await (await pending).setFiles({ name:'explicit.json', mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify({ version:1, tags:[label] })) });
    await status('Tag pack imported.');
  }
  async function openStarters() {
    await button(manage, 'More').click();
    await button(manage, 'Load starter tags').click();
  }

  await page.goto(url);
  await openMedia();
  await load(Buffer.from(JSON.stringify(fixture)));
  await id('tag-remarks-input').fill('Keep this draft');
  await browse();
  await button(picker, 'Load starter tags').click();
  assert.deepEqual(await library(), { tags:[], archived:[], packs:[] });
  await button(manage, 'Start blank').click();
  await picker.waitFor();
  assert.equal(await writes(), 0, 'Start blank must not write to the library');
  assert.deepEqual(await library(), { tags:[], archived:[], packs:[] });
  assert.equal(await id('tag-remarks-input').inputValue(), 'Keep this draft');
  await button(picker, 'Load starter tags').click();
  assert.match(await id('library-class-note').textContent(), /draft Traditional Chinese translations/);
  await button(manage, packName).click();
  await status('Starter tags loaded.');
  const loaded = await library();
  assert.equal(loaded.tags.length, 10);
  assert.deepEqual(loaded.packs, [packId]);
  assert.ok(loaded.tags.every(label => label.startsWith(`${prefix} 譯名草稿：`)));
  const zero = loaded.tags.find(label => label.endsWith(sensitivity));
  const fractional = loaded.tags.find(label => label.endsWith('Positive Climate'));
  const blank = loaded.tags.find(label => label.endsWith('Negative Climate'));
  assert.ok(zero && fractional && blank);
  await button(manage, 'Done').click();
  await button(picker, 'Done').click();
  assert.equal(await id('tag-remarks-input').inputValue(), 'Keep this draft');
  await id('score-scale').locator('summary').click();
  for (const [name, value] of [['Minimum','0'], ['Maximum','2'], ['Increment','0.25']]) await draft.getByLabel(name).fill(value);
  await button(draft, 'Apply scale').click();
  await id('score-scale').locator('summary').click();

  await choose(zero, fractional, blank);
  await score(zero).fill('0');
  await score(fractional).fill('0.75');
  assert.equal(await score(blank).inputValue(), '');
  await mark(0.2, 0.4);
  await id('add-interval-btn').click();
  await choose(fractional, blank);
  await score(fractional).fill('0.25');
  await mark(0.5, 0.7);
  await id('add-interval-btn').click();
  const saved = await output('save-btn', 'json');
  const data = JSON.parse(saved);
  assert.deepEqual(data.scoreScale, { min:0, max:2, step:0.25 });
  assert.deepEqual(data.tags.map(tag => new Set(tag.label)), [new Set([zero, fractional, blank]), new Set([fractional, blank])]);
  assert.deepEqual(data.tags.map(tag => tag.scores), [{ [zero]:0, [fractional]:0.75 }, { [fractional]:0.25 }]);
  // Browser downloads are not confirmed writes; replacing the dirty session asks first.
  await load(saved, { confirmReplacement: !staged });
  assert.deepEqual(JSON.parse(await output('save-btn', 'json')), data);
  const csv = await output('export-btn', 'csv'), xlsx = await output('export-xlsx-btn', 'xlsx');
  await checkExports(page, csv, xlsx, zero, fractional, blank);

  await choose(zero, blank);
  await score(zero).fill('1.25');
  await browse();
  await openManager();
  await button(row(zero), `More actions for ${zero}`).click();
  await button(row(zero), 'Remove from library').click();
  const confirmation = id('library-removal');
  assert.ok((await confirmation.getByRole('heading').textContent()).includes(zero));
  await button(confirmation, 'Remove permanently').click();
  await row(zero).waitFor({ state:'detached' });
  const removed = { ...loaded, tags:loaded.tags.filter(label => label !== zero) };
  assert.deepEqual(await library(), removed);
  await openStarters();
  assert.ok(await button(manage, packName).isDisabled());
  assert.ok(await button(manage, 'Start blank').isHidden());
  assert.deepEqual(await library(), removed);
  await button(manage, 'Done').click();
  await button(picker, 'Done').click();
  assert.equal(await score(zero).inputValue(), '1.25');
  assert.equal(await score(blank).inputValue(), '');
  assert.deepEqual(new Set((await id('draft-selected-tags').textContent()).split(', ')), new Set([zero, blank]));
  assert.deepEqual(JSON.parse(await output('save-btn', 'json')), data);
  assert.deepEqual(await output('export-btn', 'csv'), csv);
  assert.deepEqual(await output('export-xlsx-btn', 'xlsx'), xlsx);

  await page.reload();
  await openMedia();
  await load(saved);
  await browse();
  await openManager();
  await openStarters();
  assert.ok(await button(manage, packName).isDisabled());
  assert.deepEqual(await library(), removed);
  // Returning the same label requires an explicit user import, rather than a starter reload.
  await button(manage, 'Done').click();
  await openManager();
  await upload(zero);
  assert.deepEqual(await library(), { ...removed, tags:[...removed.tags, zero] });
  await button(manage, 'Done').click();
  await button(picker, 'Done').click();
  assert.deepEqual(JSON.parse(await output('save-btn', 'json')), data);
  assert.deepEqual(errors, []);
}

(async () => {
  for (const staged of [false, true]) for (const edition of editions) {
    await withWorkbench(staged, (page, url) => exercise(page, url, staged, edition));
    console.log(`PASS combined feedback workflow (${staged ? 'staged Windows with simulated IPC' : 'web'}, ${edition[1]}).`);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
