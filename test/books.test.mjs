// Files that call themselves workbooks: web pages, plain lists, exchange formats and books from before Unicode.
import test from 'node:test';
import assert from 'node:assert/strict';
import { utils, write } from 'xlsx';
import { sniff } from '../app/engine/files.js';
import { decodeMarkup, encodingOf } from '../app/engine/letters.js';
import { prepare } from '../app/readers/host.js';
import { difRows, likely, stacked, tablesOf } from '../app/readers/web.js';
import { dbase, dbaseOf, in1254, oldBook } from './support/fixtures.mjs';
import { file, open } from './support/reader.mjs';

const CITIES = [
  ['Şehir', 'İsim'],
  ['Iğdır', 'Çağrı Işık'],
  ['Muğla', 'Gül Şen'],
];
const page = (rows) => `<table>${rows.map((row) => `<tr>${row.map((text) => `<td>${text}</td>`).join('')}</tr>`).join('')}</table>`;

test('Turkish letters survive in every kind of file that is named .xls', async () => {
  const list = CITIES.map((row) => row.join('\t') + '\r\n').join('');
  const told = (charset) => `<html><head><meta http-equiv="Content-Type" content="text/html; charset=${charset}"></head><body>${page(CITIES)}</body></html>`;
  const book = `<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="S"><Table>${CITIES.map(
    (row) => `<Row>${row.map((text) => `<Cell><Data ss:Type="String">${text}</Data></Cell>`).join('')}</Row>`,
  ).join('')}</Table></Worksheet></Workbook>`;
  const utf16 = (text) => Buffer.from('\ufeff' + text, 'utf16le');
  for (const [body, kind] of [
    [list, 'table'],
    [in1254(list), 'table'],
    [utf16(list), 'table'],
    [in1254(list.replaceAll('\t', ';')), 'table'],
    [page(CITIES), 'web'],
    ['\ufeff\n' + page(CITIES), 'web'],
    [in1254(page(CITIES)), 'web'],
    [in1254(told('windows-1254')), 'web'],
    [in1254(told('iso-8859-9')), 'web'],
    // Pages often name the wrong one.
    [in1254(told('iso-8859-1')), 'web'],
    [in1254(told('utf-8')), 'web'],
    [told('windows-1254'), 'web'],
    [utf16(told('utf-16')), 'web'],
    ['<?xml version="1.0"?>' + book, 'excel'],
    [in1254('<?xml version="1.0" encoding="windows-1254"?>' + book), 'excel'],
    [oldBook(CITIES, 5, 1254), 'excel'],
    [oldBook(CITIES, 5, 1252), 'excel'],
    [oldBook(CITIES, 4), 'excel'],
  ]) {
    const what = Buffer.from(body).toString('latin1', 0, 90);
    assert.equal((await sniff(file(body, 'liste.xls'))).kind, kind, what);
    assert.deepEqual(await open(body, 'liste.xls'), CITIES, what);
  }
  // A web page is one under the name of the newer format too, and a book in XML is one under its own.
  assert.deepEqual(await open(told('utf-8'), 'liste.xlsx'), CITIES);
  assert.deepEqual(await open('<?xml version="1.0"?>\n<?mso-application progid="Excel.Sheet"?>\n' + book, 'liste.xml'), CITIES);
  assert.equal((await sniff(file('<?xml version="1.0"?><liste><table no="1"/></liste>', 'liste.xls'))).kind, 'xml');
  // The letters of another alphabet are nobody’s guess.
  assert.equal((await sniff(file(Uint8Array.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2, 9, 0xec, 0xe8, 0xf0]), 'liste.xls'))).kind, 'binary');
});

