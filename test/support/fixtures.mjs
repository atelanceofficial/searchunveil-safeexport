// Synthetic documents, generated locally. Keep real user files out of tests.
import xlsx from 'xlsx';
import { ZipWriter, Uint8ArrayWriter, TextReader } from '@zip.js/zip.js/lib/zip-core-native.js';

export function workbook(type = 'xlsx', multi = false) {
  const book = xlsx.utils.book_new();
  for (const name of multi ? ['Ocak', 'Şubat'] : ['İller']) {
    const sheet = xlsx.utils.aoa_to_sheet([
      ['İl', 'Kod', 'Not'],
      [name === 'Ocak' ? 'Bursa' : 'İzmir', '001', '=3+4'],
      ['Ankara', '002', 'arda@example.test'],
    ]);
    xlsx.utils.book_append_sheet(book, sheet, name);
  }
  return xlsx.write(book, { bookType: type, type: 'buffer', compression: true });
}

/**
 * Three products as a program writes them, with rounded prices, a hidden row, a hidden column and a hidden sheet in
 * front. In an .xlsx one formula has no result, and `zeros` leaves a zero in its place.
 */
export function hiddenBook(type = 'xlsx', { zeros = false } = {}) {
  const sheet = xlsx.utils.aoa_to_sheet([
    ['Ürün', 'Adet', 'Fiyat', 'Toplam', 'Not'],
    ['Defter', 3, 12.5, 37.5, 'bir'],
    ['Kalem', 2, 0.45, 0.9, 'iki'],
    ['Silgi', 1, 99.95, 99.95, 'üç'],
  ]);
  sheet.C2.z = sheet.C3.z = sheet.C4.z = '#,##0';
  if (type === 'xlsx') sheet.D2 = zeros ? { t: 'n', v: 0, f: 'B2*C2' } : { t: 'z', f: 'B2*C2' };
  sheet['!rows'] = [, , { hidden: true }];
  sheet['!cols'] = [, , , , { hidden: true }];
  const book = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(book, xlsx.utils.aoa_to_sheet([['Eski'], [1]]), 'Taslak');
  xlsx.utils.book_append_sheet(book, sheet, 'Satış');
  book.Workbook = { Sheets: [{ Hidden: 1 }, { Hidden: 0 }] };
  const file = xlsx.write(book, { bookType: type, type: 'buffer', compression: true, cellStyles: true });
  if (!zeros) return file;
  const parts = xlsx.CFB.read(file, { type: 'buffer' });
  const main = xlsx.CFB.find(parts, '/xl/workbook.xml');
  main.content = Buffer.from(Buffer.from(main.content).toString('utf8').replace('</workbook>', '<calcPr calcId="124519" fullCalcOnLoad="1"/></workbook>'));
  return xlsx.CFB.write(parts, { fileType: 'zip', type: 'buffer' });
}
const words = (text) => `<table:table-cell office:value-type="string"><text:p>${text}</text:p></table:table-cell>`;
const row = (cells, own = '') => `<table:table-row${own}>${cells.join('')}</table:table-row>`;
/** A workbook as LibreOffice writes it, from the XML of its styles and of its sheets. */
function ods(styles, sheets, flat) {
  const document = (name, content) => `<?xml version="1.0"?><office:${name} xmlns:office="o" xmlns:table="t" xmlns:text="x" xmlns:style="s" xmlns:number="n">${content}</office:${name}>`;
  const body = `<office:automatic-styles>${styles}</office:automatic-styles><office:body><office:spreadsheet>${sheets}</office:spreadsheet></office:body>`;
  if (flat) return Buffer.from(document('document', body).replace('<office:document ', '<office:document office:mimetype="application/vnd.oasis.opendocument.spreadsheet" '));
  const parts = {
    mimetype: 'application/vnd.oasis.opendocument.spreadsheet',
    'META-INF/manifest.xml': '<manifest:manifest xmlns:manifest="m"/>',
    'styles.xml': document('document-styles', ''),
    'content.xml': document('document-content', body),
  };
  const { utils, write } = xlsx.CFB;
  const own = utils.cfb_new({ root: 'R' });
  for (const [name, text] of Object.entries(parts)) utils.cfb_add(own, '/' + name, Buffer.from(text));
  return write(own, { fileType: 'zip', type: 'buffer' });
}
/** Whole columns in one format: it stands at the column, and the cells only bring their value and their text. */
export function timesOds(flat = false) {
  const cell = (type, value, text) => `<table:table-cell office:value-type="${type}" office:${type}-value="${value}"><text:p>${text}</text:p></table:table-cell>`;
  const column = (name) => `<table:table-column table:default-cell-style-name="${name}"/>`;
  return ods(
    '',
    [
      `<table:table table:name="Zaman">${['ce1', 'ce2', 'ce3', 'ce4'].map(column).join('')}`,
      row(['Giriş', 'Süre', 'Ay önde', 'Uzun'].map(words)),
      row([cell('date', '2025-11-03T14:30:00', '03.11.2025 14:30'), cell('time', 'PT24H30M00S', '24:30'), cell('date', '2025-11-03', '11/3/2025'), cell('date', '2025-11-03', '3 Kasım 2025')]),
      row([cell('date', '2025-12-04T06:00:00', '04.12.2025 06:00'), cell('time', '-PT01H30M00S', '-1:30'), cell('date', '2025-12-04T06:00:00', '12/4/2025 6:00'), cell('date', '2025-12-04', '4 Aralık 2025')]),
      '</table:table>',
    ].join(''),
    flat,
  );
}
/** The same idea as LibreOffice writes it: the second row and the third column are hidden, and one formula is bare. */
export function hiddenOds() {
  const style = (name, display) =>
    `<style:style style:name="${name}" style:family="table"><style:table-properties table:display="${display}"/></style:style>`;
  const price = '<table:table-cell office:value-type="currency" office:value="1250.504"><text:p>1.250,50 ₺</text:p></table:table-cell>';
  const bare = '<table:table-cell table:formula="of:=[.B2]*2"/>';
  const columns = '<table:table-column table:number-columns-repeated="2"/><table:table-column table:visibility="collapse"/>';
  const sheets = [
    `<table:table table:name="Eski" table:style-name="ta2">${row([words('x')])}</table:table>`,
    `<table:table table:name="Satış" table:style-name="ta1">${columns}`,
    row(['Ürün', 'Fiyat', 'Not'].map(words)),
    row([words('Defter'), price, words('bir')], ' table:visibility="filter"'),
    row([words('Kalem'), bare]),
    '</table:table>',
  ].join('');
  return ods(style('ta1', true) + style('ta2', false), sheets);
}
/** Text in Windows-1254, the letters of Turkish programs from before Unicode. */
const TURKISH = new TextDecoder('windows-1254').decode(Uint8Array.from({ length: 256 }, (_, i) => i));
export const in1254 = (text) => Buffer.from(Array.from(text, (char) => TURKISH.indexOf(char)));

