// How numbers and dates are written: found in the whole file, told by a reader, or made one across several files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SSF } from 'xlsx';
import { settleOperand } from '../app/engine/filter.js';
import { exportChunks } from '../app/engine/formats/index.js';
import { sniff } from '../app/engine/files.js';
import { joinFiles } from '../app/engine/merge.js';
import { answer, answerNotation, answerRows, profileTable } from '../app/engine/profile.js';
import { openTable, outputType } from '../app/engine/table.js';
import { readDate, readNumber } from '../app/engine/values.js';
import { cellText } from '../app/readers/excel-text.js';
import { change, csv, ids, rows } from './support/engine.mjs';
import { hiddenBook, hiddenOds, timesOds } from './support/fixtures.mjs';

const json = async (table) => {
  let out = '';
  for await (const part of exportChunks(table, 'json')) out += part;
  return JSON.parse(out);
};
const column = async (table, place = 0) => (await rows(table)).map(({ values }) => values[place]);
const open = (text, more) => openTable({ file: new File([text], 'a.csv'), ...more });
const type = (table, place = 0) => outputType(table, place);

test('1.125 of a JSON file is a little more than one, 1.125 of a Turkish file is a thousand', async () => {
  const text = 'Değer\n1.125\n2.250\n';
  assert.deepEqual(await json(await open(text)), [{ Değer: 1125 }, { Değer: 2250 }]);
  assert.deepEqual(await json(await open(text, { known: [{ style: 'en' }] })), [{ Değer: 1.125 }, { Değer: 2.25 }]);
  // What one column proves holds for the others of the same file.
  const mixed = await open('A,B\n1.125,"1,234.50"\n2.250,"10.75"\n');
  assert.deepEqual([type(mixed, 0).style, type(mixed, 1).style], ['en', 'en']);
});

test('proof that comes late in the file still counts', async () => {
  const many = Array.from({ length: 5000 }, (_, i) => `"${(i % 900) + 1}.500","0${(i % 9) + 1}/0${(i % 9) + 1}/2025"`);
  const table = await open(`Tutar,Gün\n${many.join('\n')}\n"1,250.75","12/31/2025"\n`);
  assert.deepEqual([type(table, 0).style, type(table, 1).order], ['en', 'mdy']);
});

test('days and months that contradict each other stay text', async () => {
  const table = await open('Gün\n13/01/2025\n01/13/2025\n02/03/2025\n');
  assert.deepEqual([type(table).kind, type(table).torn], ['text', true]);
  assert.deepEqual((await json(table)).map((row) => row.Gün), ['13/01/2025', '01/13/2025', '02/03/2025']);
});

test('stray words among amounts do not make them words', async () => {
  const values = ['1,250.75', '950.50', '12,000.00', '30.25', 'yok', 'iptal'];
  const table = await open(`Tutar\n${values.map((value) => `"${value}"`).join('\n')}\n`);
  assert.deepEqual([type(table).kind, type(table).loose.style], ['text', 'en']);
  const sorted = await change(table, { sort: { column: 0, descending: true } });
  assert.deepEqual(await column(sorted), ['12,000.00', '1,250.75', '950.50', '30.25', 'yok', 'iptal']);
  const above = await change(table, { filters: [{ column: 0, op: 'gt', value: 900 }] });
  assert.deepEqual(await column(above), ['1,250.75', '950.50', '12,000.00']);
  const { value, misfits } = await answer(table, { op: 'sum', column: 0 });
  assert.deepEqual([value, misfits], [14231.5, 2]);
  assert.deepEqual((await json(table))[0], { Tutar: '1,250.75' }, 'an export does not guess');
});

test('conditions, sorting and sums follow a column whose notation was changed', async () => {
  const table = await open('Tutar;Gün\n1.234,50;02.01.2025\n7,25;01.02.2025\n90,00;15.01.2024\n');
  for (const steps of [['number-plain'], ['number-plain', 'number-tr'], []]) {
    const written = await change(table, { transforms: new Map([[0, steps]]), sort: { column: 0 } });
    assert.deepEqual(await ids(written), [2, 3, 1], steps.join());
    const some = await change(written, { filters: [{ column: 0, op: 'gte', value: 90 }] });
    assert.deepEqual(await ids(some), [3, 1]);
    assert.equal((await answer(written, { op: 'sum', column: 0 })).value, 1331.75);
    assert.equal((await answer(written, { op: 'max', column: 0 })).value, 1234.5);
  }
  const iso = await change(table, { transforms: new Map([[1, ['date-iso']]]), sort: { column: 1, descending: true } });
  assert.deepEqual(await column(iso, 1), ['2025-02-01', '2025-01-02', '2024-01-15']);
});

