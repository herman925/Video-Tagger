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

test('CSV reserves the text marker without changing stored data', () => {
  assert.equal(csv([{ ...interval, remarks: '[text] note' }], '[text] recording.webm', '[text] 00123'),
    `${prefix}Observation,Remarks\n"[text] [text] recording.webm","[text] [text] 00123",${row},1,"[text] [text] note"\n`);
});

test('CSV keeps fixed columns, imported flags and generated scores distinct and correctly aligned', () => {
  const tags = [
    { ...interval, label: ['Remarks', 'Track', 'Track (score)', '[text] @note'], scores: { Track: 0.75 }, remarks: 'Actual note' },
    { ...interval, start: 2, label: ['Remarks [2]', ' Track ', '@note'], scores: { '@note': 0.25 } },
  ];
  const lines = csv(tags, 'recording.webm', '00123').trimEnd().split('\n');
  const names = lines[0].split(',').map(name => name.replace(/^"|"$/g, ''));
  assert.equal(new Set(names.map(name => name.trim().toLowerCase())).size, names.length);
  assert.equal(names.at(-1), 'Remarks');
  assert.ok(!names.includes('Track (score)'));
  const values = line => Object.fromEntries(names.map((name, i) => [name, line.split(',')[i].replace(/^"|"$/g, '')]));
  const first = values(lines[1]);
  const second = values(lines[2]);
  assert.deepEqual([first.Remarks, first['Remarks [3]'], first['Remarks [2]'], second['Remarks [3]'], second['Remarks [2]']], ['Actual note', '1', '0', '0', '1']);
  assert.deepEqual([first.Track, first['Track (score) [2]'], first['Track (score) [3]'], second.Track, second["Track [2]"]], ['1', '0.75', '1', '0', '1']);
  assert.deepEqual([first['[text] [text] @note'], first['[text] @note'], second['[text] @note'], second['[text] @note (score)']], ['1', '0', '1', '0.25']);
});

test('unscored imported labels retain identities when display names trim to the same text', () => {
  const tags = [interval, { ...interval, start: 2, label: [' Observation '] }];
  const lines = csv(tags, 'recording.webm', '00123').trimEnd().split('\n');
  assert.match(lines[0], /,Observation(?: \[2\])?,Observation(?: \[2\])?,Remarks$/);
  assert.notEqual(lines[0].split(',').at(-2), lines[0].split(',').at(-3));
  const pairs = lines.slice(1).map(line => line.split(',').slice(-3, -1).join(','));
  assert.deepEqual(pairs.sort(), ['0,1', '1,0']);
});

test('ordinary scored CSV sorts by released display names and keeps scores adjacent', () => {
  const tags = [{ ...interval, label: [' Zebra ', 'Apple'], scores: { Apple: 0.5 } }];
  assert.equal(csv(tags, 'recording.webm', '00123'),
    `${prefix}Apple,Apple (score),Zebra,Remarks\n"recording.webm","00123",${row},1,0.5,1,"9999"\n`);
});

test('exact canonical labels retain their headers regardless of input order', () => {
  const exact = { ...interval, label: ['Observation'] };
  const variants = { ...interval, start: 2, label: [' observation ', ' Observation ', 'Observation [2]'] };
  for (const tags of [[exact, variants], [variants, exact]]) {
    const [header, first, second] = csv(tags, 'r.webm', '00123').split('\n').map(line => line.split(','));
    const canonical = header.indexOf('Observation');
    assert.ok(canonical >= 0);
    assert.equal(first[canonical], '1');
    assert.equal(second[canonical], '0');
    assert.equal(first[header.indexOf('Observation [2]')], '0');
  }
  assert.equal(csv([exact, variants], 'r.webm', '00123'), csv([variants, exact], 'r.webm', '00123'));
});

test('CSV allocates distinct aliases for a group of equivalent imported header names', () => {
  const label = 'Observations';
  const variants = Array.from({ length: 80 }, (_, i) => ' '.repeat(i + 1) + label);
  const tags = [{ ...interval, label: [label, `${label} [2]`, ...variants] }];
  const [headers, fields] = csv(tags, 'r.webm', '00123').split('\n').map(line => line.split(','));
  assert.equal(new Set(headers.map(name => name.trim().toLowerCase())).size, headers.length);
  assert.deepEqual(headers.slice(9, -1).map((_, i) => fields[9 + i]), Array(82).fill('1'));
  assert.ok(headers.includes(`${label} [82]`));
});

test('exact scored label owns the plain flag even when a padded scored label sorts first', () => {
  const exact = { ...interval, label: ['Observation'], scores: { Observation: 0.5 } };
  const padded = { ...interval, start: 2, label: [' Observation'], scores: { ' Observation': 0.25 } };
  for (const tags of [[exact, padded], [padded, exact]]) {
    const [headers, first, second] = csv(tags, 'r.webm', '00123').split('\n').map(line => line.split(','));
    const index = headers.indexOf('Observation');
    assert.deepEqual([headers[index + 1], first[index], first[index + 1], second[index]], ['Observation (score)', '1', '0.5', '0']);
  }
});

