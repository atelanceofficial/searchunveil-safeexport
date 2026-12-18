import test from 'node:test';
import assert from 'node:assert/strict';
import { formatCsv } from '../dist/format.js';
import { READ_SIZE } from '../studio/import.js';
import { exportBlob, writeCsv } from '../studio/compute.js';
import {
  openTable,
  reviseTable,
  searchTable,
  originalCell,
  readPage,
  unsearched,
  sections,
  sectionCsv,
  memorySection,
  csvChunks,
} from '../studio/table.js';

const outputText = async (blob) => Buffer.from(await blob.arrayBuffer()).toString();
const inspect = (table, limit = 20) => readPage(table, unsearched(table), 0, limit);

test('large rectangular data is read by range, and the full download matches its sections', async () => {
  const row = 'İzmir,"kıyı, kent","birinci\r\nikinci",001,' + 'A'.repeat(65) + '\r\n';
  const last = 'Çağrı,"a""b",+risk,002,son';
  const head = 'Şehir,Not,Kayıt,Kod,Etiket\r\n';
  const source = new Blob([head, row.repeat(60_000), last]);
  assert.ok(source.size > 5 * 1024 ** 2);
  const reads = [];
  // A bare file-like object cannot be accidentally read in full as text.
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
  assert.ok(reads.length > 20 && reads.every(([a, b]) => b - a <= READ_SIZE));
  assert.equal(progress.at(-1), 1);
  assert.equal(table.count, 60_002);
  assert.equal(table.width, 5);
  assert.equal(table.protectedCount, 1);
  assert.equal(table.map.at(-1), true);
  assert.deepEqual(table.report, [{ id: 60_001, column: 2, value: '+risk' }]);
  const endRow = { id: 60_001, values: ['Çağrı', 'a"b', '+risk', '002', 'son'] };
  reads.length = 0;
  assert.deepEqual(await readPage(table, unsearched(table), 60_000, 8), [endRow]);
  assert.equal(reads.length, 1);
  assert.ok(reads[0][0] > source.size - 2 * READ_SIZE);
  assert.deepEqual(await readPage(table, unsearched(table, true), 0, 4), [endRow]);
  assert.equal(reads.length, 1);
  const ranges = sections(table);
  assert.ok(ranges.length > 1);
  const previews = [];
  for (const range of ranges) {
    const { csv, headerLength } = await sectionCsv(table, {}, range);
    assert.equal(headerLength, range.from ? 0 : head.length + 1);
    previews.push(csv);
  }
  const expected = '\ufeff' + head + row.repeat(60_000) + 'Çağrı,"a""b",\'+risk,002,son\r\n';
  assert.equal(previews.join('') === expected, true);
  assert.equal((await outputText(await exportBlob(table, {}))) === expected, true);
  const edited = await reviseTable({ table, change: { id: 60_001, column: 2, value: 'OK' } });
  assert.equal(edited.protectedCount, 0);
  assert.equal(edited.blocks[0], table.blocks[0]);
  assert.equal(await originalCell(edited, 60_001, 2), 'OK');
  assert.equal(await originalCell(table, 60_001, 2), '+risk');
  const undo = await reviseTable({ table: edited, change: { id: 60_001, column: 2, value: undefined } });
  assert.equal(undo.protectedCount, 1);
  assert.equal(undo.edits.size, 0);
});

