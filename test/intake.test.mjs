import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileFormat, hexSource, inspectFile, inventory } from '../studio/intake.js';
import { convertText, prepareSource } from '../studio/readers.js';
import { fileBlocks, parseTable, READ_SIZE } from '../studio/import.js';
import { openTable } from '../studio/table.js';

const text = 'Şehir|Kod\r\nİzmir|001';
const file = (body, name = 'adsız', type = '') => new File([body], name, { type, lastModified: 0 });

test('routes by content, never rejects an input by extension, name, or reported MIME', async () => {
  for (const name of ['.random', '0001', 'uzun.çok-uzun-bir-uzantı', 'uzantısız', 'tablo.PSV']) {
    const item = file(text, name, 'application/octet-stream');
    const { file: opened, delimiter } = await prepareSource(item);
    assert.equal(opened, item);
    assert.deepEqual(parseTable(await opened.text(), delimiter), [
      ['Şehir', 'Kod'],
      ['İzmir', '001'],
    ]);
  }
  const media = file(Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), 'photo.csv', 'application/unknown');
  const info = await inspectFile(media);
  assert.deepEqual(info, { kind: 'media', mime: 'image/png' });
  assert.equal(fileFormat(media, info), 'PNG');
  for (const item of [
    file(''),
    file(new Uint8Array([0, 10, 255]), 'a.tsv', 'image/svg+xml'),
    file('MZ\0ok'),
  ]) {
    const opened = await prepareSource(item);
    assert.equal(opened.info.kind, 'binary');
    assert.equal(opened.file, undefined);
  }
  for (const [body, name, kind] of [
    ['%PDF-1.7', 'y', 'pdf'],
    ['PK\x03\x04', 'z', 'zip'],
    ['true', 'it.JSON', 'json'],
    ['123\n456', 'k.jsonl', 'jsonl'],
    ['{"foo":1}', 'xy', 'json'],
    ['[1]\n[2]', 'a.log', 'lines'],
    ['<a/>', 'x.xml', 'xml'],
    ['<script>alert(1)</script>', 'x.html', 'lines'],
    ['<svg xmlns="http://www.w3.org/2000/svg"/>', 'x.svg', 'xml'],
    ['GIF89a', 'image', 'media'],
    ['RIFFxxxxWAVE', 'x', 'media'],
    ['\0\0\0 ftypmp42', 'v', 'media'],
  ])
    assert.equal((await inspectFile(file(body, name))).kind, kind, name);
});

test('the probe consumes at most 8 KiB and can end inside a UTF-8 character', async () => {
  const head = Buffer.from('a,b\n' + 'c'.repeat(8187) + 'ı');
  let reads = 0;
  const data = await inspectFile({
    size: 2 ** 36,
    name: 'big.csv',
    slice(start, end) {
      assert.deepEqual([start, end], [0, 8192]);
      reads++;
      return new Blob([head.subarray(start, end)]);
    },
  });
  assert.equal(reads, 1);
  assert.deepEqual(data, { kind: 'table', delimiter: 'auto', encoding: 'utf-8' });
  await assert.rejects(inspectFile({ size: 1024, name: 'partial', slice: () => new Blob(['abc']) }), /eksik/);
  await assert.rejects(inspectFile(file('A'), AbortSignal.abort()), { name: 'AbortError' });
});

test('UTF-16 BOM, Turkish legacy text and split surrogate pairs convert without changing the source', async () => {
  for (const big of [false, true]) {
    const bytes = Buffer.from('\ufeff' + text, 'utf16le');
    const input = file(big ? bytes.swap16() : bytes, 'old.psv');
    const normalized = await prepareSource(input);
    assert.equal(normalized.info.encoding, big ? 'utf-16be' : 'utf-16le');
    assert.equal(await normalized.file.text(), text);
    assert.equal(normalized.file.name, input.name);
    assert.equal(normalized.file.lastModified, 0);
  }
  const win = file(Uint8Array.of(0xdd, 0xfe, 0xfd, 0xf0, 0xfd));
  assert.equal(await (await convertText(win, 'windows-1254')).text(), 'İşığı');
  const long = 'a'.repeat(READ_SIZE / 2 - 1) + '🦉';
  const source = file(Buffer.from(long, 'utf16le'));
  let events = 0;
  const result = await convertText(source, 'utf-16le', { progress: () => events++ });
  assert.equal(await result.text(), long);
  assert.equal(events, 2);
  await assert.rejects(convertText(source, 'utf-16le', { signal: AbortSignal.abort() }), {
    name: 'AbortError',
  });
  await assert.rejects(convertText(file(Uint8Array.of(1)), 'utf-16le'));
});

