// Word, PowerPoint and OpenDocument: their words line by line, and their tables as tables. Nothing here is ever attached
// to the page as markup.
import { SaxesParser } from 'saxes';
import { csvWriter } from './common.js';
import { fillMerged, mergedNotes } from './merged.js';
import { choicesOf, count, likely, stacked } from './web.js';

const LIMIT = 2e8;

export function xml() {
  const parser = new SaxesParser();
  parser.on('doctype', () => {
    throw new Error('DTD');
  });
  return parser;
}

async function parsePart(entry, parser) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  if (entry.encrypted) throw new Error('Şifreli belge');
  await entry.getData(
    new WritableStream({
      write(bytes) {
        parser.write(decoder.decode(bytes, { stream: true }));
      },
    }),
    { checkSignature: true },
  );
  parser.write(decoder.decode()).close();
}

const localOf = (name) => name.slice(name.indexOf(':') + 1);

/** Slides in the order in which they are shown, which is not always the order of their file names. */
async function slideOrder(byPath, slides) {
  const presentation = byPath.get('ppt/presentation.xml');
  const relations = byPath.get('ppt/_rels/presentation.xml.rels');
  if (!presentation || !relations) return slides;
  const parts = new Map();
  const relationParser = xml();
  relationParser.on('opentag', ({ name, attributes }) => {
    if (localOf(name) !== 'Relationship' || !attributes.Type?.endsWith('/slide') || attributes.TargetMode === 'External') return;
    const path = attributes.Target.startsWith('/') ? attributes.Target.slice(1) : 'ppt/' + attributes.Target.replace(/^\.\//, '');
    if (/^ppt\/slides\/[^/]+\.xml$/.test(path)) parts.set(attributes.Id, byPath.get(path));
  });
  await parsePart(relations, relationParser);
  const ordered = [];
  const parser = xml();
  let inside = false;
  parser.on('opentag', ({ name, attributes }) => {
    const tag = localOf(name);
    if (tag === 'sldIdLst') inside = true;
    if (!inside || tag !== 'sldId') return;
    const key = Object.keys(attributes).find((name) => name.endsWith(':id'));
    const part = parts.get(attributes[key]);
    if (!part) throw new Error('Slayt okunamadı.');
    ordered.push(part);
  });
  parser.on('closetag', ({ name }) => {
    if (localOf(name) === 'sldIdLst') inside = false;
  });
  await parsePart(presentation, parser);
  return ordered;
}

/** What stands in the file, but not in the text: somebody took it out, or wrote it beside the text. */
const BESIDE = { 'tracked-changes': 'silinmiş metinler', moveFrom: 'silinmiş metinler', annotation: 'yorumlar', notes: 'konuşmacı notları' };
/** The same text again for older programs, and the number of a footnote, which would become a digit of the word before it. */
const NEEDLESS = new Set(['Fallback', 'note-citation']);
const isOff = (value) => /^(?:0|false|off)$/.test(value);
const span = (value) => Math.min(1000, Math.max(1, Number.parseInt(value, 10) || 1));

/**
 * Reads one part of a document. `visit(text, page, isInTable, isHidden)` gets every paragraph, `about.tables` every
 * table, `about.beside` the names of what is left out, and `about.hidden` the number of texts that the program hides.
 */
async function walk(entry, odf, about, visit) {
  const parser = xml();
  const tags = [];
  const open = [];
  const runs = [];
  const grid = [];
  const veiled = new Set();
  let style = '';
  let skip = null;
  let page = 0;
  let isPageHidden = false;
  let spaces = 0;
  const isParagraph = (tag) => tag === 'p' || (odf && tag === 'h');
  function add(text) {
    const paragraph = open.at(-1);
    if (!paragraph || !text) return;
    if (paragraph.break) paragraph.text += '\n';
    paragraph.break = false;
    paragraph.text += text;
  }
  /** What the style of an OpenDocument part says about it. */
  const isVeiled = (attributes) => attributes['text:display'] === 'none' || veiled.has(attributes['text:style-name']);

  parser.on('opentag', ({ name, attributes }) => {
    const tag = localOf(name);
    const parent = tags.at(-1);
    tags.push(tag);
    if (skip) return;
    if (NEEDLESS.has(tag) || BESIDE[tag] || (odf && ['span', 'p', 'h', 'section'].includes(tag) && isVeiled(attributes))) {
      skip = { depth: tags.length, what: BESIDE[tag] ?? (NEEDLESS.has(tag) ? null : 'hidden') };
      return;
    }
    if (odf) {
      if (tag === 'style') style = attributes['style:name'];
      if (attributes['text:display'] === 'none' || attributes['presentation:visibility'] === 'hidden') veiled.add(style);
      if (tag === 'page') {
        page++;
        isPageHidden = veiled.has(attributes['draw:style-name']);
      }
    } else if (tag === 'sld') isPageHidden = isOff(attributes.show);

    const value = () => attributes[Object.keys(attributes).find((key) => localOf(key) === 'val')];
    const table = grid.at(-1);
    if (tag === 'tbl' || name === 'table:table') {
      const fresh = { title: '', rows: [], width: 0, filled: 0, isInner: !!table, isHidden: isPageHidden, isNamed: false, hidden: { rows: [], columns: [] }, cut: 0, merged: [], tall: [] };
      grid.push(fresh);
      about.tables.push(fresh);
    } else if (table && (tag === 'tr' || tag === 'table-row')) table.row = { values: [], at: 0 };
    else if (table?.row && (tag === 'tc' || tag === 'table-cell' || tag === 'covered-table-cell'))
      table.cell = { text: [], size: 1, again: span(attributes['table:number-columns-repeated']), rows: span(attributes['table:number-rows-spanned'] ?? attributes.rowSpan) };
    else if (table?.cell && tag === 'gridSpan') table.cell.size = span(value());
    // Word marks the first cell with "restart" and each one below it with nothing.
    else if (table?.cell && tag === 'vMerge') table.cell.merge = value() === 'restart' ? 'first' : 'below';
    else if (table?.row && !table.cell && tag === 'gridBefore') table.row.at = span(value());
    else if (table?.row && tag === 'tblHeader' && !table.rows.length) table.isNamed = !isOff(value());

    if (tag === 'r') runs.push(false);
    if (tag === 'vanish' && parent === 'rPr' && tags.at(-3) === 'r') runs[runs.length - 1] = !isOff(value());
    if (isParagraph(tag)) open.push({ text: '', break: false });
    if (!open.length) return;
    if (tag === 'tab' && parent !== 'tabs') add('\t');
    if (tag === 'br' || tag === 'cr' || tag === 'line-break') add('\n');
    if (odf && tag === 's') {
      const count = Number(attributes['text:c'] ?? 1);
      spaces += count;
      // A tiny file must not be able to ask for gigabytes of spaces.
      if (!Number.isSafeInteger(count) || count < 1 || spaces > 65536 + 8 * entry.uncompressedSize)
        throw new RangeError();
      add(' '.repeat(count));
    }
  });

  const capture = (value) => {
    const tag = tags.at(-1);
    if (skip || tag === 'delText') {
      if (!value.trim()) return;
      if (skip?.what === 'hidden') about.hidden++;
      else if (!skip || skip.what) about.beside.add(skip?.what ?? 'silinmiş metinler');
    } else if (!odf && tag !== 't') return;
    else if (runs.includes(true)) about.hidden += Number(!!value.trim());
    else add(value);
  };
  parser.on('text', capture);
  parser.on('cdata', capture);

  function endPart(tag) {
    const table = grid.at(-1);
    if (tag === 'tc' || tag === 'table-cell' || tag === 'covered-table-cell') {
      const { row, cell, rows, merged, tall } = table;
      const text = cell.text.join('\n');
      if (cell.merge === 'below' && tall[row.at]) tall[row.at].end = rows.length;
      else tall[row.at] = null;
      if (cell.merge === 'first' || cell.rows > 1) merged.push((tall[row.at] = { row: rows.length, column: row.at, end: rows.length + cell.rows - 1 }));
      if (text) {
        for (let i = 0; i < cell.again; i++) row.values[row.at + i] = text;
        table.filled += cell.again;
        table.width = Math.max(table.width, row.at + cell.again);
      }
      row.at += cell.size * cell.again;
      table.cell = null;
    } else if (tag === 'tr' || tag === 'table-row') {
      if (table.row.at) table.rows.push(table.row.values);
      table.row = null;
    } else {
      grid.pop();
      table.spread = fillMerged(table.rows, table.merged);
    }
  }
  parser.on('closetag', ({ name }) => {
    const tag = tags.pop();
    if (skip) {
      if (tags.length < skip.depth) skip = null;
      return;
    }
    if (tag === 'r') runs.pop();
    const table = grid.at(-1);
    if (table && (tag === 'tbl' || name === 'table:table' || (table.row && (tag === 'tr' || tag === 'table-row')) || (table.cell && /^(?:tc|(?:covered-)?table-cell)$/.test(tag)))) endPart(tag);
    if (!isParagraph(tag)) return;
    const { text } = open.pop();
    if (!text.trim()) return;
    // A paragraph inside another one, such as a text box, stays part of the outer text on lines of its own.
    const outer = open.at(-1);
    if (outer) {
      outer.break = !!outer.text;
      add(text);
      outer.break = true;
      return;
    }
    for (const { cell } of grid) cell?.text.push(text.trim());
    visit(text, page, grid.length > 0, isPageHidden);
  });
  await parsePart(entry, parser);
}

/** The words of Word stand in several parts. These are read only to know whether there is anything in them. */
async function hasText(entry) {
  let found = false;
  if (entry) await walk(entry, false, { tables: [], beside: new Set(), hidden: 0 }, () => (found = true));
  return found;
}

/** Reads a document, or returns null when the archive is of another kind. */
export async function readOffice(entries, byPath, type, progress, choice) {
  const isShow = type.includes('opendocument.presentation');
  const odf = type.includes('opendocument.text') || isShow;
  const slides = entries
    .filter((entry) => /^ppt\/slides\/slide\d+\.xml$/.test(entry.filename))
    .sort((a, b) => a.filename.localeCompare(b.filename, 'en', { numeric: true }));
  const document = byPath.get(odf ? 'content.xml' : 'word/document.xml');
  if (!document && !slides.length) return null;

  const hasPages = !document || isShow;
  const parts = document ? [document] : await slideOrder(byPath, slides);
  const about = { tables: [], beside: new Set(), hidden: 0 };
  const words = csvWriter();
  words.row([hasPages ? 'Slayt' : 'Paragraf', 'Metin']);
  let lines = 0;
  let letters = 0;
  let inside = { lines: 0, letters: 0 };
  const hiddenRows = [];
  for (const [index, part] of parts.entries()) {
    await walk(part, odf, about, (text, page, isInTable, isHidden) => {
      lines++;
      letters += text.length;
      if (isInTable) inside = { lines: inside.lines + 1, letters: inside.letters + text.length };
      if (isHidden) hiddenRows.push(lines);
      words.row([isShow ? page || 1 : document ? lines : index + 1, text]);
    });
    progress(index + 1, parts.length);
  }
  if (!lines) return { issue: 'Belgede okunacak metin yok.' };
  if (!odf && document) {
    if ((await hasText(byPath.get('word/footnotes.xml'))) || (await hasText(byPath.get('word/endnotes.xml')))) about.beside.add('dipnotlar');
    if (byPath.has('word/comments.xml')) about.beside.add('yorumlar');
  } else if (entries.some(({ filename }) => /^ppt\/notesSlides\/[^/]+\.xml$/.test(filename))) about.beside.add('konuşmacı notları');

  const notes = [];
  if (about.hidden) notes.push({ note: 'Belgenin gizli metinleri alınmadı.', done: 'belgenin gizli metinleri alınmadı' });
  if (about.beside.size) {
    const names = new Intl.ListFormat('tr').format(about.beside);
    notes.push({ note: about.beside.has('dipnotlar') && 'Belgenin dipnotları alınmadı.', done: `${names} alınmadı` });
  }

  const tables = about.tables.filter(({ rows, width }) => rows.length > 1 && width > 1);
  const choices = tables.length ? [`Belgenin metni (${count(lines)} ${hasPages ? 'satır' : 'paragraf'})`, ...choicesOf(tables)] : undefined;
  const isAlone = tables.length === 1 && inside.lines === lines;
  if (choices && choice == null && !isAlone) return { choices, choice: 2 * inside.letters >= letters ? likely(tables) + 1 : 0 };
  const index = tables.length ? (choice ?? 1) : 0;
  const hiddenOf = (hidden) => (hidden.rows.length || hidden.columns.length ? hidden : undefined);
  if (!index) return { blob: words.finish(), choices, choice: 0, notes, hidden: hiddenOf({ rows: hiddenRows, columns: [] }) };

  const { rows, width, hidden, spread } = tables[index - 1] ?? stacked(tables);
  notes.push(...mergedNotes(spread));
  if (rows.length * width > LIMIT) return { choices, choice: index, issue: 'Bu tablo tarayıcıda açılamayacak kadar geniş.' };
  const out = csvWriter();
  for (const row of rows) out.row(Array.from({ length: width }, (_, i) => row[i]));
  if (inside.lines < lines) notes.push({ done: 'tablonun dışındaki yazılar alınmadı' });
  return { blob: out.finish(), choices, choice: index, notes, hidden: hiddenOf(hidden) };
}