test('a replacement may change what a column holds', async () => {
  const table = await open('Boy;Adet\n12,5;3 adet\n1,75;12 adet\n');
  assert.equal(type(table, 1).kind, 'text');
  const points = await change(table, { replace: [{ find: ',', to: '.', column: 0 }, { find: ' adet', to: '', column: 1 }] });
  assert.deepEqual([type(points, 0).style, type(points, 1).kind], ['en', 'number']);
  assert.deepEqual(await json(points), [{ Boy: 12.5, Adet: 3 }, { Boy: 1.75, Adet: 12 }]);
  const back = await change(points, { replace: [] });
  assert.deepEqual([type(back, 0).style, type(back, 1).kind], ['tr', 'text']);
});

test('limits typed by a person are kept as numbers and days', () => {
  const amount = { kind: 'number', style: 'en' };
  const day = { kind: 'date', order: 'mdy' };
  assert.deepEqual(['1,250.75', '1.250,75', '300', 'yok'].map((text) => settleOperand(text, amount)), [1250.75, 1250.75, 300, 'yok']);
  assert.deepEqual(
    ['03.11.2025', '11/03/2025', '25/12/2025', '3 Kasım 2025', '2025', '03.11.2025 14:30'].map((text) => settleOperand(text, day)),
    ['2025-11-03', '2025-11-03', '2025-12-25', '2025-11-03', '2025-01-01', '2025-11-03T14:30:00'],
  );
  assert.equal(settleOperand('12', { kind: 'text' }), '12');
});

test('files with different notations become one table, and the person is told', async () => {
  const entries = [
    { file: new File(['Tutar;Gün\n1.250,75;25.11.2025\n10,50;01.12.2025\n'], 'a.csv') },
    { file: new File(['Tutar;Gün\n1,250.75;11/25/2025\n10.50;12/01/2025\n'], 'b.csv') },
  ];
  const table = await openTable(joinFiles(entries));
  assert.deepEqual(await column(table, 0), ['1.250,75', '10,50', '1.250,75', '10,50']);
  assert.deepEqual(await column(table, 1), ['25.11.2025', '01.12.2025', '25/11/2025', '01/12/2025']);
  assert.deepEqual(table.converted, [
    { source: 1, column: 0, to: 'tr' },
    { source: 1, column: 1, to: 'dmy' },
  ]);
  assert.equal((await answer(table, { op: 'sum', column: 0 })).value, 2522.5);
  const same = await openTable(joinFiles([entries[0], entries[0]]));
  assert.deepEqual(same.converted, []);
  // A file that proves nothing by itself is read like the other one.
  const open = await openTable(joinFiles([entries[1], { file: new File(['Tutar;Gün\n2.500;01/02/2025\n'], 'c.csv') }]));
  assert.deepEqual([type(open, 0).style, type(open, 1).order, open.converted], ['en', 'mdy', []]);
  // It is not converted, but it could have been meant otherwise, so it is named.
  assert.deepEqual(open.followed, [
    { source: 1, column: 0, to: 'en' },
    { source: 1, column: 1, to: 'mdy' },
  ]);
});

/** Every column in short: tr, en, dmy, mdy or its kind, with a question mark when the page has to say how it was read. */
const read = async (text) =>
  (await openTable({ file: new File([text], 'a.csv') })).types
    .map(({ kind, style, order, guess }) => ({ number: style, date: order }[kind] ?? kind) + (guess ? '?' : ''))
    .join(' ');

