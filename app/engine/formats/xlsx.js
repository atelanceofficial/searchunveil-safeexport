// Excel workbooks, written row by row. Cells keep the look of the source: numbers and dates become real values with a
// matching format, everything else is text. No cell is ever a formula.
//
// Excel holds 32,767 characters per cell. A longer text ends with a pointer in its cell and is given in full, in parts,
// on a sheet of its own, so nothing is lost and the table keeps its shape.
import { isRisky } from '../csv.js';
import { plain } from '../text.js';
import { dataRows } from '../table.js';
import { readBoolean } from '../values.js';
import { columnNames, isBlank, outputTypes, readDateCell, readNumberCell } from './cells.js';
import { createReader, openRows, writeRows } from './rows.js';
import { AS_TEXT, GENERAL, HEADER_STYLE, createStyles, dateFormat, isShowable, numberFormat } from './styles.js';
import { attribute, xml } from './xml.js';
import { zipChunks } from './zip.js';

const MAX_ROWS = 1048576;
const MAX_COLUMNS = 16384;
const MAX_TEXT = 32767;
const MAX_NAME = 31;

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const TYPE = 'application/vnd.openxmlformats-officedocument';

/** Shortens without cutting a character outside the basic plane in half. */
const cut = (text, length) => (text.length > length ? text.slice(0, length).replace(/[\ud800-\udbff]$/, '') : text);

