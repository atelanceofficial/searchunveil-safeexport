import test from 'node:test';
import assert from 'node:assert/strict';
import { sensitiveKinds, matchingCells, inspectionRows } from '../studio/inspection.js';
import {
  openTable,
  reviseTable,
  unsearched,
  pendingReview,
  readPage,
  searchTable,
  matchingTable,
  memorySection,
  sections,
  sectionCsv,
} from '../studio/table.js';
import { exportBlob } from '../studio/compute.js';

const output = async (table, options = {}) =>
  Buffer.from(await (await exportBlob(table, options)).arrayBuffer()).toString();
const apply = (table, options) => reviseTable({ table, options: { ...table.options, ...options } });

test('finds potential personal data in notes, including Unicode addresses and overlapping patterns', () => {
  assert.equal(sensitiveKinds('Bize yazın ali+deneme@örnek.test.'), 1);
  for (const phone of [
    '+90 (555) 111 22 33',
    '(0212) 123 45 67',
    'Telefon 05001234567.',
    '0090-533-222-33-44',
    '500.123.33.44',
  ]) {
    assert.equal(sensitiveKinds(phone), 2);
  }
  for (const iban of [
    'TR00 0000 0000 0000 0000 0000 00',
    'tr000000000000000000000000',
    'Ödeme TR45 0000 0000 000A BCDE 1234 56.',
  ]) {
    assert.equal(sensitiveKinds(iban), 4);
  }
  assert.equal(sensitiveKinds('Numara 12345678901'), 8);
  assert.equal(sensitiveKinds('test@site.example / 0500 111 22 33'), 3);
  for (const value of [
    '=TOPLA(C2:C5)',
    '@sosyal',
    '123',
    '2026-12-21',
    '%4,8',
    'hi@localhost',
    '123456789012345',
    '@foo.example',
    'a'.repeat(1_000_000) + '@',
    '1'.repeat(1_000_000),
  ]) {
    assert.equal(sensitiveKinds(value), 0);
  }
});

const sample = [
  'Kişi,Not,Şehir',
  ' A ,Ece@örnek.test, İzmir ',
  'A,ayşe@test.example,İzmir',
  ' ,  ,',
  'B,0 (212) 123 45 67 • test@domain.org,İSTANBUL',
  'C,  =2,Ankara',
  'D,   ,  Giresun',
].join('\r\n');
for (const [type, context] of [
  ['memory', {}],
  ['blocks', { size: 8 }],
]) {
  test(
    type + ': edits, masks, blank removal and deduplication use one projection, with reversible counts',
    async () => {
      const table = await openTable({ file: new Blob([sample]) }, context);
      assert.equal(table.audit.blank, 1);
      assert.equal(table.audit.spaces, 7);
      assert.deepEqual(table.audit.hints, [[1], [1], [], []]);
      assert.equal(matchingCells(table.audit, 1), 3);
      assert.equal(matchingCells(table.audit, 2), 1);
      assert.equal(matchingCells(table.audit, 3), 3);
      const cleaned = await apply(table, { trim: true, dropEmpty: true, personal: 1, unique: true });
      assert.equal(cleaned.count, 5);
      assert.deepEqual(cleaned.audit, table.audit);
      assert.equal(
        await output(cleaned),
        "\ufeffKişi,Not,Şehir\r\nA,[GİZLİ],İzmir\r\nB,[GİZLİ],İSTANBUL\r\nC,'=2,Ankara\r\nD,,Giresun\r\n",
      );
      assert.deepEqual(cleaned.report, [{ id: 5, column: 1, value: '=2' }]);
      assert.equal((await searchTable({ table: cleaned, query: 'örnek' })).total, 0);
      const rows = await readPage(cleaned, unsearched(cleaned), 0, 8);
      assert.deepEqual(
        rows.map((row) => row.id),
        [1, 4, 5, 6],
      );
      assert.deepEqual(rows[1].locked, new Set([1]));
      assert.equal(rows[2].locked, undefined);
      const edited = await reviseTable({
        table: cleaned,
        change: { id: 6, column: 1, value: 'eve@test.example' },
      });
      assert.equal(matchingCells(edited.audit, 1), 4);
      assert.doesNotMatch(await output(edited), /@/);
      const hidden = await apply(edited, { masked: new Set([1]) });
      assert.equal(matchingCells(hidden.audit, 15), 0);
      assert.equal(hidden.protectedCount, 0);
      const restored = await apply(cleaned, table.options);
      assert.equal(await output(restored), await output(table));
    },
  );

  test(
    type + ': filtered exports include one header, all matching pages, active masks and no nonmatches',
    async () => {
      const base = await openTable({ file: new Blob([sample]) }, context);
      const table = await apply(base, { trim: true, personal: 1 });
      const filter = await searchTable({ table, column: 2, query: 'izmir', exact: true });
      const subset = matchingTable(table, filter);
      const options = { delimiter: ';', byteOrderMark: false };
      const expected = 'Kişi;Not;Şehir\r\nA;[GİZLİ];İzmir\r\nA;[GİZLİ];İzmir\r\n';
      assert.equal(await output(subset, options), expected);
      if (subset.memory) assert.equal(memorySection(subset, options).csv, expected);
      assert.deepEqual(
        (await readPage(table, filter, 0, 3)).map((row) => row.id),
        [1, 2],
      );
      assert.equal((await searchTable({ table, column: 0, query: 'izmir' })).total, 0);
      assert.equal((await searchTable({ table, exact: true, query: 'iz' })).total, 0);
      assert.equal((await searchTable({ table, query: 'iz' })).total, 3);
      assert.equal(
        await output(matchingTable(table, unsearched(table, true))),
        "\ufeffKişi,Not,Şehir\r\nC,'=2,Ankara\r\n",
      );
      assert.throws(() => matchingTable(table, unsearched(table)), /filtre/);
      assert.throws(() => matchingTable(table, null), /sonucu/);
      assert.throws(() => matchingTable(table, { parts: [], total: 0 }), /sonucu/);
      await assert.rejects(searchTable({ table, column: 12, query: 'A' }), /sütun/);
    },
  );
}