test('dBase files are read with the letters they hold, whatever they say about them', async () => {
  const plain = [['SEHIR', 'ISIM'], ...CITIES.slice(1)];
  const dos = (text) => Buffer.from(Array.from(text, (char) => ({ ç: 135, ğ: 167, ı: 141, ş: 159, Ç: 128, Ş: 158, ü: 129 })[char] ?? char.charCodeAt(0)));
  for (const options of [{ page: 0xca }, { page: 0 }, { page: 3 }, { encode: Buffer.from }, { encode: Buffer.from, page: 0x57 }, { encode: dos, page: 0x6b }, { encode: dos }])
    assert.deepEqual(await open(dbase(plain, options), 'liste.dbf'), plain, JSON.stringify(options));
  // One letter is enough, and what is no letter stays a sign.
  for (const [body, words] of [
    [dbase([['A'], ['Muğla']], { encode: dos }), 'Muğla'],
    [dbase([['A'], ['§ 5, 20°']]), '§ 5, 20°'],
    // The place for a text may end in the middle of a letter.
    [dbase([['A'], ['Şadırvan ÇeşmelİK']], { encode: Buffer.from }), 'Şadırvan Çeşmel'],
  ])
    assert.deepEqual(await open(body, 'liste.dbf'), [['A'], [words]]);
});

test('dBase values stay as they are written, blanks stay blank, and what is missing is told', async () => {
  const old = [['AD', 'C', 10], ['TUTAR', 'N', 12, 2], ['TARIH', 'D', 8], ['AKTIF', 'L', 1], ['UZUN', 'N', 18], ['NOTLAR', 'M', 10], ['KUR', 'F', 12, 4]];
  const deleted = Object.assign(['Silinmiş', '1.00', '20200101', 'F', '1', '', '0'], { isDeleted: true });
  const rows = [
    ['Ali', '1250.50', '20251103', 'T', '123456789012345678', '', '3.1234'],
    ['Boş', '', '', '?', '', '', ''],
    deleted,
    ['Eski', '-5.10', '19650311', 'F', '10000000146', '         1', '-.5'],
    [Buffer.from('Artik\0eski'), '.', '00000000', 'Y', '0', '', '1'],
    ['Garip', '************', '20250231', 'n', '7', '', '0'],
  ];
  const read = await open(dbaseOf(old, rows, { version: 0x83 }), 'liste.dbf');
  assert.deepEqual(read.rows, [
    old.map(([name]) => name),
    ['Ali', '1250.50', '03.11.2025', 'true', '123456789012345678', '', '3.1234'],
    ['Boş', '', '', '', '', '', ''],
    ['Eski', '-5.10', '11.03.1965', 'false', '10000000146', '', '-0.5'],
    ['Artik', '', '', 'true', '0', '', '1'],
    ['Garip', '************', '20250231', 'false', '7', '', '0'],
  ]);
  assert.deepEqual(read.notes, [
    'Dosyada silinmiş olarak işaretli 1 kayıt alınmadı.',
    'NOTLAR sütununun içeriği bu dosyada değil, yanındaki .dbt ya da .fpt dosyasında. Boş bırakıldı.',
  ]);

  // The types of FoxPro, with the column that remembers which values were never entered.
  const bytes = (length, write) => {
    const own = Buffer.alloc(length);
    write(own);
    return own;
  };
  const fox = [['AD', 'V', 8], ['SAYI', 'I', 4, 0, 2], ['PARA', 'Y', 8, 4], ['ORAN', 'B', 8, 2], ['AN', 'T', 8], ['_NullFlags', '0', 1, 0, 5]];
  const entry = (short, isMissing) => Buffer.from([short | (isMissing << 1)]);
  const at = (day, time) => bytes(8, (own) => (own.writeInt32LE(day, 0), own.writeInt32LE(time, 4)));
  const table = await open(
    dbaseOf(fox, [
      [Buffer.from('Ali\0\0\0\0\x03'), bytes(4, (own) => own.writeInt32LE(-42)), bytes(8, (own) => own.writeBigInt64LE(12505000n)), bytes(8, (own) => own.writeDoubleLE(12.5)), at(2460983, 52215000), entry(1, 0)],
      ['Ayşe Can', Buffer.alloc(4), bytes(8, (own) => own.writeBigInt64LE(-1n)), bytes(8, (own) => own.writeDoubleLE(1e-7)), at(2460983, 0), entry(0, 1)],
      [Buffer.alloc(8, 0), Buffer.alloc(4), Buffer.alloc(8), Buffer.alloc(8), Buffer.alloc(8, 32), entry(1, 0)],
    ], { version: 0x32, page: 0xca }),
    'liste.dbf',
  );
  assert.deepEqual(table, [
    ['AD', 'SAYI', 'PARA', 'ORAN', 'AN'],
    ['Ali', '-42', '1250.50', '12.5', '03.11.2025 14:30:15'],
    ['Ayşe Can', '', '-0.0001', '0.0000001', '03.11.2025'],
    ['', '0', '0.00', '0', ''],
  ]);

  // Texts of more than 255 characters, and a file that ends too early.
  const long = 'uzun '.repeat(80).trim();
  assert.deepEqual(await open(dbaseOf([['METIN', 'C', 400]], [[long]]), 'liste.dbf'), [['METIN'], [long]]);
  const cut = await open(dbaseOf([['A', 'C', 5]], [['bir'], ['iki']], { told: 1200 }), 'liste.dbf');
  assert.deepEqual([cut.rows.length, cut.notes], [3, ['Dosya yarım kalmış. Başlığında 1.200 kayıt yazıyor, içinde 2 kayıt var.']]);
});