test('locale-equal noncolliding display labels retain their original stable order', () => {
  const labels = ['Example​', 'Example'];
  assert.equal(labels[0].localeCompare(labels[1]), 0);
  const csvHeader = csv([{ ...interval, label: labels }], 'r.webm', '00123').split('\n')[0];
  assert.equal(csvHeader, prefix + labels.join(',') + ',Remarks');
});

const collisionCases = [
  ['forward', 'Track', 'Ｔｒａｃｋ （ｓｃｏｒｅ）', null, 'score'],
  ['reverse', 'Ｔｒａｃｋ', 'Track (score)', null, 'flag'],
  ['exact mixed names', 'Track', 'Track (score)', null, null],
  ['score ties', 'Track', 'Track (score)', 'track', null],
  ['no stable owner', 'Ｔｒａｃｋ', 'Track （score）', null, null],
];
for (const [name, label, flag, secondScore, owner] of collisionCases) {
  test(`CSV collision: ${name}`, () => {
    const scored = { ...interval, label: [label], scores: { [label]: 0.75 } };
    const other = { ...interval, start: 2, label: secondScore ? [flag, secondScore] : [flag],
      ...(secondScore ? { scores: { [secondScore]: 0.25 } } : {}) };
    const output = tags => csv(tags, 'r.webm', '00123');
    const bytes = output([scored, other]);
    assert.equal(bytes, output([other, scored]));
    const [headers, first, second] = bytes.split('\n').map(line => line.split(','));
    const normalized = headers.map(value => value.normalize('NFKC').trim().toLowerCase());
    assert.equal(new Set(normalized).size, headers.length);
    const score = headers.indexOf(secondScore ? label + ' [2]' : label) + 1;
    assert.ok(score > 0);
    assert.deepEqual([first[score - 1], first[score], second[score - 1], second[score]], ['1', '0.75', '0', '']);
    const flagColumn = headers.findIndex((value, i) => i !== score && normalized[i].startsWith('track (score)') &&
      first[i] === '0' && second[i] === '1');
    assert.ok(flagColumn >= 0);
    if (secondScore) {
      const secondFlag = headers.indexOf('track [3]');
      assert.deepEqual([first[secondFlag], first[secondFlag + 1], second[secondFlag], second[secondFlag + 1]], ['0', '', '1', '0.25']);
    }
    assert.equal(normalized.indexOf('track (score)'), owner === 'score' ? score : owner === 'flag' ? flagColumn : -1);
  });
}

// Expectations measured from the pinned main export before the alias change.
const numberedAliases = [
  ['numbered score survives two flag contenders', ['Track (score)', ' Track (score) '], 'Track (score) [2]', '0.75', ''],
  ['literal numbered flag keeps its values', ['Track (score)', 'Track (score) [2]'], 'Track (score) [2]', '0', '1'],
  ['score keeps its next available legacy alias', ['Track (score)', 'Track (score) [2]'], 'Track (score) [3]', '0.75', ''],
  ['numbered flag keeps its name with a compatibility variant', ['Track (score)', 'Track (score) [2]', 'Ｔｒａｃｋ （ｓｃｏｒｅ） ［２］'], 'Track (score) [2]', '0', '1'],
];
for (const [name, labels, legacyName, before, after] of numberedAliases) {
  test(`CSV legacy identity: ${name}`, () => {
    const scored = { ...interval, label: ['Track'], scores: { Track: 0.75 } };
    const flags = { ...interval, start: 2, label: labels };
    const output = tags => csv(tags, 'r.webm', '00123');
    const bytes = output([scored, flags]);
    assert.equal(bytes, output([flags, scored]));
    const [headers, first, second] = bytes.split('\n').map(line => line.split(','));
    const key = value => value.normalize('NFKC').trim().toLowerCase();
    const index = headers.findIndex(value => key(value) === key(legacyName));
    assert.ok(index >= 0);
    assert.deepEqual([first[index], second[index]], [before, after]);
    const flag = headers.indexOf('Track');
    assert.deepEqual([first[flag], first[flag + 1], second[flag], second[flag + 1]], ['1', '0.75', '0', '']);
  });
}

test('legacy numbered restoration cannot bypass a current header ownership decision', () => {
  const first = { ...interval, label: ['[text] Track [2]', 'Track'], scores: { Track: 0.75 } };
  const second = { ...interval, start: 2, label: ['［text］ [text] Track [2]'] };
  const output = tags => csv(tags, 'r.webm', '00123');
  const bytes = output([first, second]);
  assert.equal(bytes, output([second, first]));
  const [head, a, b] = bytes.split('\n').map(line => line.split(','));
  const key = value => value.replace(/^"|"$/g, '').normalize('NFKC').trim().toLowerCase();
  assert.ok(!head.some(name => key(name) === '[text] [text] track [2]'));
  const flags = head.map((name, i) => [key(name), a[i], b[i]])
    .filter(([name]) => name.startsWith('[text] [text] track [2] ['));
  assert.deepEqual(flags.map(([, x, y]) => [x, y]).sort(), [['0', '1'], ['1', '0']]);
  const score = head.indexOf('Track (score)');
  assert.equal(head[score - 1], 'Track');
  assert.deepEqual([a[score], b[score]], ['0.75', '']);
});
