// The table engine on its own: reading, cleaning, masking, searching and writing, in one piece and in tiny blocks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { formatCsv as libraryCsv } from '../dist/format.js';
import { CHUNK, decodeUtf8, detectDelimiter, formatCsv, isRisky, parseRows, readBlock, readTable } from '../app/engine/csv.js';
import { ALL, EMAIL, IBAN, IDENTITY, PHONE, detect } from '../app/engine/detect.js';
import { applyRecipe, createRecipe, readRecipe } from '../app/engine/recipe.js';
import { controlReport } from '../app/engine/report.js';
import {
  countHits,
  csvChunks,
  csvSections,
  dataRows,
  findRepeats,
  hasBit,
  openTable,
  outputRows,
  reviseTable,
  rowsOfBlock,
  searchTable,
  sourceRow,
  subsetTable,
  wholeView,
} from '../app/engine/table.js';
import { change, csv, edit, hidden, ids, rows } from './support/engine.mjs';

const parse = (text, delimiter = 'auto') => parseRows(text.replace(/^\ufeff/, ''), detectDelimiter(text, delimiter));
const cell = async (table, id, column) => {
  const { source, edit: typed } = await sourceRow(table, id);
  return typed?.get(column) ?? source[column];
};

test('the app and the library guard the same formulas; the app leaves plain negative numbers alone', () => {
  for (const value of ['  =1', '\u200b+1', '\ufeff－a', '\u2066＝1', '\u00a0＠test', '\n1', '  \ttext', '-1+2', '-A1', '-']) {
    assert.ok(isRisky(value), JSON.stringify(value));
    assert.equal(formatCsv([[value]]), libraryCsv([[value]]));
    assert.deepEqual(parse(formatCsv([[value]]), ','), [["'" + value]]);
  }
  for (const value of [' abc', '12-4', "'+1", '', 'a=b']) assert.equal(isRisky(value), false, value);
  for (const value of ['-5', '-1.250,75', '- 3', '-%4,8', '-12 TL', '-₺12']) assert.equal(isRisky(value), false, value);
  assert.throws(() => formatCsv([['a', 'b']], { delimiter: '|' }), RangeError);
});

test('line breaks, quotes, other alphabets and empty cells survive with every separator', () => {
  const data = [
    ['Ad', 'Not', 'Tutar', 'Son'],
    ['Çağrı 🌐', 'a,b;\t"test"\r\nx', '005,5', ''],
    ['', '', '', ''],
  ];
  for (const delimiter of [',', ';', '\t']) {
    const text = formatCsv(data, { delimiter });
    assert.deepEqual(parse(text), data);
    assert.deepEqual(parse(text, delimiter), data);
    assert.deepEqual(parse(`a${delimiter}b\r1${delimiter}`), [
      ['a', 'b'],
      ['1', ''],
    ]);
  }
});

test('separators are found, chosen by hand or refused when unclear; broken text is refused', () => {
  assert.deepEqual(parse('a\tb\n1\t1,1\n'), [
    ['a', 'b'],
    ['1', '1,1'],
  ]);
  assert.deepEqual(parse('a,b;c\nx,y;z', ';'), [
    ['a,b', 'c'],
    ['x,y', 'z'],
  ]);
  assert.throws(() => parse('a,b;c\nx,y;z'), /anlaşılamadı/);
  for (const bad of ['a,"b', 'a,b\n1', 'a"b', '"a"xx']) assert.throws(() => parse(bad), bad);
  assert.throws(() => decodeUtf8(new Uint8Array([255])), /UTF-8/);
});

test('long cells, wide rows and many rows are read whole', () => {
  const long = 'a'.repeat(6 * 1024 * 1024);
  assert.equal(parse(long)[0][0].length, long.length);
  assert.equal(parse(','.repeat(400))[0].length, 401);
  assert.equal(parse('a,b,c,d,e,f\n'.repeat(60000)).length, 60000);
});

