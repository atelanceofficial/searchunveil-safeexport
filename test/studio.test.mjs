import test from 'node:test';
import assert from 'node:assert/strict';
import { formatCsv, formatCsvLines, needsFormulaGuard } from '../dist/format.js';
import { decodeFile, fileBlocks, parseTable, readBlock } from '../studio/import.js';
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

test('parses input beyond the former byte, row, column and cell limits', () => {
  const long = 'a'.repeat(6 * 1024 * 1024);
  assert.equal(parseTable(long)[0][0].length, long.length);
  assert.equal(parseTable(','.repeat(400))[0].length, 401);
  assert.equal(parseTable('a,b,c,d,e,f\n'.repeat(60_000)).length, 60_000);
});

test('UTF-8, CRLF, embedded newlines and escaped quotes survive every small read size', async () => {
  const text = '\ufeffAd,Not\r\nŞehir 🧭,"a\r\nb""c"\r\n\ufeffa,2\ra,""\n,\n,';
  const expected = parseTable(text);
  const file = new Blob([text]);
  for (let size = 1; size <= file.size; size++) {
    const restored = [];
    let cursor = 0;
    for await (const block of fileBlocks(file, 'auto', { size })) {
      assert.equal(block.start, cursor);
      assert.equal(block.first, restored.length);
      cursor = block.end;
      const decoded = await readBlock(file, block, block.delimiter, 2);
      assert.deepEqual(decoded, block.rows);
      restored.push(...block.rows);
    }
    assert.equal(cursor, file.size);
    assert.deepEqual(restored, expected, 'read size ' + size);
  }
});

test('rejects malformed input after an earlier valid block with the original row number', async () => {
  async function collect(text) {
    for await (const _ of fileBlocks(new Blob([text]), ',', { size: 4 })) {
      /* validate through EOF */
    }
  }
  await assert.rejects(collect('a,b\n1,2\n3'), /3\. satırda 1 sütun/);
  await assert.rejects(collect('a,b\n1,2\n3,"hi'), /3\. satırda kapanmayan/);
  await assert.rejects(collect('a,b\n1,2\n3,\0'), /İkili/);
  await assert.rejects(collect('  \r\n \n  '), /Veri bulunamadı/);
  await assert.rejects(collect(new Uint8Array([97, 44, 98, 10, 255])), /UTF-8/);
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
