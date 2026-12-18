import test from 'node:test';
import assert from 'node:assert/strict';
import { formatCsv, formatCsvLines, needsFormulaGuard } from '../dist/format.js';
import { decodeFile, parseTable, MAX_BYTES } from '../studio/import.js';
import { project } from '../studio/projection.js';

test('catches invisible prefixes and line breaks without discarding text', () => {
  for (const cell of [
    '  =1',
    '\u200b+1',
    '\u0000@x',
    '\uFEFF－a',
    '\u2066＝1',
    '\u00a0＠test',
    '\n1',
    '  \ttext',
  ]) {
    assert.ok(needsFormulaGuard(cell), cell);
    if (!cell.includes('\0')) assert.deepEqual(parseTable(formatCsv([[cell]]), ','), [["'" + cell]]);
  }
});

test('preserves benign whitespace, numbers, null and already guarded text', () => {
  for (const value of [' abc', '12-4', "'+1", null, -42, NaN]) assert.equal(needsFormulaGuard(value), false);
  assert.throws(() => formatCsv([['a', 'b']], { delimiter: '|' }), RangeError);
});

test('incremental encoding consumes one row at a time and preserves empty output', () => {
  let consumed = 0;
  function* source() {
    consumed++;
    yield ['a', 'b'];
    consumed++;
    yield [1, '=2'];
  }
  const lines = formatCsvLines(source(), { delimiter: ';' });
  assert.equal(consumed, 0);
  assert.equal(lines.next().value, '\ufeffa;b\r\n');
  assert.equal(consumed, 1);
  assert.equal(lines.next().value, "1;'=2\r\n");
  assert.deepEqual([...lines], []);
  assert.equal(formatCsv([]), '\ufeff\r\n');
});

test('round trips multiline fields, quotes, Unicode and empty fields across delimiters', () => {
  const data = [
    ['Ad', 'Not', 'Tutar', 'Son'],
    ['Çağrı 🌐', 'a,b;\t"test"\r\nx', '005,5', ''],
    ['', '', '', ''],
  ];
  for (const delimiter of [',', ';', '\t']) {
    const text = formatCsv(data, { delimiter });
    assert.deepEqual(parseTable(text), data);
    assert.deepEqual(parseTable(text, delimiter), data);
    assert.deepEqual(parseTable('a' + delimiter + 'b\r1' + delimiter), [
      ['a', 'b'],
      ['1', ''],
    ]);
  }
});

test('handles Excel pastes, manual delimiter choice and malformed files', () => {
  assert.deepEqual(parseTable('a\tb\n1\t1,1\n'), [
    ['a', 'b'],
    ['1', '1,1'],
  ]);
  assert.deepEqual(parseTable('a,b;c\nx,y;z', ';'), [
    ['a,b', 'c'],
    ['x,y', 'z'],
  ]);
  assert.throws(() => parseTable('a,b;c\nx,y;z'), /Birden fazla/);
  for (const bad of ['a,"b', 'a,b\n1', 'a"b', '"a"xx', '   ', '\0\0']) assert.throws(() => parseTable(bad));
  assert.throws(() => decodeFile(new Uint8Array([0xff])), /UTF-8/);
});

test('rejects files outside studio limits before displaying a partial result', () => {
  assert.throws(() => parseTable('a'.repeat(MAX_BYTES + 1)), /5 MB/);
  assert.throws(() => parseTable(','.repeat(256)), /256/);
  assert.throws(() => parseTable('a\n'.repeat(50_002)), /50.000/);
  assert.throws(() => parseTable('a,b,c,d,e,f\n'.repeat(42_000)), /250.000/);
});

test('masking, selection and duplicate removal operate on the same visible columns', () => {
  const input = [
    ['ID', 'Note', 'Email'],
    ['001', '@sales', '=private'],
    ['001', '@sales', 'name@example.org'],
    ['002', 'ok', ''],
  ];
  const before = structuredClone(input);
  const options = { columns: [0, 1, 2], masked: new Set([2]), unique: true, hasHeaders: true };
  const result = project(input, options);
  assert.deepEqual(result.indices, [0, 1, 3]);
  assert.deepEqual(result.data, [input[0], ['001', '@sales', '[GİZLİ]'], ['002', 'ok', '']]);
  assert.equal(result.protectedCount, 1);
  assert.deepEqual([...result.protectedRows], [1]);
  assert.deepEqual(input, before);
  const noHeader = project(input, { ...options, columns: [2], hasHeaders: false });
  assert.deepEqual(noHeader.data, [['[GİZLİ]'], ['']]);
  assert.equal(noHeader.protectedCount, 0);
});
