// Checks actual browser downloads on the private, allowlisted web fixture.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { withWorkbench, openMenu } = require('./private-workbench.cjs');

const fixture = {
  videoSource: '課堂.webm', vid: '00123',
  tags: [
    { start: 5.125, end: 6.1, label: '9999', languages: [], remarks: '' },
    { start: 0.125, end: 1.25, label: ['共同閱讀'], languages: ['Cantonese', 'Mandarin'], remarks: '=觀察 "開始"' },
  ],
};

withWorkbench(false, async (page, webUrl) => {
  // Exercise the supported browser-download fallback without opening an OS dialog.
  await page.addInitScript(() => { window.showSaveFilePicker = undefined; });
  await page.goto(webUrl);
  await page.locator('#local-video-input').setInputFiles({
    name: fixture.videoSource, mimeType: 'video/webm',
    buffer: await fs.readFile(path.join(__dirname, 'fixtures/local-mode.webm')),
  });
  await page.locator('body.local-media-active').waitFor();

  async function load(buffer) {
    await openMenu(page, 'file');
    const chooser = page.waitForEvent('filechooser');
    await page.locator('#menu-open-session').click();
    await (await chooser).setFiles({ name: 'session.json', mimeType: 'application/json', buffer });
    await page.locator('#session-save-status').filter({ hasText: /^Session loaded!$/ }).waitFor();
  }
  async function download(id, extension) {
    if (id !== '#save-btn') await openMenu(page, 'file');
    const pending = page.waitForEvent('download');
    await page.locator(id).click();
    const item = await pending;
    assert.match(item.suggestedFilename(), new RegExp('^\\d{8}_00123\\.' + extension + '$'));
    return fs.readFile(await item.path());
  }
  await load(Buffer.from(JSON.stringify(fixture)));
  const saved = await download('#save-btn', 'json');
  const { videoSource, vid, tags } = JSON.parse(saved);
  assert.deepEqual({ videoSource, vid, tags }, fixture);
  await load(saved);
  assert.deepEqual(await download('#save-btn', 'json'), saved);
  const sessionStatus = await page.locator('#session-save-status').innerText();
  const workbook = await download('#export-xlsx-btn', 'xlsx');
  assert.match(await page.locator('#csv-status').innerText(), /Download requested:.*\.xlsx/);
  const csv = await download('#export-btn', 'csv');
  assert.match(await page.locator('#csv-status').innerText(), /Download requested:.*\.csv/);
  assert.equal(await page.locator('#session-save-status').innerText(), sessionStatus);
  assert.deepEqual(csv, Buffer.from([
    '\uFEFFVideo Source,VID,Start (s),End (s),Start (HH:MM:SS.mmm),End (HH:MM:SS.mmm),Cantonese,English,Mandarin,共同閱讀,Remarks',
    '"課堂.webm","00123",0.125,1.250,00:00:00.125,00:00:01.250,1,0,1,1,"[text] =觀察 ""開始"""',
    '"課堂.webm","00123",5.125,6.100,00:00:05.125,00:00:06.099,0,0,0,0,"9999"',
    '',
  ].join('\n')));
  await fs.writeFile(process.argv[2], workbook, { flag: 'wx' });
  console.log('Downloaded XLSX, matched release CSV bytes, and reopened and re-saved byte-identical JSON.');
}).catch(error => { console.error(error); process.exitCode = 1; });
