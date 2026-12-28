import { SSF, read, utils } from 'xlsx';
import { decodeMarkup } from '../engine/letters.js';
import { MARKS, habitsOf, readMarks, weigh } from '../engine/values.js';
import { withLetters } from './codepages.js';
import { csvWriter, serveReader } from './common.js';
import { readDbase } from './dbase.js';
import { cellText } from './excel-text.js';
import { plainCells, unsolved } from './excel-xml.js';
import { HEADS, createMerged, mergedNotes } from './merged.js';
import { lookIntoOds } from './ods.js';

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
/** A forgotten cell far away spans an area that nobody meant; only then are blank rows and columns left out. */
const LARGE = 2e7;
const LIMIT = 2e8;

/** An empty cell with a color or a border is no content. */
const holds = (cell) => cell && (cell.t === 'z' ? cell.f || cell.F : cell.v != null);

/** The area that holds something. Colored but empty cells may reach much further. */
function extentOf(data) {
  const area = { s: { r: Infinity, c: Infinity }, e: { r: -1, c: -1 } };
  data.forEach((row, r) =>
    row.forEach((cell, c) => {
      if (!holds(cell)) return;
      area.s.r = Math.min(area.s.r, r);
      area.s.c = Math.min(area.s.c, c);
      area.e.r = Math.max(area.e.r, r);
      area.e.c = Math.max(area.e.c, c);
    }),
  );
  return area;
}

function occupied(data) {
  const rows = [];
  const columns = new Set();
  data.forEach((row, r) => {
    let filled = false;
    row.forEach((cell, c) => {
      if (!holds(cell)) return;
      columns.add(c);
      filled = true;
    });
    if (filled) rows.push(r);
  });
  return { rows, columns: [...columns].sort((a, b) => a - b) };
}

/** The library takes every page of XML for UTF-8. */
const isMarkup = (data) => /^(?:\xef\xbb\xbf|\xff\xfe|\xfe\xff)?[\s\0]*</.test(String.fromCharCode(...data.subarray(0, 64)));

