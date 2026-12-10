// Compare actual web downloads with the exact text sent to staged Windows IPC.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { withWorkbench, openMenu, openSourcePicker } = require('./private-workbench.cjs');

const bom = Buffer.from([0xef, 0xbb, 0xbf]);
async function run(staged, scored) {
  return withWorkbench(staged, async (page, url) => {
    await page.addInitScript(staged => {
      if (!staged) return;
      window.__TAURI__ = { core: { invoke: async (command, payload) => {
        if (command === 'csv_folder') return 'fixture';
        if (command !== 'export_csv') throw Error(command);
        window.csv = payload.text;
        return 'fixture/Unicode.csv';
      } } };
    }, staged);
    await page.goto(url);
    const media = 'local-mode.webm';
    await page.locator('#local-video-input').setInputFiles(path.join(__dirname, 'fixtures', media));
    await page.waitForFunction(() => document.querySelector('video').duration > 0);
    const chooser = await openSourcePicker(page, 'session');
    const fixture = { videoSource:media, vid:'Unicode', tags:[{
      start:0.125, end:1.25, label:['課堂觀察', '课堂观察'], remarks:'師生對話 / 师生对话',
      ...(scored ? { scores:{ '課堂觀察':0.25, '课堂观察':0 } } : {}),
    }] };
    await chooser.setFiles({ name:'unicode.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(fixture)) });
    await page.locator('#session-save-status').filter({ hasText:/^Session loaded!$/ }).waitFor();
    await openMenu(page, 'file');
    const pending = staged ? null : page.waitForEvent('download');
    await page.locator('#export-btn').click();
    if (staged) await page.waitForFunction(() => typeof window.csv === 'string');
    const bytes = staged ? Buffer.from(await page.evaluate(() => window.csv), 'utf8') : await fs.readFile(await (await pending).path());
    assert.deepEqual(bytes.subarray(0, 3), bom);
    assert.equal(bytes.indexOf(bom, 3), -1);
    const [header, data] = new TextDecoder('utf-8', { fatal:true }).decode(bytes.subarray(3)).split('\n');
    const columns = header.split(',');
    const fields = data.split(',');
    assert.equal(fields.at(-1), '"師生對話 / 师生对话"');
    for (const [label, score] of [['課堂觀察', '0.25'], ['课堂观察', '0']]) {
      const index = columns.indexOf(label);
      assert.ok(index >= 0);
      assert.equal(fields[index], '1');
      if (scored) {
        assert.equal(columns[index + 1], label + ' (score)');
        assert.equal(fields[index + 1], score);
      } else assert.ok(!columns.includes(label + ' (score)'));
    }
    return bytes;
  });
}

(async () => {
  for (const scored of [false, true]) {
    const web = await run(false, scored), windows = await run(true, scored);
    assert.ok(Buffer.isBuffer(web) && Buffer.isBuffer(windows));
    assert.deepEqual(web, windows);
    console.log(`PASS ${scored ? 'scored' : 'unscored'} Chinese CSV, single UTF-8 BOM and web/staged Windows IPC byte parity`);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