/**
 * A dBase file. `fields` are `[name, type, length, decimals, flags]`, a value is a text or the bytes themselves, and a row
 * with `isDeleted` is marked as deleted. `told` is the number of rows its header names.
 */
export function dbaseOf(fields, rows, { version = 3, page = 0, encode = in1254, told = rows.length } = {}) {
  const isFox = version >= 0x30 && version <= 0x32;
  const head = Buffer.alloc(32 + 32 * fields.length + 1 + (isFox ? 263 : 0));
  head.set([version, 125, 11, 3]);
  head.writeUInt32LE(told, 4);
  head.writeUInt16LE(head.length, 8);
  head.writeUInt16LE(1 + fields.reduce((sum, [, , length]) => sum + length, 0), 10);
  head[29] = page;
  fields.forEach(([name, type, length, decimals = 0, flags = 0], i) => {
    head.write(name, 32 + 32 * i, 'latin1');
    head[43 + 32 * i] = type.charCodeAt(0);
    head.set([length % 256, decimals || length >> 8, flags], 48 + 32 * i);
  });
  head[32 + 32 * fields.length] = 13;
  const field = (value, [, type, length]) => {
    const bytes = Buffer.isBuffer(value) ? value : encode(value);
    const rest = Buffer.alloc(Math.max(0, length - bytes.length), 32);
    return Buffer.concat('NF'.includes(type) ? [rest, bytes] : [bytes, rest]).subarray(0, length);
  };
  const lines = rows.flatMap((row) => [Buffer.from(row.isDeleted ? '*' : ' '), ...row.map((value, i) => field(value, fields[i]))]);
  return Buffer.concat([head, ...lines, Buffer.from([26])]);
}
/** The same with nothing but texts of 20 characters. */
export const dbase = ([names, ...rows], options) => dbaseOf(names.map((name) => [name, 'C', 20]), rows, options);

/** A workbook as programs for Excel 4 and 5 wrote it: a bare stream of records, with one byte for a letter. */
export function oldBook(rows, version, page) {
  const words = (...all) => Buffer.from(Uint16Array.from(all).buffer);
  const record = (id, data = Buffer.alloc(0)) => Buffer.concat([words(id, data.length), data]);
  const start = version === 5 ? record(0x0809, words(0x0500, 16, 0, 0)) : record(0x0409, words(0x0400, 16, 0));
  const cells = rows.flatMap((row, r) => row.map((text, c) => record(0x0204, Buffer.concat([words(r, c, 0, text.length), in1254(text)]))));
  return Buffer.concat([start, ...(page ? [record(0x42, words(page))] : []), ...cells, record(0x0a)]);
}

export async function zip(files) {
  const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
  for (const [name, text] of Object.entries(files))
    await writer.add(name, new TextReader(text), { level: name === 'mimetype' ? 0 : 6 });
  return Buffer.from(await writer.close());
}

export function pdf(text = 'Hello Atelance') {
  const stream = 'BT /F1 12 Tf 50 120 Td (' + text + ') Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 500 300] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let data = '%PDF-1.4\n';
  let table = 'xref\n0 6\n0000000000 65535 f \n';
  for (const [i, value] of objects.entries()) {
    table += String(data.length).padStart(10, '0') + ' 00000 n \n';
    data += i + 1 + ' 0 obj\n' + value + '\nendobj\n';
  }
  return Buffer.from(
    data + table + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + data.length + '\n%%EOF\n',
  );
}

export const docx = () =>
  zip({
    'word/document.xml':
      '<w:document xmlns:w="urn:word"><w:body><w:p><w:r><w:t>Merhaba </w:t></w:r><w:r><w:t>Çağrı &amp; İpek</w:t></w:r></w:p><w:p><w:r><w:t>=12</w:t></w:r></w:p></w:body></w:document>',
  });
export const image = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
  'base64',
);
export const xml =
  '<items><item id="001"><Ad>İpek</Ad><Not>selam</Not></item><item id="002"><Ad>Öykü</Ad><Not>=2</Not></item></items>';
export const dataFile = (name, data, mimeType = 'application/octet-stream') => ({
  name,
  mimeType,
  buffer: Buffer.from(data),
});