serveReader(async (file, { choice }, progress) => {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const own = readDbase(bytes, progress);
  if (own) return own;
  const markup = isMarkup(bytes) ? plainCells(decodeMarkup(bytes)) : '';
  const { data, codepage } = markup ? { data: new TextEncoder().encode(markup) } : withLetters(bytes);
  progress(1, 5, 'Sayfalar inceleniyor');
  const index = choice ?? 0;
  const book = read(data, {
    type: 'array',
    codepage,
    dense: true,
    sheets: index,
    nodim: true,
    cellHTML: false,
    // Texts keep their words: the library would read 12,50 as 1250.
    raw: true,
    // Tells which rows and columns are hidden, and keeps formulas that have no result.
    cellStyles: true,
    cellNF: true,
    cellFormula: true,
    bookVBA: false,
    bookFiles: false,
  });
  const names = book.SheetNames;
  const openDocument = /^f?ods$/.test(book.bookType);
  const inOds = openDocument ? lookIntoOds(data, index) : null;
  const isGone = (i) => !!(inOds ? inOds.sheets[i] : book.Workbook?.Sheets?.[i]?.Hidden);
  const choices = names.map((name, i) => (isGone(i) ? `${name} (gizli)` : name));
  if (names.length > 1 && choice == null) return { choices, choice: Math.max(0, names.findIndex((_, i) => !isGone(i))) };
  const sheet = book.Sheets[names[index]];
  if (!sheet?.['!ref']) throw new Error('Boş sayfa');
  const cells = sheet['!data'];
  const { s: from, e: to } = cells ? extentOf(cells) : utils.decode_range(sheet['!ref']);
  if (to.r < 0) throw new Error('Boş sayfa');
  const cellAt = (r, c) => (cells ? cells[r]?.[c] : sheet[utils.encode_cell({ r, c })]);
  const area = (to.r - from.r + 1) * (to.c - from.c + 1);
  if (!(area > 0)) throw new RangeError();
  const { rows, columns } =
    area > LARGE && cells ? occupied(cells) : { rows: range(from.r, to.r), columns: range(from.c, to.c) };
  if (rows.length * columns.length > LIMIT)
    return { choices, choice: index, issue: 'Bu sayfa tarayıcıda açılamayacak kadar geniş. Excel’de gereken bölümü ayrı bir dosyaya kaydedip onu açın.' };

  // Numbers that somebody has typed as text show how the column is written.
  const marks = new Uint32Array(columns.length * MARKS);
  const measured = columns.map(() => false);
  for (const r of rows)
    columns.forEach((c, i) => {
      const cell = cellAt(r, c);
      if (cell?.t === 'n') measured[i] = true;
      else if (cell?.t === 's') weigh(String(cell.v), marks, i * MARKS);
    });
  // The headings may stand below a title: the first text of every column is as good for telling the language.
  const heads = rows.slice(0, 20);
  const labels = columns.map((c) => String(cellAt(heads.find((r) => cellAt(r, c)?.t === 's'), c)?.v ?? ''));
  const texts = readMarks(marks, [], habitsOf(marks, [], { labels }));
  const turkish = columns.map((_, i) => measured[i] && (texts[i].proof.style ?? (texts[i].numbers ? texts[i].style : 'en')) === 'tr');
  const known = columns.map((_, i) => (measured[i] ? { style: turkish[i] ? 'tr' : 'en', order: 'dmy' } : undefined));

  const date1904 = !!book.Workbook?.WBProps?.date1904;
  const out = csvWriter();
  const formatting = columns.map((_, i) => ({ date1904, turkish: turkish[i], localized: openDocument }));
  /** Some programs hide a row or a column by leaving it no room. */
  const isFlat = ({ width, wpx, hpx }) => width === 0 || wpx === 0 || hpx === 0;
  const isHidden = (kind, i) => {
    if (inOds) return inOds[kind].has(i);
    const own = sheet[kind === 'rows' ? '!rows' : '!cols']?.[i];
    return !!own && (!!own.hidden || isFlat(own));
  };
  const textAt = (r, i) => {
    const cell = cellAt(r, columns[i]);
    return holds(cell) ? cellText(cell, SSF, formatting[i]) : '';
  };
  const starts = new Map();
  const placeOf = new Map(columns.map((c, i) => [c, i]));
  for (const { s, e } of sheet['!merges'] ?? [])
    if (e.r > s.r && placeOf.has(s.c)) starts.set(s.r, [...(starts.get(s.r) ?? []), { column: placeOf.get(s.c), end: e.r }]);
  const merged = starts.size ? createMerged(rows.slice(0, HEADS).map((r) => columns.map((_, i) => textAt(r, i))), rows) : null;
  const hiddenRows = [];
  const filled = columns.map(() => false);
  // A program that writes a workbook without calculating leaves zeros behind and asks Excel to calculate.
  const asksExcel = /^(?:1|true)$/.test(book.Workbook?.CalcPr?.fullCalcOnLoad);
  let formulas = 0;
  let last = -1;
  rows.forEach((r, at) => {
    // Never calculate a formula. One without a stored result is shown as it is written, and the export guards it.
    const values = columns.map((c, i) => {
      const cell = cellAt(r, c);
      if (!holds(cell)) return '';
      filled[i] = true;
      if (cell.t !== 'z' && !(asksExcel && cell.f && cell.v === 0)) return textAt(r, i);
      formulas++;
      return '=' + (cell.f || cell.F);
    });
    merged?.fill(values, r, starts.get(r));
    out.row(values);
    if (isHidden('rows', r) && values.some(Boolean)) hiddenRows.push(at);
    const current = Math.floor(20 + (80 * (at + 1)) / rows.length);
    if (current !== last) progress(current, 100, 'Sayfa okunuyor');
    last = current;
  });
  const hiddenColumns = columns.flatMap((c, i) => (filled[i] && isHidden('columns', c) ? [i] : []));
  const hidden = hiddenRows.length || hiddenColumns.length ? { rows: hiddenRows, columns: hiddenColumns } : undefined;
  // Blank rows at the top of a sheet are not part of its table, but people count them.
  const top = rows.at(-1) - rows[0] === rows.length - 1 ? rows[0] : 0;
  return {
    blob: out.finish(),
    choices,
    choice: index,
    known,
    hidden,
    top,
    formulas: Math.max(formulas, inOds?.formulas ?? 0, markup && !inOds ? unsolved(markup, index) : 0),
    notes: mergedNotes(merged?.told),
  };
});
