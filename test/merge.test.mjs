// Several files with the same headers as one table.
import test from 'node:test';
import assert from 'node:assert/strict';
import { alignHeaders, joinFiles, probeHeader } from '../app/engine/merge.js';
import { ALL } from '../app/engine/detect.js';
import { dataRows, openTable, reviseTable, searchTable, sourceRow, subsetTable, wholeView } from '../app/engine/table.js';
import { samplePair } from '../app/ui/sample.js';
import { change, csv, edit, hidden, rows } from './support/engine.mjs';

const entry = (name, text, delimiter) => ({ file: new File([text], name), delimiter });

test('files are joined in order, whatever their separators, marks, line breaks and column orders', async () => {
  const entries = [
    entry('a.csv', '\ufeffAd,Kod,Şehir\r\nÇağrı,001,"a\r\nb"'),
    entry('b.tsv', '\ufeffKod\tAd\tŞehir\n002\tİpek\t=şehir\n003\tÖzge\tİzmir\n', '\t'),
    entry('c.txt', ' Şehir ;Kod;Ad\rAnkara;004;İpek'),
    entry('d.csv', 'Kod,Ad,Şehir'),
  ];
  for (const size of [1, 2, 3, 7, 15, 32, 50, 8192]) {
    const input = joinFiles(entries);
    const table = await openTable(input, { size });
    assert.equal(table.length, 5);
    assert.equal(table.memory, undefined);
    assert.equal(table.protectedCount, 1);
    assert.deepEqual(
      table.sources.map((part) => part.count),
      [1, 2, 1, 0],
    );
    assert.equal(input.sources[1].order, undefined, 'the input stays as it was');
    assert.equal(
      await csv(table),
      '\ufeffAd,Kod,Şehir\r\nÇağrı,001,"a\r\nb"\r\nİpek,002,\'=şehir\r\nÖzge,003,İzmir\r\nİpek,004,Ankara\r\n',
    );
    assert.equal((await sourceRow(table, 2)).source[1], '002');
    const [last] = await rows(table, wholeView(table), 3, 1);
    assert.deepEqual([last.id, last.values], [4, ['İpek', '004', 'Ankara']]);
    const typed = await edit(table, 2, 2, 'ABC');
    assert.equal(typed.protectedCount, 0);
    const masked = await change(typed, { columns: [0, 1], masks: hidden(1), uniqueBy: [0] });
    assert.equal(await csv(masked), '\ufeffAd,Kod\r\nÇağrı,[GİZLİ]\r\nİpek,[GİZLİ]\r\nÖzge,[GİZLİ]\r\n');
  }
});

test('the column with the file names is optional, finds a free name and guards formulas', async () => {
  const entries = [entry('a.csv', 'Ad,Kaynak dosya\nEce,A'), entry('+b.csv', 'Kaynak dosya,Ad\nB,Can')];
  const table = await openTable(joinFiles(entries, true));
  assert.equal(await csv(table), "\ufeffAd,Kaynak dosya,Kaynak dosya 2\r\nEce,A,a.csv\r\nCan,B,'+b.csv\r\n");
  await assert.rejects(change(table, { hasHeaders: false }), /başlık/);
});

test('unclear headers, broken files and a stopped merge never give half a table', async () => {
  const first = entry('a.csv', 'Ad,Kod\nEce,002\n');
  assert.throws(() => joinFiles([first]), /iki dosya/);
  const header = (...names) => probeHeader(new File([names.join(',') + '\n'], 'x.csv'), ',');
  await assert.rejects(header('Ad', ' Ad '), /Yinelenen/);
  await assert.rejects(header('Şehir', 'S\u0327ehir'), /Yinelenen/);
  await assert.rejects(header('Kod', '   '), /Boş/);
  assert.throws(() => alignHeaders(['AD'], ['Ad']), /eksik/);
  assert.throws(() => alignHeaders(['Ad'], ['Ad', 'Kod']), /bulunmayan/);
  for (const text of ['', 'Ad,Soyad\n1,2', 'Ad,Kod,Kod\n1,2,3', 'Ad,Kod\n1,2\n3', 'Ad,Kod\n"abc'])
    await assert.rejects(openTable(joinFiles([first, entry('sorun.csv', text)]), { size: 4 }), /sorun\.csv/);
  const control = new AbortController();
  await assert.rejects(
    openTable(joinFiles([first, first]), { size: 4, signal: control.signal, progress: () => control.abort() }),
    { name: 'AbortError' },
  );
  assert.deepEqual(await probeHeader(first.file, 'auto'), { keys: ['Ad', 'Kod'], delimiter: ',' });
  const custom = new File(['Ad;Kod,Ek\nAda;y,z'], 'dosya.txt');
  await assert.rejects(probeHeader(custom, 'auto'), /anlaşılamadı/);
  assert.deepEqual(await probeHeader(custom, ';'), { keys: ['Ad', 'Kod,Ek'], delimiter: ';' });
});

test('a first line such as sep=; decides the separator, also in a merge', async () => {
  const entries = [entry('a.csv', 'sep=;\r\nAd;Not\r\nEce;a,b\r\n'), entry('b.csv', 'Not,Ad\nc;d,Can\n')];
  for (const size of [3, 8192]) {
    const table = await openTable(joinFiles(entries), { size });
    assert.equal(await csv(table, { delimiter: '\t', byteOrderMark: false }), 'Ad\tNot\r\nEce\ta,b\r\nCan\tc;d\r\n');
  }
  const single = await openTable({ file: new File(['sep=;\nAd;Not\nEce;a,b\n'], 'a.csv') });
  assert.equal(dataRows(single), 1);
  assert.equal(single.delimiter, ';');
});

test('the two sample files show every step of the guide', async () => {
  const table = await openTable(joinFiles(samplePair().map((file) => ({ file }))), { size: 23 });
  assert.equal(table.length, 11);
  assert.equal(table.pendingCount, 7);
  assert.equal(table.audit.blank, 1);
  assert.equal(table.audit.spaces, 1);
  const clean = await reviseTable({
    table,
    options: { ...table.options, dropEmpty: true, personal: ALL, trim: true, uniqueBy: [0] },
  });
  assert.equal(dataRows(clean), 8);
  assert.equal(clean.pendingCount, 0);
  const view = await searchTable({ table: clean, query: 'izmir', exact: true, column: 1 });
  assert.equal(
    await csv(subsetTable(clean, view)),
    [
      '\ufeffKod,Şehir,Etiket,İletişim,Not',
      'A01,İzmir,Web,[GİZLİ],Teklif',
      'A03,İzmir,Bayi,[GİZLİ],İade',
      'B02,İzmir,Mağaza,[GİZLİ],Görüşme',
      '',
    ].join('\r\n'),
  );
});