test('split characters, line breaks and quotes survive every small block size', async () => {
  const text = '\ufeffAd,Not\r\nŞehir 🧭,"a\r\nb""c"\r\n\ufeffa,2\ra,""\n,\n,';
  const expected = parse(text);
  const file = new Blob([text]);
  for (let size = 1; size <= file.size; size++) {
    const restored = [];
    let at = 0;
    for await (const block of readTable(file, 'auto', { size })) {
      assert.equal(block.start, at);
      assert.equal(block.first, restored.length);
      at = block.end;
      assert.deepEqual(await readBlock(file, block, block.delimiter, 2), block.rows);
      restored.push(...block.rows);
    }
    assert.equal(at, file.size);
    assert.deepEqual(restored, expected, 'block size ' + size);
  }
});

test('a mistake after valid blocks is reported with its row number', async () => {
  const read = async (parts) => {
    for await (const _ of readTable(new Blob([parts]), ',', { size: 4 }));
  };
  await assert.rejects(read('a,b\n1,2\n3'), /3\. satırda 1 sütun/);
  await assert.rejects(read('a,b\n1,2\n3,"hi'), /3\. satırda açılan tırnak kapanmamış/);
  await assert.rejects(read('a,b\n1,2\n3,\0'), /düz metin değil/);
  await assert.rejects(read('  \r\n \n  '), /Veri bulunamadı/);
  await assert.rejects(read(new Uint8Array([97, 44, 98, 10, 255])), /UTF-8/);
});

test('personal data is found inside longer text, and look-alikes are left alone', () => {
  assert.equal(detect('Bize yazın ali+deneme@örnek.test.'), EMAIL);
  for (const phone of ['+90 (555) 111 22 33', '(0212) 123 45 67', 'Telefon 05001234567.', '0090-533-222-33-44', '500.123.33.44'])
    assert.equal(detect(phone), PHONE, phone);
  for (const iban of ['TR00 0000 0000 0000 0000 0000 00', 'tr000000000000000000000000', 'Ödeme TR45 0000 0000 000A BCDE 1234 56.'])
    assert.equal(detect(iban), IBAN, iban);
  assert.equal(detect('Numara 12345678901'), IDENTITY);
  assert.equal(detect('test@site.example / 0500 111 22 33'), EMAIL | PHONE);
  for (const value of ['=TOPLA(C2:C5)', '@sosyal', '123', '2026-12-21', '%4,8', 'hi@localhost', '123456789012345', '@foo.example'])
    assert.equal(detect(value), 0, value);
});

test('very long values are checked quickly', () => {
  const started = performance.now();
  for (const value of ['a'.repeat(1e6) + '@', '1'.repeat(1e6), 'a@'.repeat(5e5), '1 '.repeat(5e5), 'tr' + '0 '.repeat(5e5)]) detect(value);
  assert.ok(performance.now() - started < 3000);
});