test('12,500 is twelve and a half in a Turkish file and twelve thousand in an English one', async () => {
  const kilos = ['12,500', '8,750', '15,000', '3,250'];
  const file = (head, sign, more) => [head, ...kilos.map((own, i) => (sign === ';' ? own : `"${own}"`) + more(i))].join('\n');
  // Dates with dots, semicolons and Turkish headings speak for Turkey, the look of the numbers against it.
  assert.equal(await read(file('Kilo;Tarih', ';', (i) => `;1${i}.11.2025`)), 'tr? dmy');
  assert.equal(await read(file('Kilo,Tarih', ',', (i) => `,1${i}.11.2025`)), 'tr? dmy');
  assert.equal(await read(file('Kilo,Birim', ',', () => ',kg')), 'tr? text');
  // A price such as 45,50 settles it, and columns of one file agree.
  assert.equal(await read(file('Kilo;Fiyat', ';', () => ';45,50')), 'tr tr');
  assert.equal(await read(file('Kilo;Tutar', ';', () => ';1.045,50')), 'tr tr');
  assert.equal(await read(file('Quantity,Price', ',', () => ',45.50')), 'en en');
  assert.equal(await read(file('Quantity,Price', ',', () => ',"1,045.50"')), 'en en');
  assert.equal(await read(file('Quantity,Date', ',', () => ',01/25/2025')), 'en mdy');
  assert.equal(await read(file('Quantity,Unit', ',', () => ',pcs')), 'en text');
  assert.equal(await read(file('A,B', ',', () => ',x')), 'en? text');
  // Thousands with a point stay thousands, unless another column writes 45.50.
  assert.equal(await read('Ürün;Tutar\nx;1.250\ny;2.500\n'), 'text tr');
  assert.equal(await read('Ürün;Tutar;Saat\nx;1.250;10.30\ny;2.500;12.45\n'), 'text tr en');
  assert.equal(await read('Ürün;Tutar;Fiyat\nx;1.250;45.50\ny;2.500;12.90\n'), 'text en? en');
});

test('dates with dots begin with the day, whatever is proven about slashes', async () => {
  assert.equal(await read('Fatura;Sistem\n05.01.2025;01/25/2025\n06.01.2025;02/26/2025\n'), 'dmy mdy');
  assert.equal(await read('Fatura;Sistem;Kayıt\n25.01.2025;01/25/2025;02/03/2025\n06.01.2025;02/26/2025;03/04/2025\n'), 'dmy mdy mdy');
  assert.equal(await read('Date\n01.25.2025\n02.03.2025\n03.28.2025\n'), 'mdy');
  assert.equal(await read('Gün\n05.01.2025\n01/25/2025\n03/28/2025\n'), 'text');
  assert.equal(await read('Date,Total\n01/02/2025,5\n03/04/2025,6\n'), 'dmy? en');
  assert.equal(await read('Tarih,Tutar\n01/02/2025,5\n03/04/2025,6\n'), 'dmy tr');
  const files = [
    ['ocak.csv', 'Tarih;Tutar\n05.01.2025;1.250,50\n06.01.2025;10,00\n'],
    ['subat.csv', 'Tutar,Tarih\n"1,250.50",02/25/2025\n"12.50",02/03/2025\n'],
  ].map(([name, text]) => ({ file: new File([text], name) }));
  for (const parts of [files, files.toReversed()]) {
    const table = await openTable(joinFiles(parts));
    const place = table.labels.indexOf('Tarih');
    const days = (await column(table, place)).map((text) => new Date(readDate(text, type(table, place).order)).toISOString().slice(0, 10));
    assert.deepEqual(days.sort(), ['2025-01-05', '2025-01-06', '2025-02-03', '2025-02-25']);
  }
});

test('a guess can be turned round, and the sums follow', async () => {
  const table = await openTable({ file: new File(['Kilo;Tarih\n12,500;11.11.2025\n8,750;12.11.2025\n'], 'a.csv') });
  assert.equal(type(table, 0).guess, '12,500');
  const sum = async (own) => (await answer(own, { op: 'sum', column: 0 })).value;
  assert.equal(await sum(table), 21.25);
  const turned = await change(table, { readings: new Map([[0, { style: 'en' }]]) });
  assert.equal(await sum(turned), 21250);
  assert.equal(type(turned, 0).guess, '12,500');
  assert.equal(await sum(await change(turned, { readings: new Map() })), 21.25);
  // It outlives a replacement, and words that become numbers can be turned as well.
  const replace = [{ find: ' kg', to: '', column: 0 }];
  assert.equal(await sum(await change(turned, { replace: [{ find: '8,750', to: '9,750', column: 0 }] })), 22250);
  const words = await openTable({ file: new File(['Kilo;Not\n12,500 kg;a\n8,750 kg;b\n'], 'a.csv') });
  const bare = await change(words, { replace });
  assert.equal(type(bare, 0).guess, '12,500');
  assert.equal(await sum(await change(bare, { readings: new Map([[0, { style: type(bare, 0).style === 'tr' ? 'en' : 'tr' }]]) })), type(bare, 0).style === 'tr' ? 21250 : 21.25);
});