test('removing complete initial blocks keeps a single BOM and the first actual record without a header', async () => {
  const file = new Blob([',\n , \n,\n=one,A\n@two,B\n@three,C\n']);
  const base = await openTable({ file }, { size: 2 });
  const table = await apply(base, { dropEmpty: true, hasHeaders: false });
  const expected = "\ufeff'=one,A\r\n'@two,B\r\n'@three,C\r\n";
  assert.equal(await output(table), expected);
  assert.equal((await sectionCsv(table, {}, sections(table)[0])).csv, expected);
  const filter = await searchTable({ table, query: '@', onlyProtected: true });
  assert.equal(await output(matchingTable(table, filter)), "\ufeff'@two,B\r\n'@three,C\r\n");
  const blanks = await openTable({
    data: [
      [' ', ''],
      ['', ' '],
    ],
  });
  await assert.rejects(apply(blanks, { dropEmpty: true, hasHeaders: false }), /kayıt/);
});

test('header opt-out protects row one and a masked whitespace-only row cannot hide a real duplicate', async () => {
  const base = await openTable({ file: new Blob(['a@example.test\n   \nvalue\n']) }, { size: 2 });
  const options = { masked: new Set([0]), unique: true, dropEmpty: true };
  assert.equal(await output(await apply(base, options)), '\ufeffa@example.test\r\n[GİZLİ]\r\n');
  const noHeader = await apply(base, { hasHeaders: false, personal: 1, trim: true, dropEmpty: true });
  assert.equal(await output(noHeader), '\ufeff[GİZLİ]\r\nvalue\r\n');
});

test('sensitive review counts visible data only and the report contains aggregate metrics only', async () => {
  const file = new File(
    [
      'ad-test,secret-field\nA,a@example.test\nA,a@example.test\n , \nB,05000000000\nC,12345678901\nD,=hidden\n',
    ],
    'private-file.csv',
  );
  for (const size of [14, 8192]) {
    const base = await openTable({ file }, { size });
    assert.equal(base.pendingCount, 4);
    const revised = await apply(base, { unique: true, personal: 2, dropEmpty: true });
    assert.equal(revised.pendingCount, 2);
    const selection = pendingReview(revised);
    assert.equal(selection.total, 2);
    assert.deepEqual(
      (await readPage(revised, selection, 0, 5)).map((row) => row.id),
      [1, 5],
    );
    assert.equal(
      await output(matchingTable(revised, selection)),
      '\ufeffad-test,secret-field\r\nA,a@example.test\r\nC,12345678901\r\n',
    );
    assert.equal((await searchTable({ table: revised, onlySensitive: true, query: 'hidden' })).total, 0);
    assert.equal(
      (await searchTable({ table: revised, onlySensitive: true, query: 'a', column: 0, exact: true })).total,
      1,
    );
    const summary = inspectionRows(revised);
    assert.doesNotMatch(
      JSON.stringify(summary),
      /hidden|private-file|secret-field|example|ad-test|12345678901|05000000000/,
    );
    assert.ok(
      summary.some(([group, name, value]) => group === 'Çıktı' && name === 'Veri satırı' && value === 4),
    );
    assert.ok(summary.some(([, name, value]) => name === 'Çıkarılan tekrar' && value === 1));
    const masked = await apply(revised, { personal: 15 });
    assert.equal(masked.pendingCount, 0);
    assert.equal(pendingReview(masked).total, 0);
    assert.equal(matchingCells(masked.audit, 15), 4);
    const edit = await reviseTable({ table: masked, change: { id: 6, column: 1, value: 'e@example.net' } });
    assert.equal(edit.protectedCount + edit.pendingCount, 0);
    assert.doesNotMatch(await output(edit), /example/);
  }
});