const sample = [
  'Müşteri kodu,Not,Şehir',
  ' A ,Ece@örnek.test, İzmir ',
  'A,ayşe@test.example,İzmir',
  ' ,  ,',
  'B,0 (212) 123 45 67 • test@domain.org,İSTANBUL',
  'C,  =2,Ankara',
  'D,   ,  Giresun',
].join('\r\n');
for (const [name, run] of [
  ['in one piece', {}],
  ['in blocks of 8 bytes', { size: 8 }],
]) {
  test(name + ': cleaning, masking and editing agree everywhere and can be taken back', async () => {
    const table = await openTable({ file: new Blob([sample]) }, run);
    assert.equal(!!table.memory, !run.size);
    assert.equal(table.audit.blank, 1);
    assert.equal(table.audit.spaces, 7);
    assert.equal(countHits(table.audit, EMAIL), 3);
    assert.equal(countHits(table.audit, PHONE), 1);
    assert.equal(countHits(table.audit, EMAIL | PHONE), 3);
    const cleaned = await change(table, { trim: true, dropEmpty: true, personal: EMAIL });
    assert.equal(dataRows(cleaned), 5);
    // The cell with a phone number and an e-mail address goes as a whole, so nothing is left open.
    assert.equal(cleaned.pendingCount, 0);
    assert.equal(
      await csv(cleaned),
      "\ufeffMüşteri kodu,Not,Şehir\r\nA,[GİZLİ],İzmir\r\nA,[GİZLİ],İzmir\r\nB,[GİZLİ],İSTANBUL\r\nC,'=2,Ankara\r\nD,,Giresun\r\n",
    );
    assert.deepEqual(cleaned.report, [{ id: 5, column: 1, value: '=2' }]);
    assert.equal((await searchTable({ table: cleaned, query: 'örnek' })).total, 0);
    assert.deepEqual(await ids(cleaned), [1, 2, 4, 5, 6]);
    const shown = await rows(cleaned);
    assert.deepEqual(shown[2].locked, new Set([1]));
    assert.deepEqual(shown[3].locked, new Set());
    const typed = await edit(cleaned, 6, 1, 'eve@test.example');
    assert.equal(countHits(typed.audit, EMAIL), 4);
    assert.doesNotMatch(await csv(typed), /@/);
    const covered = await change(typed, { masks: hidden(1) });
    assert.equal(covered.pendingCount, 0);
    assert.equal(covered.protectedCount, 0);
    assert.equal(await csv(await change(cleaned, table.options)), await csv(table));
  });

  test(name + ': search results leave with one header, all matches, the masks and nothing else', async () => {
    const table = await change(await openTable({ file: new Blob([sample]) }, run), { trim: true, personal: EMAIL });
    const view = await searchTable({ table, column: 2, query: 'izmir', exact: true });
    const options = { delimiter: ';', byteOrderMark: false };
    assert.equal(await csv(subsetTable(table, view), options), 'Müşteri kodu;Not;Şehir\r\nA;[GİZLİ];İzmir\r\nA;[GİZLİ];İzmir\r\n');
    assert.deepEqual(await ids(table, view), [1, 2]);
    assert.equal((await searchTable({ table, column: 0, query: 'izmir' })).total, 0);
    assert.equal((await searchTable({ table, exact: true, query: 'iz' })).total, 0);
    assert.equal((await searchTable({ table, query: 'iz' })).total, 3);
    assert.equal(
      await csv(subsetTable(table, wholeView(table, { onlyGuarded: true }))),
      "\ufeffMüşteri kodu,Not,Şehir\r\nC,'=2,Ankara\r\n",
    );
    assert.throws(() => subsetTable(table, null), /sonucu/);
    assert.throws(() => subsetTable(table, { parts: [], total: 0 }), /sonucu/);
    await assert.rejects(searchTable({ table, column: 12, query: 'A' }), /sütun/);
  });
}

test('blank rows at the start leave one byte order mark and the first real row', async () => {
  const file = new Blob([',\n , \n,\n=one,A\n@two,B\n@three,C\n']);
  const table = await change(await openTable({ file }, { size: 2 }), { dropEmpty: true, hasHeaders: false });
  const expected = "\ufeff'=one,A\r\n'@two,B\r\n'@three,C\r\n";
  assert.equal(await csv(table), expected);
  let parts = '';
  for (const { from, to } of csvSections(table)) for await (const part of csvChunks(table, {}, { from, to })) parts += part;
  assert.equal(parts, expected);
  const view = await searchTable({ table, query: '@', onlyGuarded: true });
  assert.equal(await csv(subsetTable(table, view)), "\ufeff'@two,B\r\n'@three,C\r\n");
  const onlyBlank = await openTable({ data: [['A', 'B'], [' ', ''], ['', ' ']] });
  assert.equal(await csv(await change(onlyBlank, { dropEmpty: true })), '\ufeffA,B\r\n');
  await assert.rejects(change(onlyBlank, { removed: new Set([1, 2]) }), /hiç satır kalmıyor/);
  const blank = await openTable({ data: [[' ', ''], ['', ' ']] });
  await assert.rejects(change(blank, { dropEmpty: true, hasHeaders: false }), /hiç satır kalmıyor/);
});

test('a first row that is no header is masked like the others', async () => {
  const base = await openTable({ file: new Blob(['a@example.test\n   \nvalue\n']) }, { size: 2 });
  assert.deepEqual([base.options.hasHeaders, base.startsWithData, base.pendingCount], [false, true, 1]);
  const headed = await change(base, { hasHeaders: true });
  assert.deepEqual([headed.pendingCount, headed.openHeadings, wholeView(headed, { onlyOpen: true }).total], [1, [0], 0]);
  const masked = await change(headed, { masks: hidden(0), dropEmpty: true });
  assert.equal(await csv(masked), '\ufeff[GİZLİ]\r\n[GİZLİ]\r\n');
  assert.deepEqual([masked.pendingCount, masked.labels[0]], [0, '[GİZLİ]']);
  const plain = await change(base, { hasHeaders: false, personal: EMAIL, trim: true, dropEmpty: true });
  assert.equal(await csv(plain), '\ufeff[GİZLİ]\r\nvalue\r\n');
});

