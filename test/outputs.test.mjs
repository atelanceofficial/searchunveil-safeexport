import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { crc32 as referenceCrc, inflateRawSync } from 'node:zlib';
import { exportChunks, FORMATS, SQL_DIALECTS } from '../app/engine/formats/index.js';
import { readDateCell, readNumberCell, uniqueNames } from '../app/engine/formats/cells.js';
import { escapeCell } from '../app/engine/formats/markdown.js';
import { tableName } from '../app/engine/formats/sql.js';
import { createStyles, dateFormat, numberFormat } from '../app/engine/formats/styles.js';
import { sheetName } from '../app/engine/formats/xlsx.js';
import { crc32, zipChunks } from '../app/engine/formats/zip.js';
import { openTable, outputRows, reviseTable } from '../app/engine/table.js';

// Reading archives, XML and workbooks back, strictly and without the code under test.

async function bytesOf(stream) {
  const parts = [];
  for await (const chunk of stream) parts.push(Buffer.from(chunk));
  return Buffer.concat(parts);
}
const textOf = async (stream) => (await bytesOf(stream)).toString('utf8');

/** Values that do not fit into a field of the archive stand in an extra field with the number 1. */
function wideFields(extra) {
  for (let at = 0; at < extra.length; at += 4 + extra.readUInt16LE(at + 2))
    if (extra.readUInt16LE(at) === 1) {
      const body = extra.subarray(at + 4, at + 4 + extra.readUInt16LE(at + 2));
      return Array.from({ length: body.length / 8 }, (_, i) => Number(body.readBigUInt64LE(i * 8)));
    }
  return [];
}

