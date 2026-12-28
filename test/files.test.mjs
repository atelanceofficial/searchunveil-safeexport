// Recognising files by what they hold, and turning them into text without touching the source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHUNK, detectDelimiter, parseRows, readTable } from '../app/engine/csv.js';
import { hexFile, inventory, sizeText, sniff, toUtf8, typeName } from '../app/engine/files.js';
import { openTable } from '../app/engine/table.js';
import { prepare } from '../app/readers/host.js';
import { in1254 } from './support/fixtures.mjs';

const text = 'Şehir|Kod\r\nİzmir|001';
const file = (body, name = 'adsız', type = '') => new File([body], name, { type, lastModified: 0 });

test('the content decides, never the extension, the name or the reported type', async () => {
  for (const name of ['.random', '0001', 'uzun.çok-uzun-bir-uzantı', 'uzantısız', 'tablo.PSV']) {
    const item = file(text, name, 'application/octet-stream');
    const { file: opened, delimiter } = await prepare(item);
    assert.equal(opened, item);
    const body = await opened.text();
    assert.deepEqual(parseRows(body, detectDelimiter(body, delimiter)), [
      ['Şehir', 'Kod'],
      ['İzmir', '001'],
    ]);
  }
  const media = file(Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), 'photo.csv', 'application/unknown');
  const info = await sniff(media);
  assert.deepEqual(info, { kind: 'media', mime: 'image/png' });
  assert.equal(typeName(media, info), 'PNG');
  for (const item of [file(''), file(new Uint8Array([0, 10, 255]), 'a.tsv', 'image/svg+xml'), file('MZ\0ok')]) {
    const opened = await prepare(item);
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
    ['<?xml version="1.0"?><a/>', 'x', 'xml'],
    ['<a/>', 'x.xml', 'xml'],
    ['<script>alert(1)</script>', 'x.html', 'lines'],
    ['<svg xmlns="http://www.w3.org/2000/svg"/>', 'x.svg', 'xml'],
    ['GIF89a', 'image', 'media'],
    ['RIFFxxxxWAVE', 'x', 'media'],
    ['\0\0\0 ftypmp42', 'v', 'media'],
  ])
    assert.equal((await sniff(file(body, name))).kind, kind, name);
});

test('old Word and PowerPoint files say what to do with them', async () => {
  const old = Uint8Array.of(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0);
  for (const [name, way] of [
    ['mektup.doc', /Word’de açıp \.docx olarak kaydedin/],
    ['SUNUM.PPT', /PowerPoint’te açıp \.pptx olarak kaydedin/],
  ]) {
    const { file: opened, issue } = await prepare(file(old, name));
    assert.equal(opened, undefined);
    assert.match(issue, way);
  }
  assert.equal((await sniff(file(old, 'liste.xls'))).kind, 'excel');
  assert.equal((await prepare(file(old, 'ileti.msg'))).issue, undefined);
});

test('looking at a file reads 8 KiB at most and may end inside a letter', async () => {
  const head = Buffer.from('a,b\n' + 'c'.repeat(8187) + 'ı');
  let reads = 0;
  const found = await sniff({
    size: 2 ** 36,
    name: 'big.csv',
    slice(start, end) {
      assert.deepEqual([start, end], [0, 8192]);
      reads++;
      return new Blob([head.subarray(start, end)]);
    },
  });
  assert.equal(reads, 1);
  assert.deepEqual(found, { kind: 'table', delimiter: 'auto', encoding: 'utf-8' });
  await assert.rejects(sniff({ size: 1024, name: 'partial', slice: () => new Blob(['abc']) }), /eksik/);
  // A long list may keep its first ş for later. Only then is the file followed up to that letter.
  const plain = 'Kod,Ad\n' + 'K1,Item\n'.repeat(40000);
  for (const [end, encoding] of [[in1254('K2,Şişe\n'), 'windows-1254'], ['K2,Şişe\n', 'utf-8'], ['K2,Item\n', 'utf-8'], [in1254('5 °C – 25 m²'), 'windows-1254']])
    assert.equal((await sniff(file(new Blob([plain, end]), 'uzun.csv'))).encoding, encoding);
  await assert.rejects(sniff(file('A'), AbortSignal.abort()), { name: 'AbortError' });
});