test('years, codes and amounts are told apart', async () => {
  const table = await open('Yıl;Posta;Tutar;Adet;Fiyat\n2023;34001;1.250,50 TL;1.200;12,50\n2024;34002;300,00 TL;12;3,00\n');
  const look = (place) => {
    const { plain, cents, years } = type(table, place);
    return { plain, cents, years };
  };
  assert.deepEqual(look(0), { plain: true, cents: undefined, years: true });
  assert.deepEqual(look(1), { plain: true, cents: undefined, years: undefined });
  assert.deepEqual(look(2), { plain: undefined, cents: true, years: undefined });
  assert.deepEqual(look(3), { plain: undefined, cents: undefined, years: undefined });
  assert.deepEqual(look(4), { plain: undefined, cents: true, years: undefined });
});

test('an answer opened as a table keeps its numbers', async () => {
  const table = await open('Şehir;Tutar\nAnkara;1.125\nBursa;2.250\nAnkara;0\n', { known: [undefined, { style: 'en' }] });
  const result = await answer(table, { op: 'sum', column: 1, by: 0 });
  const again = await openTable({ data: answerRows(table, result), known: answerNotation(table, result) });
  assert.deepEqual((await json(again)).map((row) => Object.values(row)[1]).sort(), [1.125, 2.25]);
});

test('workbook cells are written as they are seen in Turkey, and long numbers in full', () => {
  const shown = (v, z, options) => {
    let w = '';
    try {
      w = SSF.format(z, v);
    } catch {}
    return cellText({ t: 'n', v, z, w }, SSF, options);
  };
  const day = 45964.5625;
  const cases = [
    [day, 'm/d/yy', '03.11.2025'],
    [day, 'm/d/yy h:mm', '03.11.2025 13:30'],
    [day, 'dd.mm.yyyy hh:mm:ss', '03.11.2025 13:30:00'],
    [day, 'mm/dd/yyyy', '03.11.2025'],
    [day, 'dd/mm/yyyy', '03/11/2025'],
    [day, 'yyyy-mm-dd', '2025-11-03'],
    [day, '[$-41F]d mmmm yyyy;@', '3 Kasım 2025'],
    [day, '[$-F800]dddd, mmmm dd, yyyy', '3 Kasım 2025 Pazartesi'],
    [0.5625, 'h:mm', '13:30'],
    // Excel has only ##### for these, and an empty cell would lose them.
    [-0.0625, '[h]:mm', '-1:30'],
    [-1.0625, '[$-41F][h]:mm:ss', '-25:30:00'],
    [-5, 'dd.mm.yyyy', '-5'],
    [123456789012, 'General', '123456789012'],
    [123456789012.55, 'General', '123456789012.55'],
    [1250.5, 'General', '1250.5'],
    [1250.5, '#,##0.00', '1,250.50'],
    [0.18, '0%', '18%'],
    // Bookkeeping formats draw a dash for zero, but the cell holds an amount.
    [0, '_-* #,##0.00\\ "₺"_-;\\-* #,##0.00\\ "₺"_-;_-* "-"??\\ "₺"_-;_-@_-', '0.00 ₺'],
    [0, '#,##0.00;-#,##0.00;"-"', '0.00'],
    [0, '#,##0;-#,##0;"yok; hiç"', '0'],
    [0, '0;-0;;@', ''],
    [5, '#,##0.00;-#,##0.00;"-"', '5.00'],
  ];
  for (const [value, code, expected] of cases) assert.equal(shown(value, code).trim(), expected, code);
  assert.equal(shown(1250.5, '#,##0.00', { turkish: true }), '1.250,50');
  assert.equal(shown(day, 'dd.mm.yyyy', { date1904: true }), '04.11.2029');
  assert.equal(cellText({ t: 's', v: '007', w: '007' }, SSF), '007');
});