function columnLetters(count) {
  const letters = [];
  for (let i = 0; i < count; i++) {
    let name = '';
    for (let n = i + 1; n; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
    letters.push(name);
  }
  return letters;
}

/** Excel's rules for sheet names: 31 characters, none of \ / ? * [ ] :, no apostrophe at either end, not "History". */
export function sheetName(wanted) {
  const allowed = String(wanted ?? '')
    .replace(/[\\/?*[\]:\s\p{Cc}\p{Cs}\ufffe\uffff]+/gu, ' ')
    .replace(/^['\s]+/, '');
  const name = cut(allowed, MAX_NAME).replace(/['\s]+$/, '');
  return !name ? 'Tablo' : /^(?:history|gecmis)$/.test(plain(name)) ? name + ' 1' : name;
}
const numberedName = (name, n) => (n > 1 ? cut(name, MAX_NAME - 4 - String(n).length).trimEnd() + ` (${n})` : name);
const quotedName = (name) => `'${name.replaceAll("'", "''")}'`;

/** Excel knows a single kind of line break inside a cell. */
const withLineFeeds = (text) => (text.includes('\r') ? text.replace(/\r\n?/g, '\n') : text);

/** Text that Excel would turn into a number, a date or a formula as soon as someone edits the cell. */
const isRetyped = (text) => isRisky(text) || /^\W*\d/.test(text);

function createTextWriter(styles, annex) {
  const [free, wrapped, fixed, fixedWrapped] = [GENERAL, AS_TEXT].flatMap((code) => [
    styles.styleOf(code),
    styles.styleOf(code, true),
  ]);
  const pointer = ` … [devamı “${annex.name}” sayfasında]`;
  const styleFor = (text) => {
    if (text.includes('\n')) return isRetyped(text) ? fixedWrapped : wrapped;
    return isRetyped(text) ? fixed : free;
  };
  return (value, at, style) => {
    let text = withLineFeeds(value);
    if (text.length > MAX_TEXT) {
      annex.needed = true;
      text = cut(text, MAX_TEXT - pointer.length) + pointer;
    }
    const body = `<is><t xml:space="preserve">${xml(text)}</t></is>`;
    return `<c r="${at}" s="${style ?? styleFor(text)}" t="inlineStr">${body}</c>`;
  };
}

/** Moves the decimal point in the text: dividing by 100 would turn 4.8 into 0.047999999999999994. */
const hundredth = (value) => (String(value).includes('e') ? value / 100 : Number(value + 'e-2'));

function numberWriter({ style, grouped }, styles, writeText) {
  const known = new Map();
  /** Millions of cells share a few shapes, so a format is only put together for a new one. */
  function styleFor(cell) {
    const { digits, fraction, frame } = cell;
    if (digits.length + fraction.length > 15) return styles.styleOf(numberFormat(cell));
    if (!known.has(frame)) known.set(frame, []);
    const shapes = known.get(frame);
    return (shapes[fraction.length * 2 + Number(cell.grouped)] ??= styles.styleOf(numberFormat(cell)));
  }
  return (text, at) => {
    const cell = readNumberCell(text, style);
    // A number below 1.000 cannot show whether it would be grouped; the rest of its column can.
    if (grouped && cell?.digits.length < 4) cell.grouped = true;
    const place = cell ? styleFor(cell) : undefined;
    if (place === undefined) return writeText(text, at);
    return `<c r="${at}" s="${place}"><v>${cell.frame.unit === '%' ? hundredth(cell.value) : cell.value}</v></c>`;
  };
}

// Excel counts a 29 February 1900 that never was, so earlier dates would be off by one day.
const FIRST_DATE = Date.UTC(1900, 2, 1);
const serial = ({ time, fraction }) => (time + Math.round(Number('0.' + fraction) * 1000)) / 86400000 + 25569;

function dateWriter({ order }, styles, writeText) {
  const known = new Map();
  function styleFor(cell, text) {
    const shape = text.replace(/\d/g, '0') + cell.zone;
    if (!known.has(shape)) known.set(shape, styles.styleOf(dateFormat(cell, order)));
    return known.get(shape);
  }
  return (text, at) => {
    const cell = readDateCell(text, order);
    const place = cell && cell.time >= FIRST_DATE && isShowable(cell) ? styleFor(cell, text) : undefined;
    return place === undefined ? writeText(text, at) : `<c r="${at}" s="${place}"><v>${serial(cell)}</v></c>`;
  };
}

/** Excel shows its own words for a yes/no value, so "Evet" or "Aktif" has to stay text. */
const EXCEL_WORDS = /^\s*(?:true|false|doğru|yanl[ıi]ş)\s*$/iu;
function booleanWriter(type, styles, writeText) {
  const style = styles.styleOf(GENERAL);
  return (text, at) => {
    if (!EXCEL_WORDS.test(text)) return writeText(text, at);
    return `<c r="${at}" s="${style}" t="b"><v>${Number(readBoolean(text))}</v></c>`;
  };
}

const WRITERS = { number: numberWriter, date: dateWriter, boolean: booleanWriter };
function cellWriter(type, styles, writeText) {
  if (type.kind === 'text') return writeText;
  const write = WRITERS[type.kind](type, styles, writeText);
  return (text, at) => (isBlank(text) ? '' : write(text, at));
}

const lineLength = (text) => Math.max(...text.split(/[\r\n]+/, 20).map((line) => line.length));
/** Wide enough for the first rows. A number that does not fit shows as ####, so numbers get room to grow. */
function columnWidths(types, header, sample) {
  return types.map(({ kind }, i) => {
    let width = header ? lineLength(header[i]) * 1.1 + 3 : 0;
    for (const row of sample) width = Math.max(width, lineLength(row[i]) + (kind === 'number' ? 4 : 1.5));
    return Math.min(60, Math.max(kind === 'number' ? 13 : 9, Math.ceil(width)));
  });
}

/** One sheet. `expected` counts the rows still to come, if known; `sheet.filter` ends up as the filtered range. */
async function* sheetXml(sheet, { header, writeText, writers, widths, source, expected, isFirst }) {
  const letters = columnLetters(writers.length);
  const end = letters.at(-1);
  const start = header ? 1 : 0;
  let last = start;
  const panes =
    '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
    '<selection pane="bottomLeft" activeCell="A2" sqref="A2"/>';
  yield HEAD +
    `<worksheet xmlns="${MAIN}">` +
    (expected ? `<dimension ref="A1:${end}${Math.min(MAX_ROWS, expected + start)}"/>` : '') +
    `<sheetViews><sheetView${isFirst ? ' tabSelected="1"' : ''} workbookViewId="0">` +
    (header ? panes : '') +
    '</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>' +
    widths.map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}.7109375" customWidth="1"/>`).join('') +
    '</cols><sheetData>';
  if (header)
    yield `<row r="1">${header.map((label, i) => writeText(label, letters[i] + 1, HEADER_STYLE)).join('')}</row>`;
  yield* writeRows(
    source,
    (row, i) => {
      last = start + i + 1;
      let out = `<row r="${last}">`;
      for (let place = 0; place < writers.length; place++)
        if (row[place]) out += writers[place](row[place], letters[place] + last);
      return out + '</row>';
    },
    MAX_ROWS - start,
  );
  const range = `A1:${end}${Math.max(1, last)}`;
  sheet.filter = header && `${quotedName(sheet.name)}!$A$1:$${end}$${last}`;
  yield '</sheetData>' +
    (header ? `<autoFilter ref="${range}"/>` : '') +
    // Codes are text on purpose; the green corners would invite people to turn them into numbers.
    `<ignoredErrors><ignoredError sqref="${range}" numberStoredAsText="1"/></ignoredErrors></worksheet>`;
}

/** Spreads the rows over as many sheets as they need; every sheet starts with the header. */
async function* sheetParts(sheets, name, layout, rows, large) {
  let part = 0;
  let expected = rows;
  do {
    const sheet = { name: numberedName(name, ++part) };
    sheets.push(sheet);
    yield {
      name: `xl/worksheets/sheet${sheets.length}.xml`,
      data: sheetXml(sheet, { ...layout, expected, isFirst: sheets.length === 1 }),
      large,
    };
    expected -= MAX_ROWS - Number(!!layout.header);
  } while (await layout.source.more());
}

const ANNEX_HEADER = ['Hücre', 'Sütun', 'Parça', 'Metin'];
function longCells(row, names, addressOf) {
  const found = [];
  row.forEach((value, i) => {
    if (value.length <= MAX_TEXT) return;
    const parts = [];
    for (let rest = withLineFeeds(value); rest; rest = rest.slice(parts.at(-1).length)) parts.push(cut(rest, MAX_TEXT));
    if (parts.length < 2) return;
    for (const [n, part] of parts.entries()) found.push([addressOf(i), names[i], `${n + 1}/${parts.length}`, part]);
  });
  return found;
}

/** The cells that were too long, as rows of `ANNEX_HEADER`. The table is read again, so that they never pile up. */
async function* longTexts(table, sheets, { signal, progress }) {
  const again = (done, total) => progress?.(done, total, 'Uzun metinler ekleniyor');
  const source = await openRows(table, { signal, progress: again });
  const names = columnNames(table, source.header);
  const letters = columnLetters(names.length);
  const start = source.header ? 1 : 0;
  const room = MAX_ROWS - start;
  if (source.header) yield longCells(source.header, names, (i) => `${sheets[0].name}!${letters[i]}1`);
  let index = 0;
  for (let rows; (rows = await source.take()).length; )
    for (const row of rows) {
      const { name } = sheets[Math.floor(index / room)];
      const line = (index++ % room) + start + 1;
      yield longCells(row, names, (i) => `${name}!${letters[i]}${line}`);
    }
}

const relation = ([type, target], i) =>
  `<Relationship Id="rId${i + 1}" Type="${OFFICE}/relationships/${type}" Target="${target}"/>`;
const relations = (items) =>
  HEAD +
  `<Relationships xmlns="${PACKAGE}/relationships">` +
  items.map(relation).join('') +
  '</Relationships>';

const filterName = ({ filter }, i) =>
  filter ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${xml(filter)}</definedName>` : '';
const workbookXml = (sheets) =>
  HEAD +
  `<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}/relationships"><bookViews><workbookView/></bookViews><sheets>` +
  sheets.map(({ name }, i) => `<sheet name="${attribute(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
  '</sheets>' +
  (sheets.some(({ filter }) => filter) ? `<definedNames>${sheets.map(filterName).join('')}</definedNames>` : '') +
  '</workbook>';

const contentTypes = (sheets) =>
  HEAD +
  `<Types xmlns="${PACKAGE}/content-types">` +
  `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  [
    ['xl/workbook.xml', 'spreadsheetml.sheet.main'],
    ...sheets.map((_, i) => [`xl/worksheets/sheet${i + 1}.xml`, 'spreadsheetml.worksheet']),
    ['xl/styles.xml', 'spreadsheetml.styles'],
    ['docProps/app.xml', 'extended-properties'],
  ]
    .map(([name, type]) => `<Override PartName="/${name}" ContentType="${TYPE}.${type}+xml"/>`)
    .join('') +
  '</Types>';

const APPLICATION =
  HEAD + `<Properties xmlns="${OFFICE}/extended-properties"><Application>Nihandar</Application></Properties>`;

async function* parts(table, options, run) {
  const source = await openRows(table, run);
  const { header, sample } = source;
  const types = outputTypes(table, sample);
  const name = sheetName(options.sheetName);
  const annex = { name: plain(name).startsWith('uzun metinler') ? 'Uzun hücreler' : 'Uzun metinler', needed: false };
  const styles = createStyles();
  const writeText = createTextWriter(styles, annex);
  const layout = {
    header,
    source,
    writeText,
    writers: types.map((type) => cellWriter(type, styles, writeText)),
    widths: columnWidths(types, header, sample),
  };
  // Whether a sheet may pass 4 GB of XML has to be known before it is written. This is a generous guess.
  const cells = Math.min(MAX_ROWS, table.count) * types.length;
  const large = cells > 2e7 || (table.file?.size ?? 0) > 5e8;
  const sheets = [];
  yield {
    name: '_rels/.rels',
    data: relations([
      ['officeDocument', 'xl/workbook.xml'],
      ['extended-properties', 'docProps/app.xml'],
    ]),
  };
  yield { name: 'docProps/app.xml', data: APPLICATION };
  yield* sheetParts(sheets, name, layout, dataRows(table), large);
  if (annex.needed) {
    const rows = createReader(longTexts(table, sheets.slice(), run), run.signal);
    const writers = ANNEX_HEADER.map(() => writeText);
    const own = { header: ANNEX_HEADER, source: rows, writeText, writers, widths: [24, 24, 9, 60] };
    yield* sheetParts(sheets, annex.name, own, undefined, large);
  }
  yield { name: 'xl/styles.xml', data: HEAD + styles.toXml() };
  yield { name: 'xl/workbook.xml', data: workbookXml(sheets) };
  yield {
    name: 'xl/_rels/workbook.xml.rels',
    data: relations([...sheets.map((_, i) => ['worksheet', `worksheets/sheet${i + 1}.xml`]), ['styles', 'styles.xml']]),
  };
  yield { name: '[Content_Types].xml', data: contentTypes(sheets) };
}

export async function* xlsxChunks(table, options, run) {
  const width = table.options.columns.length;
  if (width > MAX_COLUMNS)
    throw new Error(
      `Excel en çok ${MAX_COLUMNS.toLocaleString('tr')} sütun alır, bu tabloda ` +
        `${width.toLocaleString('tr')} sütun var. Bazı sütunları gizleyin ya da CSV biçimini seçin.`,
    );
  yield* zipChunks(parts(table, options, run), { signal: run.signal });
}
