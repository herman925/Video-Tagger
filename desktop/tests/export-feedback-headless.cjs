const assert = require('node:assert/strict');
const path = require('node:path');
const { withWorkbench, openMenu } = require('./private-workbench.cjs');

async function openSession(page, origin) {
  await page.goto(origin);
  await page.locator('#local-video-input').setInputFiles(path.join(__dirname, 'fixtures/local-mode.webm'));
  await page.locator('body.local-media-active').waitFor();
  await page.locator('#vid-input').fill('QA');
  await page.locator('#tag-remarks-input').fill('Original remark');
  await page.locator('#start-tag-btn').click();
  await page.locator('#jump-time-input').fill('1');
  await page.locator('#jump-time-btn').click();
  await page.locator('#end-tag-btn').click();
  await page.locator('#add-interval-btn').click();
  await page.getByRole('button', { name: /Edit remarks for interval 1/ }).waitFor();
}

async function checkRemarks(page, origin) {
  await openSession(page, origin);
  const edit = page.getByRole('button', { name: /Edit remarks for interval 1/ });
  const dialog = page.getByRole('dialog', { name: 'Edit Remarks' });
  const field = dialog.getByRole('textbox');
  const draft = page.locator('#tag-remarks-input');
  await draft.fill('Separate draft');
  for (const [width, theme] of [[1240, 'light'], [370, 'light'], [370, 'dark']]) {
    await page.setViewportSize({ width, height: 700 });
    if (await page.locator('html').getAttribute('data-theme') !== theme) {
      await openMenu(page, 'view');
      await page.locator('#theme-toggle-header').click();
    }
    await edit.press('Enter');
    const padding = await field.evaluate(el => {
      const box = el.getBoundingClientRect();
      const panel = el.parentElement.getBoundingClientRect();
      const style = getComputedStyle(el);
      return { left: box.left - panel.left, right: panel.right - box.right,
        focused: document.activeElement === el,
        ring: style.outlineStyle === 'none' ? 0 : parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset) };
    });
    assert.ok(padding.focused && padding.ring >= 2 && Math.min(padding.left, padding.right) > padding.ring &&
      Math.abs(padding.left - padding.right) < 1, `${theme} ${width}px: ${JSON.stringify(padding)}`);
    await field.fill('Discarded edit');
    await field.press('Escape');
    assert.equal(await edit.innerText(), 'Original remark');
    assert.ok(await edit.evaluate(el => el === document.activeElement));
  }
  await edit.press('Enter');
  await field.fill('Saved remark');
  await dialog.getByRole('button', { name: 'Save' }).click();
  assert.equal(await edit.innerText(), 'Saved remark');
  assert.equal(await draft.inputValue(), 'Separate draft');
}

