import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const root = new URL('../../', import.meta.url);

test('desktop staging has only local resources and uses a Windows-only YouTube entry', () => {
  assert.ok(existsSync(new URL('desktop/stage.mjs', root)), 'desktop stager is not implemented');
  execFileSync(process.execPath, ['desktop/stage.mjs'], { cwd: root });
  const assets = new URL('desktop/generated/', root);
  const html = readFileSync(new URL('index.html', assets), 'utf8');
  assert.match(html, /id="desktop-youtube-form"/);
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
    const document = { getElementById: () => button, createElement: () => ({ click() {} }), body: { appendChild() {}, removeChild() {} } };
    const URL = { createObjectURL(blob) { bytes = blob.arrayBuffer().then(Buffer.from); return 'blob:mock'; }, revokeObjectURL() {} };
    const script = desktop ? desktopScript : webScript;
    vm.runInNewContext(`${script}\ninitExport();`, { window, document, URL, Blob, alert: assert.fail });
    await handler();
    return { bytes: await bytes, invokeCount };
  };
  const web = await run(false);
  const native = await run(true);
  assert.equal(web.invokeCount, 0);
  assert.equal(native.invokeCount, 1, 'native writer was not selected');
  assert.deepEqual(native.bytes, web.bytes);
  assert.equal(web.bytes.subarray(0, 3).toString('hex'), 'efbbbf');
  assert.match(web.bytes.toString(), /,Alpha,Zulu,Remarks\n/);
});