test('a web table loses no row and glues no words', () => {
  const read = (html) => tablesOf(html).map(({ rows }) => Array.from(rows, (row) => Array.from(row, (text) => text ?? '')));
  for (const [html, ...expected] of [
    // Tags that nobody closed, and things between a row and its cells.
    ['<TABLE><TR><TD>Ad<TD>Tutar<TR><TD>Ali<TD>5</TABLE>', [['Ad', 'Tutar'], ['Ali', '5']]],
    ['<table><tr>\n<!-- 1\n<td>yok</td> --><form><td>Ali</td><td>5</td></form></tr></table>', [['Ali', '5']]],
    ['<table><tr><td>Ad</td></tr><tr><td>Ali', [['Ad'], ['Ali']]],
    // Words, lines and letters.
    ['<table><tr><td>Ali <b>Yılmaz</b> Bey</td><td><p>Bir</p><p>İki</p></td><td>a<br>b<br/></td></tr></table>', [['Ali Yılmaz Bey', 'Bir\nİki', 'a\nb']]],
    ['<table><tr><td>M&uuml;&#351;teri</td><td>&Ccedil;a&#x11F;r&#305;</td><td>5&nbsp;TL &yok; a < b</td></tr></table>', [['Müşteri', 'Çağrı', '5 TL &yok; a < b']]],
    ['<table><tr><td title="a>b" width=50%>Ad<script>"</td><td>"</script></td><td>&nbsp;</td><td>5</td></tr></table>', [['Ad', '', '5']]],
    // Cells that span others keep their place.
    ['<table><tr><th rowspan=2>Ad</th><th colspan="2">Tutar</th></tr><tr><th>TL</th><th>USD</th></tr><tr><td>Ali</td><td>5</td><td>6</td></tr></table>', [['Ad', 'Tutar'], ['', 'TL', 'USD'], ['Ali', '5', '6']]],
    // A table inside a cell is one of its own, and the rows behind it stay.
    ['<table><tr><td>Baş</td></tr><tr><td><table><tr><td>iç</td><td>2</td></tr></table></td></tr><tr><td>Son</td></tr></table>', [['Baş'], ['iç 2'], ['Son']], [['iç', '2']]],
    // One that only arranges others is no table.
    ['<table><tr><td><table><tr><td>bir</td></tr></table></td><td><table><tr><td>iki</td></tr></table></td></tr></table>', [['bir']], [['iki']]],
    ['<p>Merhaba</p>'],
  ])
    assert.deepEqual(read(html), expected, html);
});