function unzip(file) {
  const end = file.length - 22;
  assert.equal(file.readUInt32LE(end), 0x06054b50, 'dizin sonu');
  let [count, size, start] = [file.readUInt16LE(end + 10), file.readUInt32LE(end + 12), file.readUInt32LE(end + 16)];
  let directoryEnd = end;
  if (count === 0xffff || size === 0xffffffff || start === 0xffffffff) {
    assert.equal(file.readUInt32LE(end - 20), 0x07064b50, 'ZIP64 yer bildirimi');
    const wide = Number(file.readBigUInt64LE(end - 12));
    assert.equal(file.readUInt32LE(wide), 0x06064b50, 'ZIP64 dizin sonu');
    [count, size, start] = [32, 40, 48].map((at) => Number(file.readBigUInt64LE(wide + at)));
    directoryEnd = wide;
  }
  assert.equal(start + size, directoryEnd);
  const entries = new Map();
  let expected = 0;
  let at = start;
  for (let i = 0; i < count; i++) {
    assert.equal(file.readUInt32LE(at), 0x02014b50);
    const crc = file.readUInt32LE(at + 16);
    const nameEnd = at + 46 + file.readUInt16LE(at + 28);
    const extra = file.subarray(nameEnd, nameEnd + file.readUInt16LE(at + 30));
    const wide = wideFields(extra);
    const field = (place) =>
      file.readUInt32LE(at + place) === 0xffffffff ? wide.shift() : file.readUInt32LE(at + place);
    const [full, packed, offset] = [field(24), field(20), field(42)];
    assert.equal(wide.length, 0, 'gereksiz ZIP64 değeri');
    const name = file.toString('utf8', at + 46, nameEnd);
    assert.equal(offset, expected, 'girdiler arasında boşluk');

    assert.equal(file.readUInt32LE(offset), 0x04034b50);
    const localName = offset + 30 + file.readUInt16LE(offset + 26);
    assert.equal(file.toString('utf8', offset + 30, localName), name);
    const body = localName + file.readUInt16LE(offset + 28);
    const isLarge = wideFields(file.subarray(localName, body)).length === 2;
    const data = inflateRawSync(file.subarray(body, body + packed));
    assert.equal(data.length, full);
    assert.equal(referenceCrc(data), crc);
    const tail = body + packed;
    assert.equal(file.readUInt32LE(tail), 0x08074b50);
    assert.equal(file.readUInt32LE(tail + 4), crc);
    const told = [0, 1].map((n) =>
      isLarge ? Number(file.readBigUInt64LE(tail + 8 + n * 8)) : file.readUInt32LE(tail + 8 + n * 4),
    );
    assert.deepEqual(told, [packed, full]);
    expected = tail + (isLarge ? 24 : 16);
    assert.ok(!entries.has(name));
    entries.set(name, data);
    at = nameEnd + extra.length + file.readUInt16LE(at + 32);
  }
  assert.equal(expected, start);
  assert.equal(at, directoryEnd);
  return entries;
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"' };
const plainText = (raw) =>
  raw.replace(/&(\w*);?/g, (all, name) => {
    assert.ok(NAMED[name] && all.endsWith(';'), 'bilinmeyen varlık ' + all);
    return NAMED[name];
  });
/** Yields `{ open, close, attributes, text }` and fails on anything that is not well-formed. */
function* readXml(bytes) {
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  assert.ok(source.startsWith('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'));
  assert.doesNotMatch(source, /[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u, 'XML dışı karakter');
  const stack = [];
  const token = /<(\/?)([\w:]+)((?:\s[\w:]+="[^"<]*")*)\s*(\/?)>|([^<]+)/gy;
  token.lastIndex = source.indexOf('\n') + 1;
  while (token.lastIndex < source.length) {
    const from = token.lastIndex;
    const found = token.exec(source);
    assert.ok(found, 'bozuk XML: ' + source.slice(from, from + 80));
    const [, slash, name, list, empty, text] = found;
    if (text !== undefined) {
      yield { text: plainText(text) };
      continue;
    }
    if (slash) assert.equal(stack.pop(), name);
    else {
      const pairs = Array.from(list.matchAll(/([\w:]+)="([^"]*)"/g), ([, key, value]) => [key, plainText(value)]);
      assert.equal(new Set(pairs.map(([key]) => key)).size, pairs.length);
      yield { open: name, attributes: Object.fromEntries(pairs) };
      if (!empty) stack.push(name);
    }
    if (slash || empty) yield { close: name };
  }
  assert.equal(stack.length, 0);
}
const elements = (bytes, name) =>
  Array.from(readXml(bytes))
    .filter(({ open }) => open === name)
    .map(({ attributes }) => attributes);

const unescapeX = (text) => text.replace(/_x([\da-f]{4})_/gi, (_, code) => String.fromCharCode(parseInt(code, 16)));
function columnNumber(letters) {
  let n = 0;
  for (const letter of letters) n = n * 26 + letter.charCodeAt(0) - 64;
  return n;
}

const BUILT_IN = { 0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 49: '@' };
/** `[{ name, cells: Map<'A1', { type, value, format }>, rows, filter, dimension, widths }]` */
function readWorkbook(file) {
  const entries = unzip(file);
  const styles = Array.from(readXml(entries.get('xl/styles.xml')));
  const codes = new Map(Object.entries(BUILT_IN));
  const formats = [];
  let inCells = false;
  for (const { open, close, attributes } of styles) {
    if (open === 'numFmt') codes.set(attributes.numFmtId, attributes.formatCode);
    if (open === 'cellXfs') inCells = true;
    if (close === 'cellXfs') inCells = false;
    if (open === 'xf' && inCells) formats.push(codes.get(attributes.numFmtId));
  }
  assert.ok(formats.every(Boolean));
  const targets = new Map(
    elements(entries.get('xl/_rels/workbook.xml.rels'), 'Relationship').map((r) => [r.Id, r.Target]),
  );
  const types = new Set(elements(entries.get('[Content_Types].xml'), 'Override').map(({ PartName }) => PartName));
  for (const name of entries.keys())
    assert.ok(name.endsWith('.rels') || name.startsWith('[') || types.has('/' + name), name);
  const sheets = elements(entries.get('xl/workbook.xml'), 'sheet');
  assert.equal(new Set(sheets.map(({ name }) => name.toLowerCase())).size, sheets.length);
  return sheets.map((sheet) => {
    assert.match(sheet.name, /^(?!')[^\\/?*[\]:]{1,31}(?<!')$/u);
    const out = { name: sheet.name, cells: new Map(), rows: 0, filter: null, dimension: null, widths: [] };
    let cell = null;
    let place = 0;
    for (const { open, close, attributes, text } of readXml(entries.get('xl/' + targets.get(sheet['r:id'])))) {
      if (open === 'row') {
        assert.ok(Number(attributes.r) === out.rows + 1 && attributes.r <= 1048576);
        out.rows++;
        place = 0;
      } else if (open === 'c') {
        const [, letters, row] = /^([A-Z]{1,3})(\d+)$/.exec(attributes.r);
        assert.ok(Number(row) === out.rows && columnNumber(letters) > place && columnNumber(letters) <= 16384);
        place = columnNumber(letters);
        assert.ok(formats[attributes.s]);
        cell = { type: attributes.t ?? 'n', value: '', format: formats[attributes.s] };
        out.cells.set(attributes.r, cell);
      } else if (open === 'col') out.widths.push(Number(attributes.width));
      else if (open === 'autoFilter') out.filter = attributes.ref;
      else if (open === 'dimension') out.dimension = attributes.ref;
      else assert.notEqual(open, 'f', 'formül');
      if (text !== undefined && cell) cell.value += text;
      if (close !== 'c') continue;
      if (cell.type === 'inlineStr') {
        cell.value = unescapeX(cell.value);
        assert.ok(cell.value.length <= 32767);
      } else {
        assert.match(cell.value, /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/);
        cell.value = Number(cell.value);
      }
      cell = null;
    }
    return out;
  });
}

// Tables

const open = (rows, patch) =>
  openTable({ data: rows }).then((table) =>
    patch ? reviseTable({ table, options: { ...table.options, ...patch } }) : table,
  );
async function finishedRows(table) {
  const rows = [];
  for await (const batch of outputRows(table)) rows.push(...batch);
  return rows;
}
const written = (table, format, options, run) => textOf(exportChunks(table, format, options, run));
const workbook = async (table, options, run) => readWorkbook(await bytesOf(exportChunks(table, 'xlsx', options, run)));
const json = async (table) => JSON.parse(await written(table, 'json'));
const quoted = (name) => `"${name.replaceAll('"', '""')}"`;
/** Runs the script in a real database: `{ columns: [[name, type]], rows }`. */
async function database(table, options) {
  const db = new DatabaseSync(':memory:');
  db.exec(await written(table, 'sql', options));
  const [{ name }] = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
  const columns = db.prepare(`PRAGMA table_info(${quoted(name)})`).all();
  const rows = db.prepare(`SELECT * FROM ${quoted(name)} ORDER BY rowid`).all();
  db.close();
  return {
    name,
    columns: columns.map((column) => [column.name, column.type]),
    rows: rows.map((row) => Object.values(row)),
  };
}
const sqlTypes = (script) =>
  Array.from(script.matchAll(/^ {2}["`].*?["`] ([A-Z][^\n]*?),?$/gm), ([, type]) => type.replace(', --', ' --'));

const readHtml = (page) =>
  Array.from(page.matchAll(/<tr>(.*?)<\/tr>/gs), ([, row]) =>
    Array.from(row.matchAll(/<t[dh][^>]*>([^<]*)<\/t[dh]>/g), ([, text]) => plainText(text)),
  );
const readMarkdown = (text) =>
  text
    .trimEnd()
    .split('\n')
    .map((line) =>
      Array.from(line.matchAll(/\| ((?:\\.|[^|\\])*?) (?=\|)/g), ([, cell]) =>
        cell
          .trim()
          .replaceAll('<br>', '\n')
          .replace(/\\([^\p{L}\p{N}\s])/gu, '$1')
          .replace(/&(amp|lt|gt);/g, (_, name) => NAMED[name]),
      ),
    );

// prettier-ignore
const NASTY = [
  '=1+1', '+SUM(A1)', '-1+1|cmd', '@import', '\t=1', "'başta", '_x0041_', '_x000D_', '_x005F_x0041_',
  '__x0041__', '_X0041_',
  ']]>', '<![CDATA[x]]>', '</t></is></c><f>1</f>', '&lt;', '&amp;amp;', '<script>alert(1)</script>',
  '"tırnak"', "O'Brien",
  "'; DROP TABLE x; --", '\\', '\\\\', "\\'", 'a\\|b', 'a|b', '||', '`kod`', '*a* **b** _c_ ~~d~~', '[bağ](http://x)',
  '![r](x)', '$a$ ve $b$', '$5', 'snake_case', '__x__', 'iki\nsatır', '\n',
  'son\n', '\u0001\u0008\u000b\u001f', '\u007f\u0085',
  '\u200f\u202eters\u202c', '\ufffe\uffff', '👩‍👩‍👧 𝒳', 'e\u0301', '12345678901234567890', '0012', '1e5',
  '-- yorum', '/* */', '${a}', '%s',
  '  boşluklu  ', '', ' ', '__proto__', 'null', '<br>', '3) madde', 'x'.repeat(5000),
];

test('zor metinler her biçimden eksiksiz geri okunur', async () => {
  const header = ['Metin', 'No'];
  const table = await open([header, ...NASTY.map((text, i) => [text, 'satır ' + i])]);
  const texts = (rows) => rows.map(([text]) => text);

  const [sheet] = await workbook(table);
  assert.deepEqual(
    NASTY.map((_, i) => sheet.cells.get('A' + (i + 2))?.value ?? ''),
    NASTY,
  );
  assert.equal(sheet.cells.get('A2').format, '@');
  assert.equal(sheet.cells.get('A2').type, 'inlineStr');

  assert.deepEqual(
    (await json(table)).map((row) => row.Metin),
    NASTY,
  );
  const lines = (await written(table, 'jsonl')).split('\n');
  assert.equal(lines.pop(), '');
  assert.deepEqual(
    lines.map((line) => JSON.parse(line).Metin),
    NASTY,
  );

  assert.deepEqual(texts((await database(table)).rows), NASTY);
  assert.deepEqual(texts(readHtml(await written(table, 'html')).slice(1)), NASTY);
  const markdown = readMarkdown(await written(table, 'md'));
  assert.equal(markdown.length, NASTY.length + 2);
  assert.ok(markdown.every((row) => row.length === 2));
  assert.deepEqual(
    texts(markdown.slice(2)),
    NASTY.map((text) => text.trim()),
  );
});

test('satır sonu, NUL ve eşi olmayan vekil karakter dosyayı bozmaz', async () => {
  const values = ['a\r\nb\rc', 'x\0y', 'tek \ud83d', '\udc00 tek', 'iki \ud83d\ud83d\ude00'];
  const table = await open([['Metin'], ...values.map((value) => [value])]);
  const [sheet] = await workbook(table);
  const cells = values.map((_, i) => sheet.cells.get('A' + (i + 2)).value);
  assert.deepEqual(cells, ['a\nb\nc', ...values.slice(1)]);
  assert.deepEqual(
    (await json(table)).map((row) => row.Metin),
    values,
  );
  assert.deepEqual(
    (await database(table)).rows.map(([text]) => text),
    values.map((v) => v.replace('\0', '\ufffd').toWellFormed()),
  );
  const page = await written(table, 'html');
  assert.ok(!page.includes('\0'));
  assert.equal(readMarkdown(await written(table, 'md')).length, values.length + 2);
});

test('ters bölü çizgisi her SQL lehçesinde doğru kaçırılır', async () => {
  const table = await open([['Metin`"'], ["\\'; DROP TABLE x; --"], ['C:\\yol\\']]);
  const mysql = await written(table, 'sql', { dialect: 'mysql' });
  assert.ok(mysql.includes("('\\\\''; DROP TABLE x; --'),\n('C:\\\\yol\\\\')"));
  assert.ok(mysql.includes('`Metin``"` LONGTEXT'));
  assert.ok(mysql.indexOf('START TRANSACTION') > mysql.indexOf('CREATE TABLE'));
  const postgres = await written(table, 'sql', { dialect: 'postgres' });
  assert.ok(postgres.includes("('\\''; DROP TABLE x; --'),\n('C:\\yol\\')"));
  assert.ok(postgres.includes('SET standard_conforming_strings = on;'));
  assert.ok(postgres.includes('"Metin`""" TEXT'));
  assert.deepEqual(
    SQL_DIALECTS.map(({ key }) => key),
    ['standard', 'postgres', 'mysql'],
  );
});

test('başlıklar tekil, boşlar adlandırılmış ve zararsızdır', async () => {
  const header = [
    'Ad',
    'ad',
    'Ad',
    '',
    '  ',
    'Sütun 4',
    'x"; DROP TABLE t; --',
    '<b>|`',
    '__proto__',
    'İl\nçe',
    'ç'.repeat(80),
    'ç'.repeat(80),
    '👩',
  ];
  const table = await open([header, header.map((_, i) => 'v' + i)]);
  const [row] = await json(table);
  assert.equal(Object.keys(row).length, header.length);
  assert.deepEqual(
    Object.values(row),
    header.map((_, i) => 'v' + i),
  );
  assert.deepEqual(Object.keys(row).slice(0, 6), ['Ad', 'ad', 'Ad 2', 'Sütun 4', 'Sütun 5', 'Sütun 4 2']);

  const { columns, rows } = await database(table);
  assert.deepEqual(rows, [header.map((_, i) => 'v' + i)]);
  const names = columns.map(([name]) => name);
  assert.deepEqual(names.slice(0, 3), ['Ad', 'ad 2', 'Ad 3']);
  assert.ok(
    names.every(
      (name) => Buffer.byteLength(name) <= 63 && name.trim() === name && !/[\n\u{10000}-\u{10ffff}]/u.test(name),
    ),
  );
  assert.equal(names.at(-1), 'Sütun 13');

  assert.equal(readHtml(await written(table, 'html'))[0][7], '<b>|`');
  const markdown = readMarkdown(await written(table, 'md'));
  assert.equal(markdown[0][7], '<b>|`');
  assert.equal(markdown[0][9], 'İl\nçe');
  const [sheet] = await workbook(table);
  assert.equal(sheet.cells.get('C1').value, 'Ad');
  assert.equal(sheet.cells.has('A3'), false);
  assert.deepEqual(uniqueNames(['a', 'a 2', 'a', 'a']), ['a', 'a 2', 'a 3', 'a 4']);
});

test('uzun başlık Markdown satırlarını şişirmez', async () => {
  const text = await written(
    await open([
      ['B'.repeat(3000), 'x'],
      ['1', '2'],
      ['3', '4'],
    ]),
    'md',
  );
  assert.ok(text.length < 3400);
});

test('yalnız başlık olan ve hiç başlığı olmayan tablolar', async () => {
  const empty = await open([['Ad', 'Tutar']], { hasHeaders: true });
  assert.deepEqual(await json(empty), []);
  assert.equal(await written(empty, 'jsonl'), '');
  assert.deepEqual((await database(empty)).columns, [
    ['Ad', 'TEXT'],
    ['Tutar', 'TEXT'],
  ]);
  const [sheet] = await workbook(empty);
  assert.deepEqual([sheet.rows, sheet.filter, sheet.cells.get('B1').value], [1, 'A1:B1', 'Tutar']);
  assert.equal(readMarkdown(await written(empty, 'md')).length, 2);
  assert.match(await written(empty, 'html'), /<p>0 satır, 2 sütun<\/p>/);

  const bare = await open(
    [
      ['Ad', '5'],
      ['Ali', '7'],
    ],
    { hasHeaders: false },
  );
  assert.deepEqual(await json(bare), [
    { 'Sütun 1': 'Ad', 'Sütun 2': 5 },
    { 'Sütun 1': 'Ali', 'Sütun 2': 7 },
  ]);
  const [plain] = await workbook(bare);
  assert.deepEqual([plain.rows, plain.filter, plain.cells.get('B1').value], [2, null, 5]);
  assert.deepEqual((await database(bare)).rows, [
    ['Ad', 5],
    ['Ali', 7],
  ]);
  assert.equal(readHtml(await written(bare, 'html')).length, 3);
});

const cellsOf = (sheet, column, count) =>
  Array.from({ length: count }, (_, i) => {
    const cell = sheet.cells.get(column + (i + 2));
    return cell && [cell.value, cell.format];
  });

test('sayılar değerini ve görünüşünü korur', async () => {
  const values = [
    ['1.250,50', 1250.5, '#,##0.00'],
    ['0,5', 0.5, '#,##0.0'],
    ['-7', -7, '#,##0'],
    ['1500', 1500, '0'],
    ['0,0000001', 1e-7, '#,##0.0000000'],
    ['999.999.999.999.999', 999999999999999, '#,##0'],
    ['12345678901234567890', '12345678901234567890', '@'],
    ['0,12345678901234567', '0,12345678901234567', '@'],
    ['007', '007', '@'],
    ['(5', '(5', '@'],
    ['--5', '--5', '@'],
    ['5\n100', '5\n100', '@'],
    ['532 123 45 67', '532 123 45 67', '@'],
    ['yok', 'yok', 'General'],
    ['', undefined],
  ];
  const table = await open([['Sayı'], ...values.map(([text]) => [text])]);
  // The type comes from the first 400 values, so stray cells can turn up in a column of numbers at any time.
  table.types[0] = { kind: 'number', style: 'tr' };
  const [sheet] = await workbook(table);
  assert.deepEqual(
    cellsOf(sheet, 'A', values.length),
    values.map(([, value, format]) => (value === undefined ? undefined : [value, format])),
  );
  assert.deepEqual(
    (await json(table)).map((row) => row.Sayı),
    values.map(([, value]) => value ?? null),
  );
  // A single stray word makes the whole column text in a database.
  const { columns, rows } = await database(table);
  assert.equal(columns[0][1], 'TEXT');
  assert.deepEqual(
    rows.map(([text]) => text),
    values.map(([text]) => text),
  );
});

test('yüzde ve para sütunlarında aykırı hücre birimini yitirmez', async () => {
  const many = (value, n = 40) => Array.from({ length: n }, () => value);
  const rows = [
    ['Oran', 'Tutar'],
    ['%4,8', '₺1.250,50'],
    ['%100', '-₺5,25'],
    ['12,5 %', '(₺10,00)'],
    ['7', '$20'],
    ['', '15 TL'],
    ...many(['%1', '₺3']),
  ];
  const table = await open(rows);
  assert.deepEqual(
    table.types.map(({ kind }) => kind),
    ['number', 'number'],
  );
  const [sheet] = await workbook(table);
  assert.deepEqual(cellsOf(sheet, 'A', 5), [[0.048, '%0.0'], [1, '%0'], [0.125, '0.0 %'], [7, '0'], undefined]);
  assert.deepEqual(cellsOf(sheet, 'B', 5), [
    [1250.5, '"₺"#,##0.00'],
    [-5.25, '"₺"#,##0.00'],
    [-10, '"₺"#,##0.00;("₺"#,##0.00)'],
    [20, '"$"#,##0'],
    [15, '#,##0" TL"'],
  ]);

  const same = await json(await open([['Tutar'], ...many(['₺3'], 600), ['$20'], ['15 TL'], ['4']]));
  assert.deepEqual(
    same.slice(-4).map(({ Tutar }) => Tutar),
    [3, '$20', 15, '4'],
  );
  const typed = await written(await open([['Tutar'], ['₺1.250,50'], ['(₺10)'], ['']]), 'sql');
  assert.match(typed, /"Tutar" NUMERIC\(18, 2\) -- ₺\n/);
  assert.match(typed, /\(1250\.50\),\n\(-10\),\n\(NULL\);/);
  assert.deepEqual(sqlTypes(await written(table, 'sql')), ['TEXT', 'TEXT']);
});

test('sayı okuma: basamaklar, gruplar ve işaretler', () => {
  const read = (text, style = 'tr') => {
    const cell = readNumberCell(text, style);
    return cell && [cell.value, cell.digits, cell.fraction, cell.grouped, numberFormat(cell)];
  };
  assert.deepEqual(read('1.234'), [1234, '1234', '', true, '#,##0']);
  assert.deepEqual(read('1.234', 'en'), [1.234, '1', '234', false, '0.000']);
  assert.deepEqual(read('1 234,50'), [1234.5, '1234', '50', true, '#,##0.00']);
  assert.deepEqual(read('+5'), [5, '5', '', false, '+0;-0']);
  assert.deepEqual(read('−5'), [-5, '5', '', false, '0']);
  assert.deepEqual(read('123456789012,3450000'), [123456789012.345, '123456789012', '3450000', false, '0.000']);
  for (const text of ['₺5 TL', '5)', '+-5', '00', '1.2.3', '1234567890123456', ''])
    assert.equal(read(text), null, text);
});

test('tarihler: 1900 sınırı, saat dilimi ve kesirli saniye', async () => {
  const values = [
    ['01.03.1900', 61, 'dd"."mm"."yyyy'],
    ['28.02.1900', '28.02.1900', '@'],
    ['01.01.0050', '01.01.0050', '@'],
    ['31.12.9999', 2958465, 'dd"."mm"."yyyy'],
    ['1/2/25', 45689, 'd"/"m"/"yy'],
    ['2025-11-03T10:15:00+03:00', 45964 + 36900 / 86400, 'yyyy-mm-dd"T"hh:mm:ss"+03:00"'],
    ['2025-11-03 10:15:00.250', 45964 + 36900.25 / 86400, 'yyyy-mm-dd hh:mm:ss.000'],
    ['2025-11-03 10:15:00.1234', '2025-11-03 10:15:00.1234', '@'],
    ['3 Kasım 2025', 45964, '[$-41F]d mmmm yyyy'],
    ['31.02.2025', '31.02.2025', '@'],
    ['2025-11-03T10:15:00+99:99', '2025-11-03T10:15:00+99:99', '@'],
  ];
  const table = await open([
    ['Tarih'],
    ...values.map(([text]) => [text]),
    ...Array.from({ length: 60 }, () => ['03.11.2025']),
  ]);
  assert.equal(table.types[0].kind, 'date');
  const [sheet] = await workbook(table);
  for (const [i, [text, value, format]] of values.entries()) {
    const cell = sheet.cells.get('A' + (i + 2));
    if (typeof value === 'number') assert.ok(Math.abs(cell.value - value) < 1e-8, `${text}: ${cell.value}`);
    else assert.equal(cell.value, value);
    assert.equal(cell.format, format, text);
  }
  assert.deepEqual(
    (await json(table)).slice(0, values.length).map(({ Tarih }) => Tarih),
    [
      '1900-03-01',
      '1900-02-28',
      '0050-01-01',
      '9999-12-31',
      '2025-02-01',
      '2025-11-03T10:15:00+03:00',
      '2025-11-03T10:15:00.250',
      '2025-11-03T10:15:00.1234',
      '2025-11-03',
      '31.02.2025',
      '2025-11-03T10:15:00+99:99',
    ],
  );
  assert.equal(dateFormat(readDateCell('Nov 3, 2025', 'dmy'), 'dmy'), '[$-409]mmm d", "yyyy');
});

test('SQL tarih türleri lehçeye uyar, sığmayan sütun metin kalır', async () => {
  const table = await open([
    ['Gün', 'An', 'Dilimli', 'Eski', 'Karışık'],
    ['03.11.2025', '2025-11-03 10:15:00.250', '2025-11-03T10:15:00+0300', '01.01.0050', '2025-11-03T10:00:00Z'],
    ['', '2025-11-04', '2025-11-04T00:00:00Z', '02.01.2025', '2025-11-03T10:00:00'],
  ]);
  const postgres = await written(table, 'sql', { dialect: 'postgres' });
  assert.deepEqual(sqlTypes(postgres), ['DATE', 'TIMESTAMP', 'TIMESTAMP WITH TIME ZONE', 'TEXT', 'TEXT']);
  assert.ok(
    postgres.includes(
      "('2025-11-03', '2025-11-03 10:15:00.250', '2025-11-03 10:15:00+03:00', '01.01.0050', '2025-11-03T10:00:00Z')",
    ),
  );
  assert.ok(postgres.includes("(NULL, '2025-11-04 00:00:00', '2025-11-04 00:00:00Z'"));
  assert.deepEqual(sqlTypes(await written(table, 'sql', { dialect: 'mysql' })), [
    'DATE',
    'DATETIME(3)',
    'LONGTEXT',
    'LONGTEXT',
    'LONGTEXT',
  ]);
});

test('evet ve hayır Excel’de yazıldığı gibi kalır, veri biçimlerinde değer olur', async () => {
  const table = await open([
    ['Aktif', 'Açık'],
    ['Evet', 'true'],
    ['Hayır', 'FALSE'],
    ['', ''],
  ]);
  const [sheet] = await workbook(table);
  assert.deepEqual(
    ['A2', 'A3', 'B2', 'B3'].map((at) => sheet.cells.get(at)).map(({ type, value }) => [type, value]),
    [
      ['inlineStr', 'Evet'],
      ['inlineStr', 'Hayır'],
      ['b', 1],
      ['b', 0],
    ],
  );
  assert.deepEqual(await json(table), [
    { Aktif: true, Açık: true },
    { Aktif: false, Açık: false },
    { Aktif: null, Açık: null },
  ]);
  const { columns, rows } = await database(table);
  assert.deepEqual(
    [columns[0][1], rows],
    [
      'BOOLEAN',
      [
        [1, 1],
        [0, 0],
        [null, null],
      ],
    ],
  );
});

test('her maske türü her biçimde uygulanır', async () => {
  const secrets = ['ali.veli@atelance.test', '10000000146', '1.250,50', '03.11.1985'];
  const source = await openTable({ data: [['E-posta', 'TCKN', 'Maaş', 'Doğum'], secrets, [...secrets]] });
  for (const mode of ['full', 'partial', 'alias']) {
    const masks = new Map(source.options.columns.map((column) => [column, mode]));
    const table = await reviseTable({ table: source, options: { ...source.options, masks } });
    const [, shown] = await finishedRows(table);
    assert.ok(shown.every((text, i) => text !== secrets[i]));
    assert.deepEqual(Object.values((await json(table))[1]), shown);
    const [sheet] = await workbook(table);
    assert.deepEqual(
      ['A', 'B', 'C', 'D'].map((letter) => sheet.cells.get(letter + '2').value),
      shown,
    );
    const { columns, rows } = await database(table);
    assert.deepEqual([columns.map(([, type]) => type), rows[0]], [['TEXT', 'TEXT', 'TEXT', 'TEXT'], shown]);
    for (const { key } of FORMATS) {
      const bytes = await bytesOf(exportChunks(table, key));
      const text = key === 'xlsx' ? Array.from(unzip(bytes).values()).join('\n') : bytes.toString();
      for (const secret of secrets) assert.ok(!text.includes(secret), `${mode} ${key} ${secret}`);
    }
  }
  const byRule = await reviseTable({ table: source, options: { ...source.options, personal: 1023, mode: 'full' } });
  assert.equal((await json(byRule))[0]['E-posta'], '[GİZLİ]');
});

test('sıralı, süzülmüş ve tekilleştirilmiş tablo sırasını korur', async () => {
  const rows = [
    ['Ad', 'Puan'],
    ['c', '3'],
    ['a', '10'],
    ['b', '3'],
    ['c', '3'],
    ['d', '50'],
    ['', ''],
  ];
  const table = await open(rows, {
    unique: true,
    dropEmpty: true,
    filters: [{ column: 1, op: 'lt', value: '40' }],
    sort: { column: 1, descending: true },
    columns: [1, 0],
  });
  const expected = await finishedRows(table);
  assert.deepEqual(expected, [
    ['Puan', 'Ad'],
    ['10', 'a'],
    ['3', 'c'],
    ['3', 'b'],
  ]);
  assert.deepEqual(await json(table), [
    { Puan: 10, Ad: 'a' },
    { Puan: 3, Ad: 'c' },
    { Puan: 3, Ad: 'b' },
  ]);
  assert.deepEqual((await database(table)).rows, [
    [10, 'a'],
    [3, 'c'],
    [3, 'b'],
  ]);
  const [sheet] = await workbook(table);
  assert.deepEqual([sheet.dimension, sheet.filter, sheet.cells.get('A2').value], ['A1:B4', 'A1:B4', 10]);
  assert.deepEqual(readHtml(await written(table, 'html')), expected);
});

test('değiştirme ve dönüşümden sonra değerler yeni yazılışıyla okunur', async () => {
  const source = await openTable({
    data: [
      ['Tutar', 'Gün', 'Not'],
      ['1.234,5', '11/23/2025', '5'],
      ['7,25', '01/02/2025', 'x'],
    ],
  });
  assert.equal(source.types[1].order, 'mdy');
  const first = async (patch) =>
    Object.values((await json(await reviseTable({ table: source, options: { ...source.options, ...patch } })))[1]);
  const change = (column, ...names) => ({ transforms: new Map([[column, names]]) });
  assert.deepEqual(await first({}), [7.25, '2025-01-02', 'x']);
  assert.deepEqual(await first(change(0, 'number-plain')), [7.25, '2025-01-02', 'x']);
  assert.deepEqual(await first(change(0, 'number-plain', 'number-tr')), [7.25, '2025-01-02', 'x']);
  assert.deepEqual(await first(change(1, 'date-tr')), [7.25, '2025-01-02', 'x']);
  assert.deepEqual(await first(change(1, 'date-iso')), [7.25, '2025-01-02', 'x']);
  assert.deepEqual(await first(change(1, 'digits')), [7.25, '01022025', 'x']);
  const points = [
    { find: '.', to: '', column: 0 },
    { find: ',', to: '.', column: 0 },
  ];
  assert.deepEqual(await first({ replace: points }), [7.25, '2025-01-02', 'x']);
  assert.deepEqual(await first({ replace: [{ find: '7', to: 'yedi ', column: null }] }), [
    'yedi ,25',
    '2025-01-02',
    'x',
  ]);
});

test('bir hücreye sığmayan metin ayrı sayfada eksiksiz verilir', async () => {
  const long = '😀'.repeat(20000) + 'son';
  const exact = 'y'.repeat(32767);
  const table = await open([
    ['No', 'Metin'],
    ['a', 'kısa'],
    ['b', long],
    ['c', exact],
  ]);
  const [sheet, annex] = await workbook(table, { sheetName: 'UZUN METİNLER' });
  assert.equal(annex.name, 'Uzun hücreler');
  assert.match(sheet.cells.get('B3').value, /😀 … \[devamı “Uzun hücreler” sayfasında\]$/u);
  assert.equal(sheet.cells.get('B4').value, exact);
  assert.deepEqual(
    cellsOf(annex, 'A', 2).map(([text]) => text),
    ['UZUN METİNLER!B3', 'UZUN METİNLER!B3'],
  );
  assert.deepEqual(
    cellsOf(annex, 'C', 2).map(([text]) => text),
    ['1/2', '2/2'],
  );
  assert.equal(
    cellsOf(annex, 'D', 2)
      .map(([text]) => text)
      .join(''),
    long,
  );
  assert.equal(annex.rows, 3);
});

test('sayfa ve tablo adları kurallara uyar', () => {
  assert.equal(sheetName("'a/b:c[1]*?\\'"), 'a b c 1');
  assert.equal(sheetName(''), 'Tablo');
  assert.equal(sheetName("''"), 'Tablo');
  assert.equal(sheetName('GEÇMİŞ'), 'GEÇMİŞ 1');
  assert.equal(sheetName('History'), 'History 1');
  assert.equal(sheetName('x'.repeat(30) + '😀'), 'x'.repeat(30));
  assert.equal(sheetName('a\u0000\u0001b\ud800'), 'a b');
  assert.equal(tableName('2025 Müşteri listesi'), 'tablo_2025_musteri_listesi');
  assert.equal(tableName('sqlite_x"; DROP'), 'tablo_sqlite_x_drop');
  assert.equal(tableName('العربية'), 'tablo');
});

test('iki yüzden çok sayı biçimi olan çalışma kitabı metne döner', () => {
  const styles = createStyles();
  const places = Array.from({ length: 260 }, (_, i) => styles.styleOf(`"${i}"0`));
  assert.equal(places.filter((place) => place !== undefined).length, 200);
  assert.equal(styles.styleOf('"0"0'), places[0]);
  assert.notEqual(styles.styleOf('0.00'), undefined);
});

test('web sayfası başlığı ve ilkesi', async () => {
  const page = await written(await open([['a'], ['b']]), 'html', { title: '</title><script>x' });
  assert.ok(page.includes('<title>&lt;/title&gt;&lt;script&gt;x</title>'));
  assert.match(page, /default-src 'none'; style-src 'sha256-[\w+/=]{44}'/);
  assert.doesNotMatch(page, /<script|https?:/);
});

test('Markdown kaçışları', () => {
  assert.equal(escapeCell(' $5 '), '$5');
  assert.equal(escapeCell('$a$'), '\\$a\\$');
  assert.equal(escapeCell('a\\|b'), 'a\\\\\\|b');
  assert.equal(escapeCell('snake_case _x_'), 'snake_case \\_x\\_');
  assert.equal(escapeCell('a & b &copy;'), 'a & b &amp;copy;');
  assert.equal(escapeCell('a\r\nb'), 'a<br>b');
});

/** Large enough to be read in many blocks. */
function bigFile(rows) {
  let text = 'No;Tutar;Not\r\n';
  for (let i = 0; i < rows; i++) text += `k${i};${i},50;"satır ""${i}"" & <b>"\r\n`;
  return new Blob([text]);
}

test('çok bloklu dosya akarak yazılır ve ilerleme bildirir', async () => {
  const table = await openTable({ file: bigFile(30000) });
  assert.ok(table.blocks.length > 3 && !table.memory);
  for (const { key } of FORMATS) {
    let chunks = 0;
    let last = 0;
    let end = 1;
    const progress = (done, total) => {
      assert.ok(done >= last && done <= total, `${key}: ${last} → ${done} / ${total}`);
      [last, end] = [done, total];
    };
    const parts = [];
    for await (const chunk of exportChunks(table, key, {}, { progress })) {
      chunks++;
      assert.ok(chunk.length < 1e6);
      parts.push(Buffer.from(chunk));
    }
    assert.equal(last, end, key);
    assert.ok(chunks > 1, key);
    const all = Buffer.concat(parts);
    if (key === 'json') assert.equal(JSON.parse(all).at(-1).Tutar, 29999.5);
    if (key === 'xlsx') assert.equal(readWorkbook(all)[0].cells.get('C30001').value, 'satır "29999" & <b>');
    if (key === 'md') assert.equal(all.toString().split('\n').length, 30003);
  }
  assert.equal((await database(table)).rows.length, 30000);
});

test('durdurulan dışa aktarma hemen biter', { timeout: 10000 }, async () => {
  const table = await openTable({ file: bigFile(30000) });
  for (const { key } of FORMATS) {
    const early = AbortSignal.abort();
    await assert.rejects(bytesOf(exportChunks(table, key, {}, { signal: early })), { name: 'AbortError' }, key);

    const controller = new AbortController();
    let after = 0;
    const run = async () => {
      for await (const chunk of exportChunks(table, key, {}, { signal: controller.signal })) {
        after += Number(controller.signal.aborted && chunk.length > 0);
        controller.abort();
      }
    };
    await assert.rejects(run(), { name: 'AbortError' }, key);
    assert.equal(after, 0, key);

    for await (const chunk of exportChunks(table, key)) {
      assert.ok(chunk.length);
      break;
    }
  }
  await assert.rejects(bytesOf(exportChunks(table, 'docx')), /Bilinmeyen çıktı biçimi/);
});

test('bir sayfaya sığmayan satırlar yeni sayfada sürer', async () => {
  const count = 1048576;
  const rows = Array.from({ length: count + 1 }, (_, i) => [i ? 'a' : 'Ad']);
  rows[count] = ['z'.repeat(40000)];
  const entries = unzip(await bytesOf(exportChunks(await openTable({ data: rows }), 'xlsx', { sheetName: 'Liste' })));
  assert.deepEqual(
    elements(entries.get('xl/workbook.xml'), 'sheet').map(({ name }) => name),
    ['Liste', 'Liste (2)', 'Uzun metinler'],
  );
  const first = entries.get('xl/worksheets/sheet1.xml');
  assert.ok(first.subarray(0, 400).includes('<dimension ref="A1:A1048576"/>'));
  assert.ok(first.subarray(-400).includes('<row r="1048576">'));
  assert.ok(first.subarray(-400).includes('<autoFilter ref="A1:A1048576"/>'));
  const second = entries.get('xl/worksheets/sheet2.xml').toString();
  assert.ok(
    second.includes('<dimension ref="A1:A2"/>') && second.includes('>Ad</t>') && !second.includes('<row r="3">'),
  );
  assert.ok(entries.get('xl/worksheets/sheet3.xml').includes('Liste (2)!A2'));
});

test('sütun sınırları', async () => {
  const wide = (width) =>
    open([Array.from({ length: width }, (_, i) => 's' + i), Array.from({ length: width }, () => 'x')]);
  const [sheet] = await workbook(await wide(16384));
  assert.equal(sheet.cells.get('XFD2').value, 'x');
  assert.equal(sheet.dimension, 'A1:XFD2');
  const wider = await wide(16385);
  await assert.rejects(workbook(wider), /Excel en çok 16\.384 sütun alır, bu tabloda 16\.385 sütun var/);
  await assert.rejects(written(wider, 'sql'), /en çok 1\.600 sütun/);
  assert.equal(Object.keys((await json(wider))[0]).length, 16385);
});

test('CRC-32 başvuru değerleriyle aynıdır', () => {
  const bytes = Uint8Array.from({ length: 1000 }, (_, i) => (i * 7919) >> 3);
  for (const length of [0, 1, 7, 8, 9, 15, 16, 1000]) {
    const part = bytes.subarray(0, length);
    assert.equal(crc32(part), referenceCrc(part));
    assert.equal(crc32(part.subarray(length >> 1), crc32(part.subarray(0, length >> 1))), referenceCrc(part));
  }
});

test('ZIP64 alanları yalnız sığmayan değerleri taşır', async () => {
  async function* text() {
    for (let i = 0; i < 50; i++) yield 'satır ' + i + '\n';
  }
  const entries = (large) => [
    { name: 'küçük.txt', data: 'a', large },
    { name: 'akan.txt', data: text(), large },
    { name: 'bayt.bin', data: new Uint8Array(300), large },
    { name: 'boş', data: '', large },
  ];
  // Every limit sends other fields to the extra part: all of them, some offsets and sizes, only the last offset, none.
  for (const large of [false, true])
    for (const limit of [0, 2, 100, 250, 400, undefined]) {
      const files = unzip(await bytesOf(zipChunks(entries(large), { limit })));
      assert.deepEqual([...files.keys()], ['küçük.txt', 'akan.txt', 'bayt.bin', 'boş']);
      assert.ok(files.get('akan.txt').toString().endsWith('satır 49\n'));
      assert.equal(files.get('bayt.bin').length, 300);
    }
});