test('an amount keeps every decimal of its cell, however few the format shows', () => {
  const shown = (v, z, options) => {
    let w = '';
    try {
      w = SSF.format(z, v);
    } catch {}
    return cellText({ t: 'n', v, z, w }, SSF, options).trim();
  };
  const cases = [
    [12.5, '#,##0', '12.5'],
    [0.45, '#,##0', '0.45'],
    [99.95, '#,##0', '99.95'],
    [1234.5, '#,##0 "₺"', '1,234.5 ₺'],
    [-7765.504, '#,##0.00 "₺"', '-7,765.504 ₺'],
    [-12.5, '#,##0_);(#,##0)', '(12.5)'],
    [-50, '#,##0;[Red]#,##0', '-50'],
    [0.0125, '0%', '1.25%'],
    [0.004, '0%', '0.4%'],
    [0.07, '0%', '7%'],
    [18.5, '0"%"', '18.5%'],
    [0.004, '0"%"', '0.004%'],
    [12500, '#,##0,"K"', '12500'],
    [1234, ';;;', '1234'],
    [2.345, '0.0 "m2"', '2.345 m2'],
    [7, '000000', '000007'],
    [5321234567, '(000) 000 00 00', '(532) 123 45 67'],
    [12345678.987654, 'General', '12345678.987654'],
    [8690123456789, '0.00E+00', '8690123456789'],
    [1.5e-7, '0.00E+00', '1.50E-07'],
    [12.5, '# ?/?', '12 1/2'],
    // What calculating leaves behind is no decimal.
    [0.1 + 0.2, 'General', '0.3'],
    [0.1 + 0.2, '0.00', '0.30'],
    [1234.56 - 1234.5, '#,##0.00', '0.06'],
    [1.13686837721616e-13, '#,##0.00', '0.00'],
    [1.13686837721616e-13, 'General', '0'],
  ];
  for (const [value, code, expected] of cases) assert.equal(shown(value, code), expected, `${value} ${code}`);
  assert.equal(shown(1234.5678, '#,##0.00', { turkish: true }), '1.234,5678');
  const own = (v, w) => cellText({ t: 'n', v, w }, SSF, { localized: true });
  assert.deepEqual(
    [own(1250.504, '1.250,50 ₺'), own(1250, '1.250'), own(0.0125, '1%'), own(0, '0,00 ₺'), own(1.5, '1 1/2')],
    ['1,250.504 ₺', '1,250', '1.25%', '0.00 ₺', '1 1/2'],
  );
});

/** Runs the reader of workbooks the way its worker does. */
let answered;
globalThis.self = {
  postMessage: (data) => (data.id ? self.onmessage({ data: { channel: 'safeexport', id: data.id, buffer: self.bytes.slice(data.start, data.end).buffer } }) : !data.total && answered(data)),
};
await import('../app/readers/excel.js');
async function sheet(file, choice) {
  self.bytes = new Uint8Array(file);
  const done = new Promise((resolve) => (answered = resolve));
  self.onmessage({ data: { channel: 'safeexport', size: file.length, config: { choice } } });
  const { result, error } = await done;
  if (error) throw new Error(error);
  return { ...result, text: await result.blob?.text() };
}

test('an .ods file keeps the times of its dates, hours beyond a day and hours owed, and no month passes for a day', async () => {
  // The same workbook in an archive and as one page of XML.
  for (const flat of [false, true]) {
    const own = timesOds(flat);
    assert.deepEqual(await sniff(new File([own], flat ? 'zaman.fods' : 'zaman.ods')), { kind: 'excel' });
    const { text } = await sheet(own);
    assert.deepEqual(text.replace(/^\ufeff/, '').trim().split(/\r?\n/), [
      'Giriş,Süre,Ay önde,Uzun',
      '03.11.2025 14:30,24:30,03.11.2025,3 Kasım 2025',
      '04.12.2025 06:00,-1:30,04.12.2025 6:00,4 Aralık 2025',
    ]);
  }
});

