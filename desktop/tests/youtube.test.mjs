import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const desktop = new URL('../', import.meta.url);
const sourceCommands = readFileSync(new URL('../js/core/source.js', desktop), 'utf8');

test('the Windows link parser accepts only official single-video links', () => {
  const source = new URL('desktop-youtube.js', desktop);
  assert.ok(existsSync(source), 'Windows-only YouTube adapter is missing');
  const window = {};
  vm.runInNewContext(sourceCommands + '\n' + readFileSync(source, 'utf8'), { window, URL });
  const parse = window.videoTaggerDesktopYouTube.parseLink;
  assert.equal(parse('https://www.youtube.com/watch?v=M7lc1UVf-VE&t=1m'), 'M7lc1UVf-VE');
  assert.equal(parse('https://youtu.be/aqz-KE-bpKQ'), 'aqz-KE-bpKQ');
  for (const value of ['http://youtu.be/M7lc1UVf-VE', 'https://youtu.be.example.com/M7lc1UVf-VE',
    'https://user@youtu.be/M7lc1UVf-VE', 'https://youtu.be:123/M7lc1UVf-VE',
    'https://www.youtube.com/playlist?list=M7lc1UVf-VE', 'https://www.youtube.com/watch?v=M7lc1UVf-VE&v=aqz-KE-bpKQ',
    'https://youtu.be/M7lc1UVf-VE/more', 'https://www.youtube.com/watch?v=M7lc1UVf-VEextra']) {
    assert.equal(parse(value), null, value);
  }
});

function framePolicy() {
  const window = {};
  vm.runInNewContext(sourceCommands + '\n' + readFileSync(new URL('desktop-youtube.js', desktop), 'utf8'), { window, URL });
  return window.videoTaggerDesktopYouTube.measureFrame;
}

const rect = { left: 20, top: 50, right: 500, bottom: 350 };
const viewport = { width: 900, height: 600, scale: 1.25, visible: true };

test('frame is reported only when it is wholly visible and unobstructed', () => {
  const measure = framePolicy();
  assert.ok(measure, 'inline frame visibility policy is missing');
  const sample = measure(rect, viewport, () => true);
  assert.deepEqual(JSON.parse(JSON.stringify(sample)), { left: 20, top: 50, right: 500, bottom: 350, scale: 1.25 });
  assert.equal(measure({ ...rect, top: -1 }, viewport, () => true), null);
  assert.equal(measure(rect, { ...viewport, height: 349 }, () => true), null);
  assert.equal(measure(rect, { ...viewport, visible: false }, () => true), null);
  assert.equal(measure(rect, viewport, (_, y) => y > 60), null);
  assert.equal(measure({ ...rect, bottom: 270 }, viewport, () => true), null);
  assert.equal(measure({ ...rect, right: Number.NaN }, viewport, () => true), null);
});

test('the workbench cannot frame remote content or bundle the hosted player', () => {
  const workbench = JSON.parse(readFileSync(new URL('src-tauri/tauri.conf.json', desktop), 'utf8'));
  assert.match(workbench.app.security.csp, /frame-src 'none'/);
  const stage = readFileSync(new URL('stage.mjs', desktop), 'utf8');
  assert.doesNotMatch(stage, /hosted-player|desktop-player\/v1/);
});
