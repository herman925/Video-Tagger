import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { localizedContext, statusElement } from './localized-vm.mjs';

const root = new URL('../../', import.meta.url);
const spreadsheetUtils = readFileSync(new URL('js/core/utils.js', root), 'utf8');

test('desktop staging has only local resources and uses a Windows-only YouTube entry', () => {
  assert.ok(existsSync(new URL('desktop/stage.mjs', root)), 'desktop stager is not implemented');
  execFileSync(process.execPath, ['desktop/stage.mjs'], { cwd: root });
  const assets = new URL('desktop/generated/', root);
  const html = readFileSync(new URL('index.html', assets), 'utf8');
  assert.match(html, /id="desktop-youtube-form"/);
  assert.match(html, /id="export-xlsx-btn"/);
  assert.ok(existsSync(new URL("js/tagging/xlsx.js", assets)));
  assert.equal((html.match(/id="csv-status"/g) || []).length, 1);
  assert.doesNotMatch(html, /(?:src|href)=["']https?:/i);
  assert.doesNotMatch(html, /id="youtube-url"|id="load-youtube-btn"|youtubeController\.js/);
  assert.ok(!existsSync(new URL('hosted-player/player.js', assets)));
  assert.doesNotMatch(readFileSync(new URL('css/modern.css', assets), 'utf8'), /@import.*https?:/);
  assert.ok(existsSync(new URL('data/preset_tags.txt', assets)));
  assert.ok(!existsSync(new URL('test-player.html', assets)));
});

test('desktop CSV gets the exact UTF-8 bytes written by the web download', async () => {
  const webScript = readFileSync(new URL('js/tagging/export.js', root), 'utf8');
  const desktopScript = readFileSync(new URL('desktop/generated/js/tagging/export.js', root), 'utf8');
  const run = async (desktop) => {
    let bytes, invokeCount = 0, handler;
    const button = { addEventListener: (_, fn) => { handler = fn; }, removeEventListener() {} };
    const window = {
      _timelineTags: [
        { start: 5, end: 6.1, label: '9999' },
        { start: 1.234, end: 2, label: ['Zulu', 'Alpha'], languages: ['Mandarin'], remarks: '你好, "there"\nagain' },
      ],
      currentVID: ' UNIT ', currentVideoSource: 'fixture,試.mp4',
    };
    if (desktop) window.videoTaggerDesktop = { async exportCsv(stem, text) {
      assert.match(stem, /^\d{8}_UNIT$/);
      invokeCount++;
      bytes = Buffer.from(text);
    } };
    const document = { getElementById: id => id === 'export-btn' ? button : null, createElement: () => ({ click() {} }), body: { appendChild() {}, removeChild() {} } };
    const URL = { createObjectURL(blob) { bytes = blob.arrayBuffer().then(Buffer.from); return 'blob:mock'; }, revokeObjectURL() {} };
    const script = desktop ? desktopScript : webScript;
    const ctx = localizedContext({ window, document, URL, Blob, alert: assert.fail });
    vm.runInContext(spreadsheetUtils, ctx);
    vm.runInContext(`${script}\ninitExport();`, ctx);
    await handler();
    return { bytes: await bytes, invokeCount };
  };
  const web = await run(false);
  const native = await run(true);
  assert.equal(web.invokeCount, 0);
  assert.equal(native.invokeCount, 1, 'native writer was not selected');
  assert.deepEqual(native.bytes, web.bytes);
  // Pin the released bytes, including LF line endings and the legacy double escaping of remark quotes.
  assert.deepEqual(web.bytes, Buffer.from([
    '﻿Video Source,VID,Start (s),End (s),Start (HH:MM:SS.mmm),End (HH:MM:SS.mmm),Cantonese,English,Mandarin,Alpha,Zulu,Remarks',
    '"fixture,試.mp4","UNIT",1.234,2.000,00:00:01.234,00:00:02.000,0,0,1,1,1,"你好, """"there""""\nagain"',
    '"fixture,試.mp4","UNIT",5.000,6.100,00:00:05.000,00:00:06.099,0,0,0,0,0,"9999"',
    '',
  ].join('\n')));
});
test("Excel download is separate from CSV and preserves typed cells", async () => {
  const scriptRoot = new URL("js/tagging/", root);
  const buttons = new Map([["csv-status", statusElement()]]);
  let requested;
  let name;
  const document = {
    getElementById(id) {
      if (!buttons.has(id)) buttons.set(id, { addEventListener(_, handler) { this.click = handler; }, removeEventListener() {} });
      return buttons.get(id);
    },
    createElement: () => ({ click() { name = this.download; } }),
    body: { appendChild() {}, removeChild() {} },
  };
  const blobURL = { createObjectURL(blob) { requested = blob; return "blob:mock"; }, revokeObjectURL() {} };
  const window = {
    currentVID: " 00123 ", currentVideoSource: "=media & <錄影>.webm",
    _timelineTags: [
      { start: 3661.125, end: 3662.75, label: "9999" },
      { start: 0.125, end: 1.25, label: ["=中文,標籤", "Remarks"], languages: ["Cantonese", "Mandarin"], remarks: "=你好 & <世界> \"試\"\n_line_ _x0041_\rnext 🧪" },
    ],
  };
  const ctx = localizedContext({ window, document, URL: blobURL, Blob, TextEncoder, alert: assert.fail });
  vm.runInContext(spreadsheetUtils, ctx);
  for (const path of ["xlsx.js", "export.js"]) {
    const script = new URL(path, scriptRoot);
    if (existsSync(script)) vm.runInContext(readFileSync(script, "utf8"), ctx);
  }
  vm.runInContext("initExport();", ctx);
  const action = buttons.get("export-xlsx-btn");
  assert.equal(typeof action?.click, "function", "Excel must have its own action");
  await action.click();
  assert.match(name, /^\d{8}_00123\.xlsx$/);
  assert.equal(requested.type, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  assert.match(buttons.get("csv-status").textContent, /Download requested:.*Check your browser/);
  const binary = Buffer.from(await requested.arrayBuffer());
  // Independently read the ZIP central directory and extract the stored sheet.
  const eocd = binary.length - 22;
  assert.equal(binary.readUInt32LE(eocd), 0x06054b50);
  const files = new Map();
  let cursor = binary.readUInt32LE(eocd + 16);
  for (let i = 0; i < binary.readUInt16LE(eocd + 10); i++) {
    assert.equal(binary.readUInt32LE(cursor), 0x02014b50);
    assert.equal(binary.readUInt16LE(cursor + 10), 0, "worksheet ZIP uses the stored method");
    const size = binary.readUInt32LE(cursor + 24);
    const filenameLength = binary.readUInt16LE(cursor + 28);
    const key = binary.toString("utf8", cursor + 46, cursor + 46 + filenameLength);
    const offset = binary.readUInt32LE(cursor + 42);
    assert.equal(binary.readUInt32LE(offset), 0x04034b50);
    const data = offset + 30 + binary.readUInt16LE(offset + 26) + binary.readUInt16LE(offset + 28);
    files.set(key, binary.toString("utf8", data, data + size));
    cursor += 46 + filenameLength + binary.readUInt16LE(cursor + 30) + binary.readUInt16LE(cursor + 32);
  }
  assert.ok(files.has("[Content_Types].xml") && files.has("_rels/.rels") && files.has("xl/_rels/workbook.xml.rels"));
  assert.match(files.get("xl/workbook.xml"), /<sheet name="Tags"/);
  const sheet = files.get("xl/worksheets/sheet1.xml");
  const rows = [...sheet.matchAll(/<row r="\d+">(.*?)<\/row>/gs)].map(row =>
    [...row[1].matchAll(/<c r="([A-Z]+)\d+" t="(inlineStr|n)">(?:<is><t xml:space="preserve">(.*?)<\/t><\/is>|<v>(.*?)<\/v>)<\/c>/gs)]
      .map(([, , type, text, number]) => type === "n" ? Number(number) : text));
  assert.deepEqual(rows, [
    ["Video Source", "VID", "Start (s)", "End (s)", "Start (HH:MM:SS.mmm)", "End (HH:MM:SS.mmm)", "Cantonese", "English", "Mandarin", "=中文,標籤", "Remarks", "Remarks"],
    ["=media &amp; &lt;錄影&gt;.webm", "00123", 0.125, 1.25, "00:00:00.125", "00:00:01.250", 1, 0, 1, 1, 1, "=你好 &amp; &lt;世界&gt; \"試\"\n_line_ _x005F_x0041_&#13;next 🧪"],
    ["=media &amp; &lt;錄影&gt;.webm", "00123", 3661.125, 3662.75, "01:01:01.125", "01:01:02.750", 0, 0, 0, 0, 0, "9999"],
  ]);
  assert.doesNotMatch(sheet, /<f(?:>|\s)/);
});

test("Windows routes binary Excel bytes to its shared spreadsheet destination", async () => {
  const buttons = new Map([["csv-status", statusElement()]]);
  const document = {
    getElementById(id) {
      if (!buttons.has(id)) buttons.set(id, Object.assign(statusElement(), {
        disabled: false,
        addEventListener(_, handler) { this.click = handler; },
      }));
      return buttons.get(id);
    },
    addEventListener(_, handler) { handler(); },
  };
  const calls = [];
  let fail = false;
  const window = { __TAURI__: { core: { async invoke(command, args) {
    if (command === "csv_folder") return "Default exports";
    if (command === "choose_csv_folder") return "Custom exports";
    if (command === "reset_csv_folder") return "Default exports";
    if (command === "export_xlsx") {
      assert.equal(document.getElementById("csv-status").textContent, "Saving Excel workbook…");
      assert.ok(document.getElementById("export-btn").disabled && document.getElementById("export-xlsx-btn").disabled);
      calls.push(Buffer.from(args));
      if (fail) throw new Error("Disk full");
      return "Custom exports/20260101_00123_中文.xlsx";
    }
    assert.fail(`Unexpected command: ${command}`);
  } } } };
  const bridge = readFileSync(new URL("desktop/generated/desktop-export.js", root), "utf8");
  vm.runInContext(bridge, localizedContext({ window, document, TextEncoder }));
  await new Promise(resolve => setImmediate(resolve));
  const status = document.getElementById("csv-status");
  assert.equal(status.textContent, "Spreadsheet folder: Default exports");
  await document.getElementById("choose-csv-folder").click();
  assert.equal(status.textContent, "Spreadsheet folder: Custom exports");
  const bytes = Uint8Array.of(0x50, 0x4b, 3, 4, 0xff, 0);
  await window.videoTaggerDesktop.exportXlsx("20260101_00123_中文", bytes);
  assert.deepEqual(calls, [Buffer.concat([Buffer.from("20260101_00123_中文\0"), Buffer.from(bytes)])]);
  assert.equal(status.textContent, "Saved Excel workbook to Custom exports/20260101_00123_中文.xlsx");
  assert.equal(document.getElementById("export-xlsx-btn").disabled, false);
  fail = true;
  await window.videoTaggerDesktop.exportXlsx("20260101_00123_中文", bytes);
  assert.equal(status.textContent, "Disk full");
  await document.getElementById("reset-csv-folder").click();
  assert.equal(status.textContent, "Spreadsheet folder: Default exports");
});

test('both Windows ZIPs include the root licence and retain their existing files', () => {
  const read = path => readFileSync(new URL(path, root), 'utf8');
  const script = read('desktop/package-windows.ps1');
  assert.ok(script.includes(String.raw`$licence = Join-Path $PSScriptRoot '..\LICENSE'`));
  const entries = [...script.matchAll(/Name = "[^"]*-(Installer|Portable-with-Cleanup)\.zip"; Files = @\(([^)]*)\)/g)]
    .map(([, name, files]) => [name, files.split(', ')]);
  assert.deepEqual(entries, [
    ['Installer', ['$setup', '$readme', '$notices', '$licence']],
    ['Portable-with-Cleanup', ['$app', '$readme', '$portableReadme', '$notices', '$cleanup', '$licence']],
  ]);
  const requiredNotice = read('LICENSE').split(/\r?\n/).find(line => line.startsWith('Required Notice: '));
  assert.ok(requiredNotice);
  assert.ok(read('desktop/Windows-README.txt').split(/\r?\n/).includes(requiredNotice));
});