test('several tables on one page are a question, and rows that the page hides are told', async () => {
  const account = page([['Hesap', 'TR00'], ['Şube', 'Moda']]);
  const moves = '<table><caption>Hareketler</caption><tr><td>Tarih</td><td>Tutar</td></tr><tr style="display:none"><td>gizli</td><td>1</td></tr><tr><td>03.11.2025</td><td>-5,00</td></tr></table>';
  const asked = await open(account + moves, 'banka.xls');
  assert.deepEqual(asked, { choices: ['Tablo 1 (1 satır, 2 sütun)', 'Hareketler (2 satır, 2 sütun)', 'Bütün tablolar, alt alta'], choice: 1 });
  const rows = [['Tarih', 'Tutar'], ['gizli', '1'], ['03.11.2025', '-5,00']];
  assert.deepEqual(await open(account + moves, 'banka.xls', 1), { rows, hidden: { rows: [1], columns: [] } });
  assert.deepEqual(await open(account + moves, 'banka.xls', 2), { rows: [['Hesap', 'TR00'], ['Şube', 'Moda'], ...rows], hidden: { rows: [3], columns: [] } });
  const veil = (html) => tablesOf(html)[0].hidden.columns;
  assert.deepEqual(veil('<table><col span=2><col style="display:none;width:0"><col><tr><td>a<td>b<td>c<td>d</table>'), [2]);
  assert.deepEqual(veil('<table><tr><td>a<td style="display: none">b<tr><td>c<td style="display:none">d</table>'), [1]);
  assert.deepEqual(veil('<table><tr><td>a<td style="display:none">b<tr><td>c<td>d</table>'), [], 'one that shows a value is open');
  // A place that is hidden in one row and shown in another is left out, as in a browser.
  const parts = tablesOf('<table><tr><td>a<td hidden>b</table><table><tr><td>c<td hidden>d</table><table><tr><td>e</table>');
  assert.deepEqual(stacked(parts).hidden, { rows: [], columns: [1] });
  assert.match((await open('<html><frameset><frame src="sayfa.htm"></frameset></html>', 'banka.xls')).issue, /tablo yok/);

  // One long list that was cut into printed pages is meant as a whole, with one heading.
  const cut = tablesOf(page([['No'], ['1'], ['2']]) + page([['No'], ['3']]));
  assert.equal(likely(cut), 2);
  assert.deepEqual(stacked(cut).rows, [['No'], ['1'], ['2'], ['3']]);
});

test('what a web page does not show is left out and told, and never moves the other values', async () => {
  const cells = (html) => tablesOf(html).map(({ rows, cut, isHidden }) => ({ rows: Array.from(rows, (row) => Array.from(row, (text) => text ?? '')), ...(cut && { cut }), ...(isHidden && { isHidden }) }));
  const rows = [['Tarih', 'Tutar'], ['03.11.2025', '1.250,50']];
  for (const [html, ...expected] of [
    // Keys to sort by, in a style, an attribute or a class.
    ['<table><tr><th>Tarih<th>Tutar<tr><td><span style="display:none">20251103</span>03.11.2025<td>1.250,50<span hidden><b>1250</b>.5</span></table>', { rows, cut: 2 }],
    ['<style>/* .b{display:none} */ .a, .c { color: red; display:none } @media print { .p { display: none } }</style><table><tr><th>Tarih<th>Tutar<tr><td><i class="x a">2025</i>03.11.2025<td><b class=p>1.250,50</b></table>', { rows, cut: 1 }],
    ['<style>.a{display:none}.a{display:inline}</style><table><tr><th>Tarih<th>Tutar<tr><td class=a>03.11.2025<td><u class=a>1.250,50</u></table>', { rows }],
    // Nobody closed it: the next cell is shown again.
    ['<table><tr><th>Tarih<th>Tutar<tr><td>03.11.2025<span style="display:none">x<td>1.250,50</table>', { rows, cut: 1 }],
    // Hidden cells without a hidden heading above them, and below a wide one.
    ['<table><tr><th>Tarih<th>Tutar<tr><td style="display:none">778899<td>03.11.2025<td>1.250,50</table>', { rows, cut: 1 }],
    ['<table><tr><th>Ad<th hidden>No<th>Tutar<tr><td>Ali<td hidden>7<td>5<tr><td colspan=2>Toplam<td>5</table>', { rows: [['Ad', 'Tutar'], ['Ali', '5'], ['Toplam', '', '5']], cut: 2 }],
    // What Excel cut off at the edge of a cell belongs to it.
    ['<meta name=Generator content="Microsoft Excel 15"><table><tr><td>Kadıköy Rıh<span style="display:none">tım Caddesi</span></table>', { rows: [['Kadıköy Rıhtım Caddesi']] }],
    // Fields show their value, lists only the chosen one.
    ['<table><tr><td>Durum<td>Adet<td>Var<tr><td><select><option>Bekliyor<option selected>Onaylandı</select><td><input value="1&amp;5"><input type=hidden value=x><td><input type=checkbox checked></table>', { rows: [['Durum', 'Adet', 'Var'], ['Onaylandı', '1&5', '✓']] }],
    ['<table><tr><td><select><option>Bir</option><option>İki</option></select> adet</table>', { rows: [['Bir adet']] }],
    // A whole table that is not shown.
    ['<div style="display:none"><div>x</div><table><tr><td>TC</table></div><table><tr><td>Ad</table>', { rows: [['TC']], isHidden: true }, { rows: [['Ad']] }],
  ])
    assert.deepEqual(cells(html), expected, html);

  const told = await open('<table><tr><th>Tarih<th>Tutar<tr><td>03.11.2025<td><s hidden>1</s>1.250,50</table><p>Bakiye: 5</p>', 'ekstre.xls');
  assert.deepEqual(told, { rows, notes: ['Sayfanın göstermediği metinler alınmadı (1 hücre).', 'tablonun dışındaki yazılar alınmadı'] });
  const asked = await open('<table hidden><tr><td>TC<td>Ad<tr><td>1<td>Ali</table><table><tr><td>Ad<td>Tel</table>', 'liste.xls');
  assert.deepEqual(asked, { choices: ['Tablo 1 (gizli, 1 satır, 2 sütun)', 'Tablo 2 (1 satır, 2 sütun)'], choice: 1 });
  // Pages that begin with a few words, or that call themselves XML.
  for (const start of ['Rapor 03.11.2025<br>', '<?xml version="1.0"?>']) assert.deepEqual((await open(start + '<table><tr><th>Tarih<th>Tutar<tr><td>03.11.2025<td>1.250,50</table>', 'rapor.xls')).rows ?? rows, rows);
});