test('what is hidden in a workbook is told, and so are formulas without a result', async () => {
  for (const type of ['xlsx', 'xlsb', 'xls']) {
    const { choices, choice } = await sheet(hiddenBook(type));
    assert.deepEqual([choices, choice], [['Taslak (gizli)', 'Satış'], 1], type);
    const { hidden, formulas, text } = await sheet(hiddenBook(type), 1);
    // The library does not write hidden rows into an .xls.
    assert.deepEqual(hidden, { rows: type === 'xls' ? [] : [2], columns: [4] }, type);
    assert.equal(formulas, type === 'xlsx' ? 1 : 0, type);
    assert.match(text, type === 'xlsx' ? /Defter,3,12\.5,=B2\*C2,bir/ : /Defter,3,12\.5,37\.5,bir/, type);
  }
  // Some programs write a zero and leave the calculating to Excel.
  const zeros = await sheet(hiddenBook('xlsx', { zeros: true }), 1);
  assert.equal(zeros.formulas, 1);
  assert.match(zeros.text, /Defter,3,12\.5,=B2\*C2,bir/);
  // Many programs give a web page the name .xls. What it says is kept, and 12,50 is not 1250.
  const page = await sheet(Buffer.from('<html><body><table><tr><td>Fiyat</td><td>Kilo</td><td>Adet</td></tr><tr><td>12,50</td><td>12,500</td><td>1.250</td></tr></table></body></html>'), 0);
  assert.match(page.text, /"12,50","12,500",1\.250/);
  assert.deepEqual(page.known, [undefined, undefined, undefined]);
  const open = hiddenOds();
  assert.deepEqual((({ choices, choice }) => [choices, choice])(await sheet(open)), [['Eski (gizli)', 'Satış'], 1]);
  const { hidden, formulas, text } = await sheet(open, 1);
  assert.deepEqual([hidden, formulas], [{ rows: [1], columns: [2] }, 1]);
  assert.match(text, /Defter,"1,250\.504 ₺",bir/);
});

test('a minus may stand behind an amount, but a dash is not always a minus', async () => {
  const table = await open('Tutar;No\n1.000,00;1\n250,00-;2\n1.250,00 -;3\n10,00;4\n20,00;5\n30,00;6\n');
  assert.equal((await answer(table, { op: 'sum', column: 0 })).value, -440);
  assert.deepEqual(await column(await change(table, { sort: { column: 0 } })), ['1.250,00 -', '250,00-', '10,00', '20,00', '30,00', '1.000,00']);
  assert.deepEqual((await json(table)).slice(0, 3).map((row) => row.Tutar), [1000, -250, -1250]);
  // "1.250,00-TL" and "250,-" are how a price is written in a contract, and "250-" may be a code.
  for (const text of ['1.250,00-TL', '1.250,-', '250.-', '250-', '-250,00-', '(250,00-)', '--']) assert.equal(readNumber(text), NaN, text);
});

test('clocks count as they are written: with a zone, with PM, and next to a weekday', async () => {
  const table = await open('An;Adet\n2024-02-01T01:30:00+03:00;5\n2024-01-31T22:09:00+03:00;7\n2024-01-31T23:00:00Z;1\n');
  const { groups } = await answer(table, { op: 'sum', column: 1, by: 0, bucket: 'month' });
  assert.deepEqual(groups.map(({ key, value }) => [key, value]), [['2024-01', 8], ['2024-02', 5]]);
  const at = (text, order) => new Date(readDate(text, order)).toJSON()?.slice(0, 19);
  for (const [text, expected, order] of [
    ['1/25/2024 3:05 PM', '2024-01-25T15:05:00', 'mdy'],
    ['1/25/2024 12:10:30 am', '2024-01-25T00:10:30', 'mdy'],
    ['25.01.2024 12:30 ÖS', '2024-01-25T12:30:00'],
    ['25.01.2024 11:30 ÖÖ', '2024-01-25T11:30:00'],
    ['2 Ocak 2024 Salı', '2024-01-02T00:00:00'],
    ['Salı, 2 Ocak 2024 10:15', '2024-01-02T10:15:00'],
    ['Tuesday, January 2, 2024', '2024-01-02T00:00:00'],
    ['Tue Jan 02 2024', '2024-01-02T00:00:00'],
    ['25.01.2024 13:30 PM'],
    ['25.01.2024 0:30 AM'],
    ['2 Ocak 2024 Ali'],
    ['12.05.2024 10:15-10:30'],
  ])
    assert.equal(at(text, order), expected, text);
  // Nothing of it may get lost on the way out.
  const clocks = await open('An,Gün\n1/25/2024 3:05 PM,2 Ocak 2024 Salı\n2/14/2024 9:05 AM,3 Ocak 2024 Çarşamba\n');
  assert.deepEqual([type(clocks, 0).kind, type(clocks, 0).time, type(clocks, 1).kind], ['date', true, 'date']);
  assert.deepEqual(await json(clocks), [
    { An: '2024-01-25T15:05:00', Gün: '2 Ocak 2024 Salı' },
    { An: '2024-02-14T09:05:00', Gün: '3 Ocak 2024 Çarşamba' },
  ]);
  const iso = await change(clocks, { transforms: new Map([[0, ['date-iso']], [1, ['date-tr']]]) });
  assert.deepEqual((await rows(iso)).map(({ values }) => values), [['2024-01-25T15:05:00', '02.01.2024'], ['2024-02-14T09:05:00', '03.01.2024']]);
});

