import test from 'node:test';
import assert from 'node:assert/strict';
import { formatCsv, formatCsvLines, needsFormulaGuard } from '../dist/format.js';
const plain = {byteOrderMark: false};
test('default UTF-8 BOM and CRLF', () => assert.equal(formatCsv([['Name', 'Clicks'], ['Türkiye', 123]]), '\uFEFFName,Clicks\r\nTürkiye,123\r\n'));
test('escapes delimiters and quotes', () => assert.equal(formatCsv([['a,b','a"b']], plain), '"a,b","a""b"\r\n'));
test('supports optional delimiters', () => { assert.equal(formatCsv([['a;b','x']], {...plain,delimiter:';'}), '"a;b";x\r\n'); assert.equal(formatCsv([['a','b']], {...plain,delimiter:'\t'}), 'a\tb\r\n'); });
test('escapes newlines and surrounding spaces', () => assert.equal(formatCsv([['a\nb',' x ']],plain), '"a\nb"," x "\r\n'));
test('guards recognized formula prefixes', () => {for(const c of ['=', '+', '-', '@', '＝', '＋', '－', '＠']) assert.equal(formatCsv([[c+'abc']],plain), "'"+c+'abc\r\n'); assert.equal(formatCsv([['\t=1']],plain), "'\t=1\r\n"); assert.equal(formatCsv([['\r=1']],plain), '"\'\r=1"\r\n');});
test('keeps finite numbers and empties null/non-finite values', () => assert.equal(formatCsv([[-5,null,NaN,Infinity,0]],plain), '-5,,,,0\r\n'));

test('catches invisible prefixes and line breaks without discarding text', () => {
  for (const cell of ['  =1', '\u200b+1', '\u0000@x', '\uFEFF－a', '\u2066＝1', '\u00a0＠test', '\n1', '  \ttext']) {
    assert.ok(needsFormulaGuard(cell), JSON.stringify(cell));
    const line = formatCsv([[cell]], plain).slice(0, -2);
    const value = line.startsWith('"') ? line.slice(1, -1).replaceAll('""', '"') : line;
    assert.equal(value, "'" + cell);
  }
});

test('leaves harmless text, numbers, null and already guarded text alone', () => {
  for (const value of [' abc', '12-4', "'+1", null, -42, NaN]) assert.equal(needsFormulaGuard(value), false);
  assert.throws(() => formatCsv([['a', 'b']], { delimiter: '|' }), RangeError);
});

test('writes one row at a time, also when there are none', () => {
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
