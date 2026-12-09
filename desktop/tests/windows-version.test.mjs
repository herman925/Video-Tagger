import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const json = path => JSON.parse(read(path));

test('Windows packages target the reviewed 0.1.71 release', () => {
  assert.equal(json('package.json').version, '0.1.71');
});

test('Windows build manifests, first-party locks and bundled guides agree on the release', () => {
  const version = json('package.json').version;
  const lock = json('package-lock.json');
  assert.deepEqual([lock.version, lock.packages[''].version, json('src-tauri/tauri.conf.json').version], Array(3).fill(version));
  for (const [dir, name] of [['src-tauri', 'video-tagger'], ['portable-cleanup', 'video-tagger-cleanup']]) {
    for (const file of ['Cargo.lock', 'Cargo.toml']) {
      const firstParty = read(dir + '/' + file).split(/(?=^\[)/m)
        .find(section => section.split(/\r?\n/).includes('name = "' + name + '"'));
      assert.equal(firstParty?.match(/^version = "([^"]+)"/m)?.[1], version, dir + '/' + file);
    }
  }
  for (const file of ['Windows-README.txt', 'portable-cleanup/Portable-README.txt']) {
    assert.equal(read(file).split(' — ')[0], 'Video Tagger ' + version, file);
  }
  assert.doesNotMatch(read('package-windows.ps1'), /Video[ -]Tagger[_-]\d+\.\d+\.\d+/, 'package names must use the release manifest version');
});