test('raw lines preserve literal quotes, blank lines, CRLF and an unquoted first line', async () => {
  const source = file('Birinci satır\r\n"tek tırnak\r\n\r\nson, satır\n', 'notlar.log');
  let rows = [];
  for await (const block of fileBlocks(source, 'lines', { size: 2 })) rows.push(...block.rows);
  assert.deepEqual(rows, [['Birinci satır'], ['"tek tırnak'], [''], ['son, satır']]);
  const parsed = await openTable(await prepareSource(source));
  assert.equal(parsed.options.hasHeaders, false);
  assert.equal(parsed.count, 4);
});

test('file inventory contains the supplied metadata and does not read file bodies', () => {
  const rows = inventory([file('abc', '=a.TXT', 'text/plain'), { name: 'binary', size: 2 ** 38 }]);
  assert.equal(rows[0].length, 5);
  assert.deepEqual(rows[1], ['=a.TXT', 'txt', 'text/plain', '3', '1970-01-01T00:00:00.000Z']);
  assert.deepEqual(rows[2], ['binary', '', 'application/octet-stream', String(2 ** 38), '']);
});

test('virtual HEX table is byte-exact across headers, partial rows and arbitrary range reads', async () => {
  for (const length of [0, 1, 9, 127, 128, 129, 256, 300, 65539]) {
    const raw = Buffer.alloc(length);
    for (let i = 0; i < length; i++) raw[i] = (i * 119 + 7) & 255;
    const source = hexSource(file(raw, 'any.bin'));
    let expected = 'Offset,Hex\r\n';
    for (let i = 0; i < length; i += 128)
      expected +=
        String(i).padStart(String(length).length, '0') +
        ',0x' +
        raw
          .subarray(i, i + 128)
          .toString('hex')
          .toUpperCase() +
        '\r\n';
    assert.equal(source.size, expected.length);
    const end = expected.length;
    for (let i = 0; i < end; i += i < 80 ? 1 : 683) {
      const buffer = await source.slice(i, Math.min(end, i + 816)).arrayBuffer();
      assert.equal(Buffer.from(buffer).toString(), expected.slice(i, i + 816));
    }
    assert.equal(Buffer.from(await source.slice(0, end).arrayBuffer()).toString(), expected);
  }
});

test('the last HEX record is seekable beyond 4 GiB without loading intervening data', async () => {
  const offset = 2 ** 32;
  const view = hexSource({
    name: 'huge',
    size: offset + 3,
    slice(start, end) {
      assert.deepEqual([start, end], [offset, offset + 3]);
      return new Blob([Uint8Array.of(0, 240, 255)]);
    },
  });
  const end = String(offset) + ',0x00F0FF\r\n';
  const buffer = await view.slice(view.size - end.length, view.size).arrayBuffer();
  assert.equal(Buffer.from(buffer).toString(), end);
});

test('opening preview is small, redacted and provisional until the final row validates', async () => {
  const raw =
    'Ad,Posta,Not,Yetki\nDeniz,a@example.test,' +
    'x'.repeat(640) +
    ',editor\n' +
    'a,b,c,d\n'.repeat(READ_SIZE / 8);
  const samples = [];
  await assert.rejects(
    openTable({ file: file(raw + 'incomplete,record', 'bad.csv') }, { preview: (s) => samples.push(s) }),
    /sütun/,
  );
  assert.equal(samples.length, 1);
  const [sample] = samples;
  assert.equal(sample.redacted, true);
  assert.equal(sample.width, 4);
  assert.equal(sample.cells.length, 4);
  assert.equal(sample.cells[1].length, 3);
  assert.doesNotMatch(JSON.stringify(sample), /example|editor|xxxxxx/);
});