test('UTF-16 and old Turkish text are converted without changing the source', async () => {
  for (const big of [false, true]) {
    const bytes = Buffer.from('\ufeff' + text, 'utf16le');
    const input = file(big ? bytes.swap16() : bytes, 'old.psv');
    const opened = await prepare(input);
    assert.equal(opened.info.encoding, big ? 'utf-16be' : 'utf-16le');
    assert.equal(await opened.file.text(), text);
    assert.equal(opened.file.name, input.name);
    assert.equal(opened.file.lastModified, 0);
  }
  const old = file(Uint8Array.of(0xdd, 0xfe, 0xfd, 0xf0, 0xfd));
  assert.equal(await (await toUtf8(old, 'windows-1254')).text(), 'İşığı');
  // Excel saves CSV like this on Turkish computers: it is recognised without asking.
  const excel = file(Buffer.concat([Buffer.from('Ad;'), Buffer.of(0xde), Buffer.from('ehir\r\n')]), 'liste.csv');
  assert.equal((await sniff(excel)).encoding, 'windows-1254');
  const long = 'a'.repeat(CHUNK / 2 - 1) + '🦉';
  const source = file(Buffer.from(long, 'utf16le'));
  let events = 0;
  const result = await toUtf8(source, 'utf-16le', { progress: () => events++ });
  assert.equal(await result.text(), long);
  assert.equal(events, 2);
  await assert.rejects(toUtf8(source, 'utf-16le', { signal: AbortSignal.abort() }), { name: 'AbortError' });
  await assert.rejects(toUtf8(file(Uint8Array.of(1)), 'utf-16le'), /kodlama/);
});

test('plain lines keep their quotes, their blank lines and their first line', async () => {
  const source = file('Birinci satır\r\n"tek tırnak\r\n\r\nson, satır\n', 'notlar.log');
  const lines = [];
  for await (const { rows } of readTable(source, 'lines', { size: 2 })) lines.push(...rows);
  assert.deepEqual(lines, [['Birinci satır'], ['"tek tırnak'], [''], ['son, satır']]);
  const table = await openTable(await prepare(source));
  assert.equal(table.options.hasHeaders, false);
  assert.equal(table.count, 4);
});

test('the file list holds what the system says about a file and never reads it', () => {
  const list = inventory([file('abc', '=a.TXT', 'text/plain'), { name: 'binary', size: 2 ** 38 }]);
  assert.deepEqual(list[0], ['Dosya adı', 'Uzantı', 'Tür', 'Boyut', 'Değiştirilme (UTC)']);
  assert.deepEqual(list[1], ['=a.TXT', 'txt', 'text/plain', '0,003 KB', '1970-01-01T00:00:00.000Z']);
  assert.deepEqual(list[2], ['binary', '', 'application/octet-stream', '274,878 GB', '']);
  assert.deepEqual([999, 1500, 1234567, 5.5e9].map(sizeText), ['999 bayt', '1,5 KB', '1,2 MB', '5,5 GB']);
});

test('the byte view is exact in every part of it', async () => {
  for (const length of [0, 1, 9, 127, 128, 129, 256, 300, 65539]) {
    const raw = Buffer.alloc(length);
    for (let i = 0; i < length; i++) raw[i] = (i * 119 + 7) & 255;
    const view = hexFile(file(raw, 'any.bin'));
    let expected = 'Konum,Baytlar (HEX)\r\n';
    for (let i = 0; i < length; i += 128)
      expected += `${String(i).padStart(String(length).length, '0')},0x${raw.subarray(i, i + 128).toString('hex').toUpperCase()}\r\n`;
    assert.equal(view.size, expected.length);
    const end = expected.length;
    for (let i = 0; i < end; i += i < 80 ? 1 : 683) {
      const buffer = await view.slice(i, Math.min(end, i + 816)).arrayBuffer();
      assert.equal(Buffer.from(buffer).toString(), expected.slice(i, i + 816));
    }
    assert.equal(Buffer.from(await view.slice(0, end).arrayBuffer()).toString(), expected);
  }
});

test('the last bytes of a huge file are shown without reading the rest', async () => {
  const offset = 2 ** 32;
  const view = hexFile({
    name: 'huge',
    size: offset + 3,
    slice(start, end) {
      assert.deepEqual([start, end], [offset, offset + 3]);
      return new Blob([Uint8Array.of(0, 240, 255)]);
    },
  });
  const end = offset + ',0x00F0FF\r\n';
  assert.equal(Buffer.from(await view.slice(view.size - end.length, view.size).arrayBuffer()).toString(), end);
});

test('the glimpse while opening is small and hides what looks personal', async () => {
  const raw =
    'Ad,Posta,Not,Yetki\nDeniz,a@example.test,' + 'x'.repeat(640) + ',editor\n' + 'a,b,c,d\n'.repeat(CHUNK / 8);
  const seen = [];
  await assert.rejects(
    openTable({ file: file(raw + 'incomplete,record', 'bad.csv') }, { preview: (part) => seen.push(part) }),
    /sütun/,
  );
  assert.equal(seen.length, 1);
  const [{ redacted, width, cells }] = seen;
  assert.equal(redacted, true);
  assert.equal(width, 4);
  assert.equal(cells.length, 4);
  assert.equal(cells[1].length, 3);
  assert.doesNotMatch(JSON.stringify(cells), /example|editor|xxxxxx/);
});
