import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const columns = ['Video Source', 'VID', 'Start (s)', 'End (s)', 'Start (HH:MM:SS.mmm)', 'End (HH:MM:SS.mmm)', 'Cantonese', 'English', 'Mandarin'];
const context = vm.createContext({ window: {}, SPREADSHEET_COLUMNS: { recording: columns.slice(0, 6), languages: columns.slice(6), remarks: 'Remarks' } });
for (const script of ['scoring', 'export']) {
  vm.runInContext(readFileSync(new URL(`../../js/tagging/${script}.js`, import.meta.url), 'utf8'), context);
}
function csv(tags, source, vid) {
  context.fixture = { tags, source, vid };
  return vm.runInContext('spreadsheetCsv(fixture.tags, fixture.source, fixture.vid)', context);
}
const prefix = columns.join(',') + ',';
const row = '0.125,1.250,00:00:00.125,00:00:01.250,0,0,0';
const interval = { start: 0.125, end: 1.25, label: ['Observation'] };

test('ordinary unscored CSV keeps released headers and legacy remark bytes', () => {
  const tags = [{ ...interval, remarks: 'An "ordinary" note' }];
  assert.equal(csv(tags, 'recording.webm', '00123'),
    `${prefix}Observation,Remarks\n"recording.webm","00123",${row},1,"An """"ordinary"""" note"\n`);
});

test('unscored CSV keeps imported punctuation in one header cell and treats a leading sigil as text', () => {
  const tags = [{ ...interval, label: ['@note, "draft"\nnext'] }];
  assert.equal(csv(tags, 'recording.webm', '00123'),
    `${prefix}"[text] @note, ""draft""\nnext",Remarks\n"recording.webm","00123",${row},1,"9999"\n`);
});

test('scored CSV protects text in headers and data without altering negative numeric scores', () => {
  const label = '\t  ＋Label';
  const tags = [{ ...interval, label: [label], scores: { [label]: -0.25 }, remarks: '​  =Note "draft"' }];
  const original = JSON.stringify(tags);
  assert.equal(csv(tags, ' -recording.webm', '+00123'),
    `${prefix}"[text] \t  ＋Label","[text] \t  ＋Label (score)",Remarks\n"[text]  -recording.webm","[text] +00123",${row},1,-0.25,"[text] ​  =Note ""draft"""\n`);
  assert.equal(JSON.stringify(tags), original);
});

test("CSV quotes imported headers containing an internal tab", () => {
  const tags = [{ ...interval, label: ["Observation	Draft"] }];
  assert.equal(csv(tags, "recording.webm", "00123"),
    `${prefix}"Observation	Draft",Remarks
"recording.webm","00123",${row},1,"9999"
`);
});
