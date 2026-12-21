import assert from 'node:assert/strict';
import test from 'node:test';
import { headerKeys, headerOrder, mergeInput, probeSource } from '../studio/merge.js';
import {
  openTable,
  readPage,
  unsearched,
  reviseTable,
  originalCell,
  searchTable,
  matchingTable,
} from '../studio/table.js';
import { mergeExamples } from '../studio/sample.js';
import { exportBlob } from '../studio/compute.js';

const entry = (name, text, delimiter) => ({ file: new File([text], name), delimiter });
const csv = async (table) => Buffer.from(await (await exportBlob(table, {})).arrayBuffer()).toString();

test('merges UTF-8 sources in order with different separators, BOMs, quoted newlines and reordered headers', async () => {
  const entries = [
    entry('a.csv', '\ufeffAd,Kod,Şehir\r\nÇağrı,001,"a\r\nb"'),
    entry('b.tsv', '\ufeffKod\tAd\tŞehir\n002\tİpek\t=şehir\n003\tÖzge\tİzmir\n', '\t'),
    entry('c.txt', ' Şehir ;Kod;Ad\rAnkara;004;İpek'),
    entry('d.csv', 'Kod,Ad,Şehir'),
  ];
  for (const size of [1, 2, 3, 7, 15, 32, 50, 8192]) {
    const input = mergeInput(entries);
    const model = await openTable(input, { size });
    assert.equal(model.length, 5);
    assert.equal(model.memory, undefined);
    assert.equal(model.protectedCount, 1);
    assert.deepEqual(
      model.sources.map((part) => part.count),
      [1, 2, 1, 0],
    );
    assert.equal(input.sources[1].order, undefined);
    assert.equal(
      await csv(model),
      '\ufeffAd,Kod,Şehir\r\nÇağrı,001,"a\r\nb"\r\nİpek,002,\'=şehir\r\nÖzge,003,İzmir\r\nİpek,004,Ankara\r\n',
    );
    assert.equal(await originalCell(model, 2, 1), '002');
    assert.deepEqual(await readPage(model, unsearched(model), 3, 1), [
      { id: 4, values: ['İpek', '004', 'Ankara'] },
    ]);
    const revised = await reviseTable({ table: model, change: { id: 2, column: 2, value: 'ABC' } });
    assert.equal(revised.protectedCount, 0);
    assert.equal(await originalCell(revised, 2, 2), 'ABC');
    const unique = await reviseTable({
      table: revised,
      options: { ...revised.options, columns: [0, 1], masked: new Set([1]), unique: true },
    });
    assert.equal(await csv(unique), '\ufeffAd,Kod\r\nÇağrı,[GİZLİ]\r\nİpek,[GİZLİ]\r\nÖzge,[GİZLİ]\r\n');
  }
});

test('provenance is opt-in, handles conflicting names and protects formula prefixes in filenames', async () => {
  const entries = [entry('a.csv', 'Ad,Kaynak dosya\nEce,A'), entry('+b.csv', 'Kaynak dosya,Ad\nB,Can')];
  const model = await openTable(mergeInput(entries, true));
  assert.equal(await csv(model), "\ufeffAd,Kaynak dosya,Kaynak dosya 2\r\nEce,A,a.csv\r\nCan,B,'+b.csv\r\n");
  await assert.rejects(
    reviseTable({ table: model, options: { ...model.options, hasHeaders: false } }),
    /başlık/,
  );
});

test('ambiguous schemas, malformed later records and cancelled merges never produce a partial model', async () => {
  const first = entry('a.csv', 'Ad,Kod\nEce,002\n');
  assert.throws(() => mergeInput([first]), /iki dosya/);
  assert.throws(() => headerKeys(['Ad', ' Ad ']), /Yinelenen/);
  assert.throws(() => headerKeys(['Şehir', 'S\u0327ehir']), /Yinelenen/);
  assert.throws(() => headerKeys(['Kod', '   ']), /Boş/);
  assert.throws(() => headerOrder(['AD'], ['Ad']), /eksik/);
  assert.throws(() => headerOrder(['Ad'], ['Ad', 'Kod']), /bulunmayan/);
  for (const data of ['', 'Ad,Soyad\n1,2', 'Ad,Kod,Kod\n1,2,3', 'Ad,Kod\n1,2\n3', 'Ad,Kod\n"abc']) {
    await assert.rejects(openTable(mergeInput([first, entry('sorun.csv', data)]), { size: 4 }), /sorun\.csv/);
  }
  const controller = new AbortController();
  await assert.rejects(
    openTable(mergeInput([first, first]), {
      size: 4,
      signal: controller.signal,
      progress: () => controller.abort(),
    }),
    { name: 'AbortError' },
  );
  const probe = await probeSource(first.file, 'auto');
  assert.deepEqual(probe, { keys: ['Ad', 'Kod'], delimiter: ',' });
  const custom = entry('dosya.txt', 'Ad;Kod,Ek\nAda;y,z', ';');
  await assert.rejects(probeSource(custom.file, 'auto'), /Birden fazla/);
  assert.deepEqual(await probeSource(custom.file, custom.delimiter), {
    keys: ['Ad', 'Kod,Ek'],
    delimiter: ';',
  });
});

test('the built-in merge example demonstrates the documented steps with one copy of each city record', async () => {
  const entries = mergeExamples().map((file) => ({ file }));
  const table = await openTable(mergeInput(entries), { size: 23 });
  assert.equal(table.length, 11);
  assert.equal(table.pendingCount, 7);
  assert.equal(table.audit.blank, 1);
  assert.equal(table.audit.spaces, 1);
  const clean = await reviseTable({
    table,
    options: { ...table.options, dropEmpty: true, personal: 15, trim: true, unique: true },
  });
  assert.equal(clean.count, 9);
  assert.equal(clean.pendingCount, 0);
  const result = await searchTable({ table: clean, query: 'izmir', exact: true, column: 1 });
  assert.equal(
    await csv(matchingTable(clean, result)),
    [
      '\ufeffKod,Şehir,Etiket,İletişim,Not',
      'A01,İzmir,Web,[GİZLİ],Teklif',
      'A03,İzmir,Bayi,[GİZLİ],İade',
      'B02,İzmir,Mağaza,[GİZLİ],Görüşme',
      '',
    ].join('\r\n'),
  );
});