test('repeats are compared as they are, not as their masks', async () => {
  const file = new Blob(['Ad,Özel,Not\nİPEK,sır,=test\nErkan,başka,ok\nİPEK,özel,=test\nİPEK,özel,=test\n']);
  for (const run of [{}, { size: 10 }]) {
    const table = await change(await openTable({ file }, run), { unique: true, masks: hidden(1) });
    assert.deepEqual(await ids(table), [1, 2, 3]);
    assert.equal(table.protectedCount, 2);
    assert.equal((await searchTable({ table, query: 'sır' })).total, 0);
    assert.equal((await searchTable({ table, query: 'GİZLİ' })).total, 3);
    const guarded = await searchTable({ table, query: 'ipek', onlyGuarded: true });
    assert.deepEqual(
      (await rows(table, guarded)).map(({ id, values }) => [id, ...values]),
      [
        [1, 'İPEK', '[GİZLİ]', '=test'],
        [3, 'İPEK', '[GİZLİ]', '=test'],
      ],
    );
    const typed = await edit(table, 3, 2, 'ok');
    assert.deepEqual(await ids(typed), [1, 2, 3, 4]);
    // Only the chosen columns count when the person names them.
    const byName = await change(table, { unique: false, uniqueBy: [0] });
    assert.deepEqual(await ids(byName), [1, 2]);
  }
});

test('an edit can end or create a repeat, even of the header', async () => {
  let table = await openTable({ file: new Blob(['Kod,Ad\nKod,Ad\n2,A\n2,B\n2,A\n']) }, { size: 3 });
  table = await change(table, { unique: true });
  assert.deepEqual(await ids(table), [1, 2, 3]);
  table = await edit(table, 2, 1, 'B');
  assert.deepEqual(await ids(table), [1, 2, 4]);
  table = await edit(table, 2, 1, undefined);
  assert.deepEqual(await ids(table), [1, 2, 3]);
});

test('repeats are found exactly even when hardly any of them fit into memory at once', async () => {
  const data = [['Ad', 'Müşteri', 'Not']];
  for (let i = 0; i < 100; i++) data.push([`Satır ${(i * 17) % 21}`, 'x', i % 3 ? '"' : '=ok']);
  const table = await openTable({ data });
  const [repeats] = await findRepeats(table, () => data, {}, 1);
  const seen = new Set();
  for (const [i, row] of data.entries()) {
    if (!i) continue;
    const key = JSON.stringify(row);
    assert.equal(hasBit(repeats, i), seen.has(key));
    seen.add(key);
  }
});

test('only visible personal data counts as open; the report holds counts and nothing else', async () => {
  const file = new File(
    ['kod-test,other-field\nA,a@example.test\nA,a@example.test\n , \nB,05000000000\nC,12345678901\nD,=hidden\n'],
    'private-file.csv',
  );
  for (const size of [14, 8192]) {
    const base = await openTable({ file }, { size });
    assert.equal(base.pendingCount, 4);
    const table = await change(base, { unique: true, personal: PHONE, dropEmpty: true });
    assert.equal(table.pendingCount, 2);
    const open = wholeView(table, { onlyOpen: true });
    assert.equal(open.total, 2);
    assert.deepEqual(await ids(table, open), [1, 5]);
    assert.equal(await csv(subsetTable(table, open)), '\ufeffkod-test,other-field\r\nA,a@example.test\r\nC,12345678901\r\n');
    assert.equal((await searchTable({ table, onlyOpen: true, query: 'hidden' })).total, 0);
    assert.equal((await searchTable({ table, onlyOpen: true, query: 'a', column: 0, exact: true })).total, 1);
    const report = controlReport(table);
    assert.doesNotMatch(JSON.stringify(report), /hidden|private-file|other-field|example|kod-test|12345678901|05000000000/);
    assert.ok(report.some(([group, name, value]) => group === 'Çıktı' && name === 'Veri satırı' && value === 4));
    assert.ok(report.some(([, name, value]) => name === 'Çıkarılan satır' && value === 2));
    const masked = await change(table, { personal: ALL });
    assert.equal(masked.pendingCount, 0);
    assert.equal(wholeView(masked, { onlyOpen: true }).total, 0);
    const typed = await edit(masked, 6, 1, 'e@example.net');
    assert.equal(typed.protectedCount + typed.pendingCount, 0);
    assert.doesNotMatch(await csv(typed), /example/);
  }
});