test('tables below each other keep every row of data, and hidden columns stay out of the others', () => {
  const all = (html) => {
    const { rows, again, cut } = stacked(tablesOf(html));
    return { rows: rows.map((row) => Array.from(row, (text) => text ?? '')), again, cut };
  };
  const two = (head, name = 'td') => ['a', 'b'].map((text) => `<table><tr>${head.map((own) => `<${name}>${own}</${name}>`).join('')}<tr><td>${text}<td>5</table>`).join('');
  assert.deepEqual(all(two(['Kira', '5'])), { rows: [['Kira', '5'], ['a', '5'], ['Kira', '5'], ['b', '5']], again: 0, cut: 0 });
  assert.deepEqual(all(two(['Mağaza', 'Kadıköy'])).rows.length, 4, 'nobody knows whether this is a heading');
  for (const page of [two(['Ürün', 'Adet']), two(['Mağaza', 'Kadıköy'], 'th')]) {
    const { rows, again } = all(page);
    assert.deepEqual([rows.length, again], [3, 1]);
  }
  assert.deepEqual(all('<table><tr><td>Ad<td hidden>TC<tr><td>Ali<td hidden>1</table><table><tr><td>Ad<td>Tel<tr><td>Can<td>5</table>'), {
    rows: [['Ad'], ['Ali'], ['Ad', 'Tel'], ['Can', '5']],
    again: 0,
    cut: 2,
  });
});

test('workbooks of Excel 2003 keep every word of a cell, and tell formulas and columns without room', async () => {
  const cell = (inner, own = '') => `<Cell${own}>${inner}</Cell>`;
  const data = (text) => `<Data ss:Type="String">${text}</Data>`;
  const rows = [
    `<Column ss:Width="0"/><Row>${cell(data('No'))}${cell(data('Ad'))}${cell(data('Tutar'))}</Row>`,
    `<Row>${cell(data('1'))}<Cell><ss:Data ss:Type="String" xmlns="http://www.w3.org/TR/REC-html40"><B>Ali</B><Font html:Color="#FF0000"> Can &amp; Oğlu</Font></ss:Data></Cell><Cell ss:Formula="=RC[-1]*2"/></Row>`,
    `<Row ss:Height="0">${cell(data('2'))}${cell(data('a &lt;b&gt;'))}<Cell ss:Formula="=1"><Data ss:Type="Number">5</Data></Cell></Row>`,
  ].join('');
  const book = `<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet" xmlns:html="http://www.w3.org/TR/REC-html40"><Worksheet ss:Name="S"><Table>${rows}</Table></Worksheet></Workbook>`;
  assert.deepEqual(await open(book, 'cari.xls'), {
    rows: [['No', 'Ad', 'Tutar'], ['1', 'Ali Can & Oğlu', ''], ['2', 'a <b>', '5']],
    hidden: { rows: [2], columns: [0] },
    formulas: 1,
  });
});