async function checkSpreadsheet(page, origin) {
  const defaultFolder = 'C:/Fixture/default';
  const custom = `C:/Fixture/${'LongFolderName'.repeat(10)}/資料`;
  await page.addInitScript(defaultFolder => {
    let folder = defaultFolder;
    window.workbookWrites = [];
    window.__TAURI__ = { core: { invoke: async (command, args) => {
      if (command === 'csv_folder') return folder;
      if (command === 'reset_csv_folder') return folder = defaultFolder;
      if (command === 'choose_csv_folder') {
        if (!window.nextFolder) return null;
        folder = window.nextFolder;
        window.nextFolder = null;
        return folder;
      }
      if (command === 'export_csv' || command === 'export_xlsx') return new Promise((resolve, reject) => {
        const excel = command === 'export_xlsx';
        if (excel) window.workbookWrites.push({ folder, payload: Array.from(args) });
        const stem = excel ? new TextDecoder().decode(args.subarray(0, args.indexOf(0))) : args.stem;
        window.finishWrite = error => error ? reject(error) : resolve(`${folder}/${stem}.${excel ? 'xlsx' : 'csv'}`);
      });
      if (command === 'save_session_json') return 'C:/Fixture/session.json';
      throw Error(command);
    } } };
  }, defaultFolder);
  await checkRemarks(page, origin);
  await openMenu(page, 'file');
  const group = page.getByRole('group', { name: 'Spreadsheet export' });
  const status = group.getByRole('status');
  assert.equal(await group.count(), 1, 'spreadsheet controls and feedback form one group');
  assert.equal(await status.count(), 1);
  const choose = group.getByRole('button', { name: 'Choose folder' });
  const reset = group.getByRole('button', { name: 'Use default folder' });
  const folderText = folder => `Spreadsheet folder: ${folder}`;
  assert.equal(await status.innerText(), folderText(defaultFolder));
  assert.equal(await status.evaluate(el => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getClientRects().length;
  }), 1, 'short destination fits on one line');
  await choose.click(); // Canceled.
  assert.equal(await status.innerText(), folderText(defaultFolder));
  await page.evaluate(folder => { window.nextFolder = folder; }, custom);
  await choose.click();
  assert.equal(await status.innerText(), folderText(custom));
  async function checkWrap() {
    const bounds = await status.evaluate(el => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const rect = el.getBoundingClientRect();
      const buttons = [...el.closest('[role="group"]').querySelectorAll('button')];
      return { lines: range.getClientRects().length, below: buttons.every(button => {
        const box = button.getBoundingClientRect();
        return box.bottom <= rect.top && box.left >= 0 && box.right <= innerWidth;
      }), fits: el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth === innerWidth };
    });
    assert.ok(bounds.below && bounds.fits && bounds.lines > 1, JSON.stringify(bounds));
  }
  await checkWrap();
  await page.locator('[data-click-control="#save-btn"]').click();
  const jsonStatus = page.locator('#session-save-status');
  const savedJson = 'Saved committed intervals: C:/Fixture/session.json. The interval draft is not included.';
  await jsonStatus.filter({hasText:savedJson}).waitFor();
  assert.equal(await jsonStatus.innerText(), savedJson);
  await openMenu(page, 'file');
  assert.equal(await status.innerText(), folderText(custom));
  for (const [button, format, extension] of [
    ['Export CSV', 'CSV', 'csv'], ['Export Excel (.xlsx)', 'Excel workbook', 'xlsx'],
  ]) {
    const save = group.getByRole('button', { name: button, exact: true });
    assert.equal(await save.count(), 1, button);
    await save.click();
    assert.equal(await status.innerText(), `Saving ${format}…`);
    assert.equal(await group.getByRole('button', { disabled: true }).count(), 4);
    await page.evaluate(() => window.finishWrite());
    assert.ok((await status.innerText()).startsWith(`Saved ${format} to ${custom}/`));
    assert.ok((await status.innerText()).endsWith(`_QA.${extension}`));
    await checkWrap();
    await choose.click(); // Canceled after an export; restore the unchanged destination.
    assert.equal(await status.innerText(), folderText(custom));
    await save.click();
    await page.evaluate(() => window.finishWrite('Could not save to the selected folder.'));
    assert.equal(await status.innerText(), 'Could not save to the selected folder.');
  }
  assert.equal(await jsonStatus.innerText(), savedJson);

  const excel = group.getByRole('button', { name: 'Export Excel (.xlsx)', exact: true });
  const chooseAndRetry = group.getByRole('button', { name: 'Choose folder and retry', exact: true });
  const defaultAndRetry = group.getByRole('button', { name: 'Use default folder and retry', exact: true });
  const cancelRetry = group.getByRole('button', { name: 'Cancel retry', exact: true });
  const unavailable = 'spreadsheet_destination_unavailable';
  const writeCount = () => page.evaluate(() => window.workbookWrites.length);
  const retryStatus = 'Could not write the spreadsheet to the selected folder. Choose another folder or use the default to retry.';

  await excel.click();
  await page.evaluate(error => window.finishWrite(error), unavailable);
  assert.equal(await status.innerText(), retryStatus);
  const failedCount = await writeCount();
  await chooseAndRetry.click(); // Canceling the folder picker does not write a copy.
  assert.equal(await writeCount(), failedCount);
  assert.equal(await status.innerText(), retryStatus);
  await cancelRetry.click();
  assert.equal(await writeCount(), failedCount);
  assert.equal(await status.innerText(), folderText(custom));
  assert.equal(await choose.evaluate(el => document.activeElement === el), true);

  const recoveryFolder = 'C:/Fixture/Available';
  for (const [method, folder] of [[chooseAndRetry, recoveryFolder], [defaultAndRetry, defaultFolder]]) {
    await excel.click();
    await page.evaluate(error => window.finishWrite(error), unavailable);
    if (method === chooseAndRetry) await page.evaluate(folder => { window.nextFolder = folder; }, folder);
    await method.click();
    await page.waitForFunction(() => document.querySelector('#csv-status').textContent === 'Saving Excel workbook…');
    const [initial, retried] = await page.evaluate(() => window.workbookWrites.slice(-2));
    assert.equal(retried.folder, folder);
    assert.deepEqual(retried.payload, initial.payload);
    await page.evaluate(() => window.finishWrite());
    assert.ok((await status.innerText()).startsWith('Saved Excel workbook to ' + folder + '/'));
    assert.equal(await cancelRetry.count(), 0);
  }
  assert.equal(await jsonStatus.innerText(), savedJson);
  await reset.click();
  assert.equal(await status.innerText(), folderText(defaultFolder));
}

async function checkWeb(page, origin) {
  await checkRemarks(page, origin);
  await openMenu(page, 'file');
  const group = page.getByRole('group', { name: 'Spreadsheet export' });
  const status = group.getByRole('status');
  assert.equal(await status.innerText(), 'Your browser chooses the download location.');
  for (const button of ['Export CSV', 'Export Excel (.xlsx)']) {
    const save = group.getByRole('button', { name: button, exact: true });
    assert.equal(await save.count(), 1, button);
    const requested = page.waitForEvent('download');
    await save.click();
    const download = await requested;
    assert.equal(await download.failure(), null);
    assert.ok((await status.innerText()).includes(download.suggestedFilename()),
      'the status names the requested spreadsheet download');
  }
  await page.locator('#vid-input').fill('');
  await openMenu(page, 'file');
  await group.getByRole('button', { name: 'Export CSV' }).click();
  assert.equal(await status.innerText(), 'A Recording ID is required before exporting.');
}

(async () => {
  await withWorkbench(false, checkWeb);
  await withWorkbench(true, checkSpreadsheet);
  console.log('Remarks and spreadsheet feedback checks passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