test('months and weekdays follow the calendar, not the alphabet', async () => {
  const sorted = async (text, more) => column(await change(await open(text), { sort: { column: 0, ...more } }));
  assert.deepEqual(await sorted('Ay\nMart\nAğustos\nOcak\nARALIK\nşubat\n'), ['Ocak', 'şubat', 'Mart', 'Ağustos', 'ARALIK']);
  assert.deepEqual(await sorted('Dönem\nŞub 2024\nAra 2023\nOca-24\n2024 Nisan\n', { descending: true }), ['2024 Nisan', 'Şub 2024', 'Oca-24', 'Ara 2023']);
  assert.deepEqual(await sorted('Gün\nCuma\nSalı\nPazar\nPazartesi\n'), ['Pazartesi', 'Salı', 'Cuma', 'Pazar']);
  assert.deepEqual(await sorted('Ad\nMart\nAyşe\nKaan\n'), ['Ayşe', 'Kaan', 'Mart'], 'One month does not make a calendar');
  const table = await open('Ay;Satış\nMart;1\nOcak;5\nŞubat;9\nOcak;1\n');
  const keys = async (ask) => (await answer(table, { op: 'sum', column: 1, by: 0, ...ask })).groups.map(({ key, value }) => key + value);
  assert.deepEqual(await keys(), ['Ocak6', 'Şubat9', 'Mart1']);
  assert.deepEqual(await keys({ ranked: 'max' }), ['Şubat9', 'Ocak6', 'Mart1']);
  assert.deepEqual(await keys({ ranked: 'min' }), ['Mart1', 'Ocak6', 'Şubat9']);
});

test('several currencies are never added up', async () => {
  const table = await open('Kanal;Tutar\nWeb;1.000,00 TL\nMağaza;$1.000,00\nWeb;500,00 €\nWeb;250,00 TL\nWeb;5,00\n');
  const { value, purses } = await answer(table, { op: 'sum', column: 1 });
  assert.deepEqual([value, purses.map((own) => [own.sign, own.value])], [NaN, [['₺', 1250], ['$', 1000], ['€', 500], ['', 5]]]);
  const median = await answer(table, { op: 'median', column: 1 });
  assert.deepEqual(median.purses.map((own) => own.value), [625, 1000, 500, 5]);
  await assert.rejects(answer(table, { op: 'sum', column: 1, by: 0 }), /farklı para birimleri/);
  const lira = [{ column: 1, op: 'contains', value: 'TL' }];
  assert.deepEqual((await answer(table, { op: 'sum', column: 1, by: 0, filters: lira })).groups.map((own) => own.value), [1250]);
  const result = await answer(table, { op: 'avg', column: 1 });
  assert.deepEqual(answerRows(table, result), [['Para birimi', 'Tutar ortalaması'], ['₺', '625'], ['$', '1000'], ['€', '500'], ['(yok)', '5']]);
  const [, summary] = await profileTable(table);
  assert.deepEqual(summary.currencies, ['₺', '$', '€']);
  // A single dollar far down among thousands of lira counts as well; TL and ₺ are the same money.
  const many = await open(`Tutar;No\n${'5,00 TL;1\n'.repeat(3000)}₺7,00;2\n$1,00;3\n`);
  assert.deepEqual((await answer(many, { op: 'sum', column: 0 })).purses.map((own) => own.value), [15007, 1]);
  const same = await open('Tutar;No\n5,00 TL;1\n₺7,00;2\n3,00 TRY;3\n');
  assert.equal((await answer(same, { op: 'sum', column: 0 })).value, 15);
});
