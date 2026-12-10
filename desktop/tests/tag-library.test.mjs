import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

function library() {
  const context = {window: {VideoTagger: {tagging: {}}}, TextEncoder};
  for (const asset of ['js/core/utils.js', 'js/tagging/library.js']) {
    runInNewContext(readFileSync(new URL('../../' + asset, import.meta.url), 'utf8'), context);
  }
  return context.window.VideoTagger.tagging.library;
}

test('version 1 packs validate every label before merging and preserve canonical spelling', () => {
  const lib = library();
  const fixture = readFileSync(new URL('./fixtures/team-tags.json', import.meta.url), 'utf8');
  const tags = lib.parsePack(fixture);
  const state = lib.empty();
  lib.add(state, [' 開場 ', 'ＦＯＯ', 'Café']);
  lib.add(state, [...tags, 'foo', 'Cafe\u0301']);
  assert.deepEqual(Array.from(state.tags), ['開場', 'ＦＯＯ', 'Café', 'Team observation']);
  for (const pack of ['{', '[]', '{"version":2,"tags":[]}', '{"version":1,"tags":"oops"}',
    JSON.stringify({version:1,tags:Array(257).fill('A')}), ' '.repeat(65537)]) {
    assert.throws(() => lib.parsePack(pack));
  }
  for (const invalid of ['', '\tbad', 'bad\n', 'bad\u0080name', '@excel', 'vid', '9999', 'x'.repeat(121), 3]) {
    assert.throws(() => lib.add(state, ['Uncommitted', invalid]));
    assert.ok(!state.tags.includes('Uncommitted'));
  }
});

test('renaming, archiving and recovery respect normalized names and one-time pack selection', () => {
  const lib = library(), state = lib.empty();
  lib.add(state, ['Question', 'Response'], 'general');
  lib.rename(state, 'Question', 'Prompt');
  assert.throws(() => lib.rename(state, 'Prompt', ' response '));
  lib.archive(state, 'Response');
  lib.add(state, ['Question', 'Response'], 'general');
  assert.deepEqual(Array.from(state.tags), ['Prompt']);
  assert.deepEqual(Array.from(state.archived), ['Response']);
  lib.add(state, [' response ']); // importing a pack does not silently restore archived labels
  assert.deepEqual(Array.from(state.tags), ['Prompt']);
  lib.restore(state, 'Response');
  assert.deepEqual(Array.from(state.tags), ['Prompt', 'Response']);
});

test('removal only affects the chosen active or archived entry and permits explicit JSON reimport', () => {
  const lib = library(), state = lib.empty();
  const team = lib.parsePack('{"version":1,"tags":["Team active","Team archived","Team kept"]}');
  lib.add(state, ['Question'], 'general');
  lib.add(state, ['Legacy'], 'legacy');
  lib.create(state, 'Personal');
  lib.add(state, team);
  lib.archive(state, 'Team archived');
  lib.archive(state, 'Team kept');
  assert.throws(() => lib.remove(state, 'Team archived', false), /changed/);
  lib.remove(state, 'Team active', false);
  lib.remove(state, 'Team archived', true);
  lib.remove(state, 'Personal', false);
  lib.remove(state, 'Question', false);
  assert.deepEqual(Array.from(state.tags), ['Legacy']);
  assert.deepEqual(Array.from(state.archived), ['Team kept']);
  assert.deepEqual(Array.from(state.packs), ['general', 'legacy']);
  lib.add(state, ['Question'], 'general');
  lib.add(state, team);
  assert.deepEqual(Array.from(state.tags), ['Legacy', 'Team active', 'Team archived']);
  assert.deepEqual(Array.from(state.archived), ['Team kept']);
});