test('a large file is read by range; the download equals its sections', async () => {
  const row = 'İzmir,"kıyı, kent","birinci\r\nikinci",001,' + 'A'.repeat(65) + '\r\n';
  const last = 'Çağrı,"a""b",+risk,002,son';
  const head = 'Şehir,Not,Kayıt,Kod,Etiket\r\n';
  const source = new Blob([head, row.repeat(60000), last]);
  assert.ok(source.size > 5 * 1024 ** 2);
  const reads = [];
  // A bare object cannot be read in full by accident.
  const file = {
    size: source.size,
    slice(start, end) {
      reads.push([start, end]);
      return source.slice(start, end);
    },
  };
  const progress = [];
  const table = await openTable({ file }, { progress: (done, total) => progress.push(done / total) });
  assert.equal(table.memory, undefined);
  assert.ok(reads.length > 20 && reads.every(([from, to]) => to - from <= CHUNK));
  assert.equal(progress.at(-1), 1);
  assert.equal(table.count, 60002);
  assert.equal(table.width, 5);
  assert.equal(table.protectedCount, 1);
  assert.deepEqual(table.report, [{ id: 60001, column: 2, value: '+risk' }]);
  reads.length = 0;
  const end = ['Çağrı', 'a"b', '+risk', '002', 'son'];
  const [found] = await rows(table, wholeView(table), 60000, 8);
  assert.deepEqual([found.id, found.values], [60001, end]);
  assert.equal(reads.length, 1);
  assert.ok(reads[0][0] > source.size - 2 * CHUNK);
  assert.deepEqual((await rows(table, wholeView(table, { onlyGuarded: true })))[0].values, end);
  assert.equal(reads.length, 1);
  const sections = csvSections(table);
  assert.ok(sections.length > 1);
  let joined = '';
  for (const { from, to } of sections) for await (const part of csvChunks(table, {}, { from, to })) joined += part;
  const expected = '\ufeff' + head + row.repeat(60000) + 'Çağrı,"a""b",\'+risk,002,son\r\n';
  assert.ok(joined === expected);
  assert.ok((await csv(table)) === expected);
  const typed = await edit(table, 60001, 2, 'OK');
  assert.equal(typed.protectedCount, 0);
  assert.equal(typed.blocks[0], table.blocks[0]);
  assert.equal(await cell(typed, 60001, 2), 'OK');
  assert.equal(await cell(table, 60001, 2), '+risk');
  const undone = await edit(typed, 60001, 2, undefined);
  assert.equal(undone.protectedCount, 1);
  assert.equal(undone.edits.size, 0);
});

test('one cell can span many blocks', async () => {
  const field = 'm'.repeat(6 * 1024 ** 2) + '💎\r\n"test"';
  const table = await openTable({ file: new Blob([`A,B\n001,"${field.replaceAll('"', '""')}"\n002,=son`]) });
  assert.ok((await cell(table, 1, 1)) === field);
  const expected = libraryCsv([['A', 'B'], ['001', field], ['002', '=son']], { delimiter: '\t' });
  assert.ok((await csv(table, { delimiter: '\t' })) === expected);
});

test('wide tables keep their last column and its zeros', async () => {
  const head = Array.from({ length: 600 }, (_, i) => 'Başlık ' + i);
  const body = head.map((_, i) => (i === 599 ? '=son' : '000'));
  const table = await openTable({ file: new Blob([head.join('\t') + '\r\n' + body.join('\t')]) });
  assert.equal(table.width, 600);
  assert.equal(table.report[0].column, 599);
  assert.equal(await csv(await change(table, { columns: [0, 599] })), "\ufeffBaşlık 0,Başlık 599\r\n000,'=son\r\n");
});