test('the text of a merged cell stands in all of its rows, and its amount is counted once', async () => {
  const cells = [
    ['Kasım raporu', null, null, null, null],
    ['Şube', 'Yıl', 'Satış', null, 'Kira'],
    [null, null, 'Ürün', 'Tutar', null],
    ['Van', 2025, 'Masa', 100, 900],
    [null, null, 'Lamba', 200, null],
    [null, 2026, 'Halı', 50, null],
    [null, null, null, null, null],
    ['Muş', null, 'Koltuk', 300, 400],
  ];
  const merges = ['A1:E1', 'A2:A3', 'B2:B3', 'C2:D2', 'E2:E3', 'A4:A7', 'B4:B5', 'E4:E6', 'B6:B8'];
  const expected = [
    ['Kasım raporu', '', '', '', ''],
    ['Şube', 'Yıl', 'Satış', '', 'Kira'],
    ['', '', 'Ürün', 'Tutar', ''],
    ['Van', '2025', 'Masa', '100', '900'],
    ['Van', '2025', 'Lamba', '200', ''],
    ['Van', '2026', 'Halı', '50', ''],
    ['', '', '', '', ''],
    ['Muş', '2026', 'Koltuk', '300', '400'],
  ];
  const notes = ['Birleşik hücrelerin yazısı kapladığı her satıra yazıldı, sayısı ilk satırda kaldı.'];
  const sheet = utils.aoa_to_sheet(cells);
  sheet['!merges'] = merges.map((own) => utils.decode_range(own));
  const book = utils.book_new();
  utils.book_append_sheet(book, sheet, 'Liste');
  for (const [bookType, name] of [['xlsx', 'a.xlsx'], ['xlsb', 'a.xlsb'], ['biff8', 'a.xls'], ['xlml', 'b.xls'], ['ods', 'a.ods']])
    assert.deepEqual(await open(write(book, { bookType, type: 'buffer' }), name), { rows: expected, notes }, name);
  // Without anything to fill there is nothing to tell.
  sheet['!merges'] = [utils.decode_range('A1:E1'), utils.decode_range('C2:D2')];
  assert.deepEqual((await open(write(book, { bookType: 'xlsx', type: 'buffer' }), 'a.xlsx'))[4], ['', '', 'Lamba', '200', '']);
  // On a web page a merged cell ends with its group of rows.
  const web = '<table><thead><tr><th>Şube<th>Ürün<th>Tutar<tbody><tr><td rowspan=9>Van<td>Masa<td>100<tr><td>Lamba<td>200<tbody><tr><td><td>Halı<td>50</table>';
  assert.deepEqual(await open(web, 'a.xls'), {
    rows: [['Şube', 'Ürün', 'Tutar'], ['Van', 'Masa', '100'], ['Van', 'Lamba', '200'], ['', 'Halı', '50']],
    notes: ['Birleşik hücrelerin yazısı kapladığı her satıra yazıldı.'],
  });
});