test('deduplication, masks, header flags and protected search span blocks and edits', async () => {
  const file = new Blob(['@Ad,Özel,Not\nİPEK,sır,=test\nErkan,başka,ok\nİPEK,özel,=test\nİPEK,özel,=test\n']);
  const initial = await openTable({ file }, { size: 10 });
  assert.ok(initial.blocks.length >= 4);
  const options = { ...initial.options, unique: true, masked: new Set([1]) };
  const table = await reviseTable({ table: initial, options });
  assert.equal(table.count, 3);
  assert.equal(table.protectedCount, 2);
  assert.equal(unsearched(table, true).total, 1);
  assert.equal((await searchTable({ table, query: 'sır' })).total, 0);
  const filter = await searchTable({ table, query: 'ipek', onlyProtected: true });
  assert.equal(filter.total, 1);
  assert.deepEqual(await readPage(table, filter, 0, 10), [{ id: 1, values: ['İPEK', '[GİZLİ]', '=test'] }]);
  assert.equal((await searchTable({ table, query: 'GİZLİ' })).total, 2);
  const opts = { byteOrderMark: false, delimiter: ';' };
  assert.equal(
    await outputText(await exportBlob(table, opts)),
    "'@Ad;Özel;Not\r\nİPEK;[GİZLİ];'=test\r\nErkan;[GİZLİ];ok\r\n",
  );
  const revised = await reviseTable({ table, change: { id: 1, column: 2, value: 'ok' } });
  assert.equal(revised.count, 4);
  assert.deepEqual(
    revised.report.map((v) => v.id),
    [0, 3],
  );
  assert.deepEqual(
    (await inspect(revised)).map((v) => v.id),
    [1, 2, 3],
  );
  const plain = await reviseTable({ table, options: { ...options, hasHeaders: false, columns: [1] } });
  assert.equal(plain.count, 1);
  assert.equal(plain.protectedCount, 0);
  assert.equal(await outputText(await exportBlob(plain, opts)), '[GİZLİ]\r\n');
});

test('an individual field can cross many read windows without truncation', async () => {
  const field = 'm'.repeat(6 * 1024 ** 2) + '💎\r\n"test"';
  const data = [
    ['A', 'B'],
    ['001', field],
    ['002', '=son'],
  ];
  const table = await openTable({
    file: new Blob(['A,B\n001,"' + field.replaceAll('"', '""') + '"\n002,=son']),
  });
  assert.equal((await originalCell(table, 1, 1)) === field, true);
  const opts = { delimiter: '\t' };
  assert.equal((await outputText(await exportBlob(table, opts))) === formatCsv(data, opts), true);
});

test('wide tables preserve distant columns, zeroes and late edits', async () => {
  const a = Array.from({ length: 600 }, (_, i) => 'Başlık ' + i);
  const b = a.map((_, i) => (i === 599 ? '=son' : '000'));
  const table = await openTable({ file: new Blob([a.join('\t') + '\r\n' + b.join('\t')]) });
  assert.equal(table.width, 600);
  assert.equal(table.report[0].column, 599);
  const revised = await reviseTable({ table, options: { ...table.options, columns: [0, 599] } });
  assert.equal(memorySection(revised, {}).csv, "\ufeffBaşlık 0,Başlık 599\r\n000,'=son\r\n");
});

test('a direct writer uses backpressure and commits only on complete success', async () => {
  const file = new Blob(['A,B\n1,"ü\nx"\n2,@risk\n3,son\n']);
  const table = await openTable({ file }, { size: 5 });
  let closed = 0,
    aborted = 0,
    pending = false;
  const parts = [];
  const stream = {
    async write(chunk) {
      assert.equal(pending, false);
      pending = true;
      await Promise.resolve();
      parts.push(chunk);
      pending = false;
    },
    async close() {
      assert.equal(pending, false);
      closed++;
    },
    async abort() {
      aborted++;
    },
  };
  await writeCsv(table, {}, stream);
  assert.ok(parts.length > 1);
  assert.equal(parts.join(''), await outputText(await exportBlob(table, {})));
  assert.equal(closed, 1);
  const controller = new AbortController();
  await assert.rejects(
    writeCsv(
      table,
      {},
      {
        ...stream,
        write() {
          controller.abort();
        },
      },
      { signal: controller.signal },
    ),
    { name: 'AbortError' },
  );
  await assert.rejects(
    writeCsv(
      table,
      {},
      {
        ...stream,
        write() {
          throw new Error('disk full');
        },
      },
    ),
    /disk full/,
  );
  assert.equal(closed, 1);
  assert.equal(aborted, 2);
});