test('stopping any job leaves the previous table as it was', async () => {
  const file = new Blob(['A,B\n1,first\n2,second\n3,third\n']);
  const table = await openTable({ file }, { size: 5 });
  const saved = await csv(table);
  for (const start of [
    (run) => openTable({ file }, run),
    (run) => searchTable({ table, query: 'third' }, run),
    (run) => change(table, { unique: true }, run),
    async (run) => {
      for await (const _ of outputRows(table, run));
    },
  ]) {
    const control = new AbortController();
    await assert.rejects(start({ size: 5, signal: control.signal, progress: () => control.abort() }), { name: 'AbortError' });
  }
  assert.equal(await csv(table), saved);
});

test('an unclosed quote is reported without reading the rest again and again', async () => {
  const bytes = new Blob(['Ad,Not\r\n1,"bozuk', 'a'.repeat(30 * CHUNK)]);
  let read = 0;
  const file = {
    size: bytes.size,
    slice(from, to) {
      read += to - from;
      return bytes.slice(from, to);
    },
  };
  await assert.rejects(openTable({ file }), /2\. satırda açılan tırnak kapanmamış/);
  assert.ok(read <= bytes.size + CHUNK);
});

test('a source that changed or was read short never becomes a table or a file', async () => {
  const input = new Blob(['A,B\n1,2\n3,4\n']);
  let short = true;
  const file = {
    size: input.size,
    slice: (from, to) => input.slice(from, short && to === input.size ? to - 1 : to),
  };
  await assert.rejects(openTable({ file }, { size: 4 }), { name: 'NotReadableError' });
  short = false;
  const table = await openTable({ file }, { size: 4 });
  short = true;
  await assert.rejects(csv(table), { name: 'NotReadableError' });
  short = false;
  assert.equal(await csv(table), '\ufeffA,B\r\n1,2\r\n3,4\r\n');
});

test('masks, chosen columns and the original rows do not touch each other', async () => {
  const data = [
    ['ID', 'Note', 'Email'],
    ['001', '@sales', '=private'],
    ['001', '@sales', 'name@example.org'],
    ['002', 'ok', ''],
  ];
  const before = structuredClone(data);
  const table = await reviseTable({
    table: await openTable({ data }),
    options: { ...(await openTable({ data })).options, masks: hidden(2) },
  });
  assert.equal(await csv(table, { byteOrderMark: false }), "ID,Note,Email\r\n001,'@sales,[GİZLİ]\r\n001,'@sales,[GİZLİ]\r\n002,ok,\r\n");
  assert.equal(table.protectedCount, 2);
  assert.deepEqual(data, before);
  assert.deepEqual(await rowsOfBlock(table, table.blocks[0]), before);
  const plain = await change(table, { columns: [2], hasHeaders: false });
  assert.equal(await csv(plain, { byteOrderMark: false }), '[GİZLİ]\r\n[GİZLİ]\r\n[GİZLİ]\r\n\r\n');
  assert.equal(plain.protectedCount, 0);
});