test('exchange formats keep their values as they are written', async () => {
  const dif = 'TABLE\r\n0,1\r\n"S"\r\nVECTORS\r\n0,2\r\n""\r\nTUPLES\r\n0,2\r\n""\r\nDATA\r\n0,0\r\n""\r\n-1,0\r\nBOT\r\n1,0\r\n"Şehir"\r\n1,0\r\n"Tarih"\r\n-1,0\r\nBOT\r\n1,0\r\n"a ""b"""\r\n0,03.11.2025\r\nV\r\n-1,0\r\nBOT\r\n0,12.5\r\nV\r\n0,1\r\nTRUE\r\n-1,0\r\nEOD\r\n';
  const rows = [['Şehir', 'Tarih'], ['a "b"', '03.11.2025'], ['12.5', 'TRUE']];
  assert.deepEqual(difRows(dif), rows);
  for (const name of ['eski.dif', 'eski.xls']) assert.deepEqual(await open(in1254(dif), name), rows);
  const sylk = 'ID;PWXL;N;E\r\nC;Y1;X1;K"Şehir"\r\nC;Y1;X2;K"Tutar"\r\nC;Y2;X1;K"Muğla"\r\nC;Y2;X2;K12.5\r\nE\r\n';
  for (const name of ['eski.slk', 'eski.xls']) assert.deepEqual(await open(in1254(sylk), name), [['Şehir', 'Tutar'], ['Muğla', '12.5']]);
  // This list only starts like SYLK. Excel itself stumbles over it.
  assert.deepEqual(await open('ID;Parça;Adet\r\n1;Vida;5\r\n', 'liste.xls'), [['ID', 'Parça', 'Adet'], ['1', 'Vida', '5']]);
  const archive = await prepare(file('MIME-Version: 1.0\r\nContent-Type: multipart/related; boundary="x"\r\n', 'arsiv.xls'));
  assert.match(archive.issue, /web arşivi/);
});

test('an encoding is only guessed when the letters speak for it', () => {
  const name = (...bytes) => encodingOf(Uint8Array.from(bytes));
  assert.equal(encodingOf(in1254('Türkiye’nin en güzel şehri')), 'windows-1254');
  assert.equal(encodingOf(in1254('25 °C, 4 m², “iyi” – 5 €')), 'windows-1254');
  assert.equal(encodingOf(Buffer.from('ığdır')), 'utf-8');
  assert.equal(encodingOf(Buffer.from('ığdır').subarray(0, 3), false), 'utf-8', 'cut inside a letter');
  assert.equal(encodingOf(Buffer.from('ığdır').subarray(0, 3)), null);
  // KÖY, Çay, Muğla and dağ in Turkish DOS, also between frames. A paragraph sign is one when it stands alone.
  assert.equal(name(75, 0x99, 89), 'ibm857');
  assert.equal(name(0x80, 97, 121), 'ibm857');
  assert.equal(name(77, 117, 0xa7, 108, 97), 'ibm857');
  assert.equal(name(0xba, 100, 97, 0xa7, 32, 0xba, 0xcd, 0xcd, 0xcd), 'ibm857');
  assert.equal(name(0xa7, 32, 53), 'windows-1254');
  // Zażółć and źle in Central European, fête in Western European.
  assert.equal(name(90, 97, 0xbf, 0xf3, 0xb3, 0xe6), null);
  assert.equal(name(97, 0xb3, 97, 32, 0x9f, 108, 101), null);
  assert.equal(name(102, 0xea, 116, 101), null);
  // A page may name what cannot be guessed, and a name that nobody knows changes nothing.
  assert.equal(decodeMarkup(Buffer.concat([Buffer.from('<meta charset="windows-1251">'), Buffer.from([0xcf, 0xf0])])), '<meta charset="windows-1251">Пр');
  assert.equal(decodeMarkup(Buffer.concat([Buffer.from('<meta charset=yok>'), Buffer.from([0xe9, 0xfe])])), '<meta charset=yok>éş');
});

test('lists of old DOS programs open with their letters', async () => {
  const LETTERS = { ç: 0x87, ğ: 0xa7, ı: 0x8d, ö: 0x94, ş: 0x9f, ü: 0x81, Ç: 0x80, Ğ: 0xa6, İ: 0x98, Ö: 0x99, Ş: 0x9e, Ü: 0x9a };
  const dos = (text) => Buffer.from(Array.from(text, (char) => LETTERS[char] ?? char.charCodeAt(0)));
  const list = 'Şehir;İsim\r\nMuğla;Gül Öz\r\nIğdır;Çağrı ÜNLÜ\r\n';
  for (const [text, name] of [[list, 'liste.csv'], [list, 'liste.txt'], ['Il;Ad\r\nMuğla;Ali\r\n', 'liste.csv'], [('No;Ad\r\n' + '1;Ali\r\n'.repeat(3000) + '2;Muğla\r\n'), 'uzun.csv']]) {
    const own = file(dos(text), name);
    const info = await sniff(own);
    assert.deepEqual([info.kind, info.encoding], ['table', 'ibm857'], name);
    assert.equal(await (await prepare(own, {}, info)).file.text(), text);
  }
});