test('aborting an import, search, reconfiguration or export leaves the previous table intact', async () => {
  const file = new Blob(['A,B\n1,first\n2,second\n3,third\n']);
  const initial = await openTable({ file }, { size: 5 });
  const saved = await outputText(await exportBlob(initial, {}));
  for (const run of [
    (context) => openTable({ file }, context),
    (context) => searchTable({ table: initial, query: 'third' }, context),
    (context) => reviseTable({ table: initial, options: { ...initial.options, unique: true } }, context),
    (context) => exportBlob(initial, {}, context),
  ]) {
    const controller = new AbortController();
    await assert.rejects(run({ size: 5, signal: controller.signal, progress: () => controller.abort() }), {
      name: 'AbortError',
    });
  }
  assert.equal(await outputText(await exportBlob(initial, {})), saved);
  const parts = [];
  for await (const chunk of csvChunks(initial, {})) parts.push(chunk);
  assert.equal(parts.join(''), saved);
});

test('tiny comparison batches still discard exactly the later equal projected records', async () => {
  const { findDuplicates, has } = await import('../studio/duplicates.js');
  const rows = [['Ad', 'Müşteri', 'Not']];
  for (let i = 0; i < 100; i++) rows.push(['Satır ' + ((i * 17) % 21), String(i), i % 3 === 0 ? '=ok' : '"']);
  rows.push(rows[0]);
  const table = await openTable({ data: rows });
  table.options.masked.add(1);
  const repeat = await findDuplicates(table, () => rows, {}, 1);
  const seen = new Set();
  rows.forEach((row, i) => {
    if (!i) return;
    const key = JSON.stringify([row[0], row[2]]);
    assert.equal(has(repeat[0], i), seen.has(key));
    seen.add(key);
  });
});

test('an unclosed quote spanning many windows fails without reloading the whole tail', async () => {
  const bytes = new Blob(['Ad,Not\r\n1,"bozuk', 'a'.repeat(30 * READ_SIZE)]);
  const file = {
    size: bytes.size,
    slice(a, b) {
      assert.ok(b - a <= READ_SIZE);
      return bytes.slice(a, b);
    },
  };
  await assert.rejects(openTable({ file }), /2\. satırda kapanmayan/);
});

test('a short read never silently commits an incomplete table or file', async () => {
  const input = new Blob(['A,B\n1,2\n3,4\n']);
  let truncated = true;
  const file = {
    size: input.size,
    slice(start, end) {
      return input.slice(start, truncated && end === input.size ? end - 1 : end);
    },
  };
  await assert.rejects(openTable({ file }, { size: 4 }), { name: 'NotReadableError' });
  truncated = false;
  const table = await openTable({ file }, { size: 4 });
  truncated = true;
  const events = [];
  const sink = {
    write() {
      events.push('write');
    },
    close() {
      events.push('close');
    },
    abort() {
      events.push('abort');
    },
  };
  await assert.rejects(writeCsv(table, {}, sink), { name: 'NotReadableError' });
  assert.deepEqual(events, ['write', 'write', 'abort']);
});

test('an edit updates a projected duplicate even when its original equals the header', async () => {
  const file = new Blob(['Kod,Ad\nKod,Ad\n2,A\n2,B\n2,A\n']);
  let table = await openTable({ file }, { size: 3 });
  table = await reviseTable({ table, options: { ...table.options, unique: true } });
  assert.deepEqual(
    (await inspect(table)).map((row) => row.id),
    [1, 2, 3],
  );
  table = await reviseTable({ table, change: { id: 2, column: 1, value: 'B' } });
  assert.deepEqual(
    (await inspect(table)).map((row) => row.id),
    [1, 2, 4],
  );
  table = await reviseTable({ table, change: { id: 2, column: 1, value: undefined } });
  assert.deepEqual(
    (await inspect(table)).map((row) => row.id),
    [1, 2, 3],
  );
});