const GAPS = 'Kod,Şehir,Tutar,Tarih\nK1,İzmir,100,01.11.2025\nK2,İzmir,3000,05.12.2025\nK3,Ankara,50,07.12.2025\nK4,,75,09.12.2025\nK5,İzmir,,11.12.2025\nK6,İzmir,belli değil,\nK7,Bursa,900,12.12.2025\nK8,Van,1200,14.12.2025\nK9,Van,8,15.12.2025\n';
test('rows leave only when every condition of a group surely holds, with every operator', async () => {
  const table = await openTable({ file: new Blob([GAPS]) });
  const gone = async (...all) => {
    const left = await ids(await change(table, { filters: [{ op: 'not', all }] }));
    return [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((id) => !left.includes(id));
  };
  const izmir = { column: 1, op: 'in', values: ['İzmir'] };
  assert.deepEqual(await gone(izmir, { column: 2, op: 'lt', value: 1000 }), [1]);
  // The opposite of one condition, for each operator: gaps and unreadable cells stay where they are.
  for (const [condition, wanted] of [
    [izmir, [1, 2, 5, 6]],
    [{ column: 1, op: 'out', values: ['İzmir'] }, [3, 7, 8, 9]],
    [{ column: 1, op: 'contains', value: 'a' }, [3, 7, 8, 9]],
    [{ column: 1, op: 'excludes', value: 'a' }, [1, 2, 5, 6]],
    [{ column: 1, op: 'starts', value: 'b' }, [7]],
    [{ column: 1, op: 'ends', value: 'n' }, [8, 9]],
    [{ column: 1, op: 'empty' }, [4]],
    [{ column: 1, op: 'filled' }, [1, 2, 3, 5, 6, 7, 8, 9]],
    [{ column: 2, op: 'gt', value: 100 }, [2, 7, 8]],
    [{ column: 2, op: 'gte', value: 100 }, [1, 2, 7, 8]],
    [{ column: 2, op: 'lt', value: 100 }, [3, 4, 9]],
    [{ column: 2, op: 'lte', value: 100 }, [1, 3, 4, 9]],
    [{ column: 2, op: 'between', value: 60, to: 900 }, [1, 4, 7]],
    [{ column: 2, op: 'in', values: [100] }, [1]],
    [{ column: 2, op: 'out', values: [100] }, [2, 3, 4, 7, 8, 9]],
    [{ column: 3, op: 'between', value: '2025-12-01', to: '2025-12-10' }, [2, 3, 4]],
    [{ op: 'not', all: [{ column: 3, op: 'gte', value: '2025-12-01' }] }, [1]],
  ])
    assert.deepEqual(await gone(condition), wanted, JSON.stringify(condition));
  await assert.rejects(change(table, { filters: [{ op: 'not', all: [] }] }), /Bilinmeyen koşul/);
});

test('a recipe keeps grouped conditions whole, and names every rule whose column is missing', async () => {
  const table = await openTable({ file: new Blob([GAPS]) });
  const rule = { op: 'not', all: [{ column: 1, op: 'in', values: ['İzmir'] }, { column: 2, op: 'lt', value: 1000 }] };
  const own = await change(table, { filters: [rule], uniqueBy: [1, 2], sort: { column: 2, descending: true }, replace: [{ find: 'Van', to: 'VAN', column: 1 }] });
  const recipe = readRecipe(JSON.stringify(createRecipe({ table: own, original: table.labels, name: 'Aylık' })));
  assert.equal(recipe.version, 2);
  const again = applyRecipe(table, recipe, table.labels);
  assert.deepEqual(again.options.filters, [rule]);
  assert.deepEqual(again.skipped, []);
  // A simple recipe can still be read by a Nihandar that knows nothing of groups.
  assert.equal(createRecipe({ table, original: table.labels, name: 'Sade' }).version, 1);

  const other = await openTable({ file: new Blob([GAPS.replace('Şehir', 'İl')]) });
  const fitted = applyRecipe(other, recipe, other.labels);
  assert.deepEqual(fitted.options.filters, [], 'half a group would delete other rows');
  assert.deepEqual(fitted.skipped.map((own) => Object.keys(own)[0]), ['uniqueBy', 'filter', 'replace']);
  assert.deepEqual(fitted.missing, ['Şehir']);
  // Once the heading is what the recipe expects, all of it applies.
  const named = await edit(other, 0, 1, 'Şehir');
  const whole = applyRecipe(named, recipe, other.labels);
  assert.deepEqual([whole.options.filters, whole.skipped, whole.extra], [[rule], [], []]);
  assert.throws(() => readRecipe({ ...recipe, filters: [{ op: 'not', all: [] }] }));
  // Rows that were taken out by hand are no matter of a recipe, which could only bring them back.
  const without = await change(table, { removed: new Set([2, 5]) });
  assert.deepEqual([...applyRecipe(without, recipe, table.labels).options.removed], [2, 5]);
});

test('text with a sign that patterns know is replaced as it stands', async () => {
  const table = await openTable({ file: new Blob(['Kod,Not\nS-1,a.b*c\nS-2,(z)/[1]-{2}\n']) });
  const next = await change(table, { replace: [{ find: 'S-', to: '', column: 0 }, { find: '/[1]-{2}', to: '!', column: 1 }] });
  assert.deepEqual((await rows(next)).map(({ values }) => values), [
    ['1', 'a.b*c'],
    ['2', '(z)!'],
  ]);
});
