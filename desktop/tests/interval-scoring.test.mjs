import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const context = vm.createContext({ window: { LANGUAGE_OPTIONS: [] }, TextEncoder,
  SPREADSHEET_COLUMNS: { recording: ['Video Source', 'VID', 'Start (s)', 'End (s)', 'Start (HH:MM:SS.mmm)', 'End (HH:MM:SS.mmm)'],
    languages: ['Cantonese', 'English', 'Mandarin'], remarks: 'Remarks' } });
for (const script of ['scoring', 'save', 'export', 'xlsx']) {
  vm.runInContext(readFileSync(new URL(`../../js/tagging/${script}.js`, import.meta.url), 'utf8'), context);
}
const scale = { min: -0.2, max: 0.4, step: 0.1 };
const run = (expression, data) => {
  context.data = data;
  return vm.runInContext(expression, context);
};
const json = value => JSON.parse(JSON.stringify(value));

test('validates finite scales and strict decimal increments from the minimum', () => {
  for (const candidate of [scale, { min: 0, max: 0, step: 1 }]) {
    assert.equal(run('typeof intervalScoring !== "undefined" && intervalScoring.validScale(data)', candidate), true);
  }
  for (const invalid of [{ ...scale, min: Infinity }, { ...scale, max: -1 }, { ...scale, step: 0 }, { ...scale, step: -1 }, { ...scale, step: '1' }]) {
    assert.equal(run('intervalScoring.validScale(data)', invalid), false);
  }
  for (const value of [-0.2, 0, 0.1, 0.3, 0.4]) {
    assert.equal(run('intervalScoring.fits(data.value, data.scale)', { value, scale }), true);
  }
  for (const value of [-0.3, 0.25, 0.30000000000000004, 0.5]) {
    assert.equal(run('intervalScoring.fits(data.value, data.scale)', { value, scale }), false);
  }
  for (const [raw, expected] of [['', undefined], ['0', 0], ['-.1', -0.1], ['0.30000000000000001', NaN], ['1e-400', NaN], ['0x1', NaN]]) {
    assert.ok(Object.is(run('intervalScoring.readNumber(data)', raw), expected));
  }
});

const tags = [
  { start: 1, end: 2, label: ['Focus', 'Focus (score)', '__proto__'], scores: JSON.parse('{"Focus":0,"__proto__":0.3}'), remarks: '', languages: [] },
  { start: 2, end: 3, label: 'Focus;Another', scores: { Focus: -0.1 }, remarks: '', languages: [] },
  { start: 3, end: 4, label: 'Focus', remarks: '', languages: [] },
];

test('new session data restores historical scores without revalidating against the current scale', () => {
  const file = { videoSource: 'local.webm', vid: 'qa', scoreScale: { min: 1, max: 7, step: 1 }, tags };
  const result = json(run('parseSession(JSON.stringify(data))', file));
  assert.deepEqual(result.scoreScale, file.scoreScale);
  assert.deepEqual(result.tags, tags);
  const old = json(run('parseSession(JSON.stringify(data))', { ...file, scoreScale: undefined, tags: [{ start: 0, end: 1 }] }));
  assert.deepEqual(old, { source: 'local.webm', vid: 'qa', tags: [{ start: 0, end: 1, label: '9999', remarks: '', languages: [] }] });
});

test('invalid scales, score types and orphaned score keys reject the session', () => {
  for (const extra of [{ scoreScale: { min: 0, max: 1, step: 0 } }, { scores: { Focus: null } }, { scores: { Focus: '0' } }, { scores: { Orphan: 3 } }, { scores: [] }]) {
    const { scoreScale, ...fields } = extra;
    assert.throws(() => run('parseSession(JSON.stringify(data))', { scoreScale, tags: [{ ...tags[0], ...fields }] }), /Invalid (score scale|interval scores)/);
  }
});

test('spreadsheet score columns follow their flags without colliding and preserve number cells', () => {
  const { header, rows } = json(run('spreadsheetRows(data, "local.webm", "qa", () => "time")', tags));
  assert.equal(new Set(header.map(name => name.toLowerCase())).size, header.length);
  const flag = header.indexOf('Focus');
  assert.equal(header[flag + 1], 'Focus (score) [2]');
  assert.equal(header[flag + 2], 'Focus (score)');
  assert.deepEqual(rows.map(row => row.slice(flag, flag + 3)), [[1, 0, 1], [1, -0.1, 0], [1, '', 0]]);
  const bytes = run('createTagWorkbook(data.header, data.rows)', { header, rows });
  const xml = Buffer.from(bytes).toString('utf8');
  const column = String.fromCharCode(65 + flag + 1);
  assert.match(xml, new RegExp(`<c r="${column}2" t="n"><v>0</v></c>`));
  assert.match(xml, new RegExp(`<c r="${column}3" t="n"><v>-0.1</v></c>`));
  assert.doesNotMatch(xml, new RegExp(`<c r="${column}4" t="n">`));
});
