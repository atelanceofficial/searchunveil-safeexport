// The tables of a web page. Banks, shops and bookkeeping programs hand them out as Excel files, with the ending .xls.
// The page is only ever read as text: nothing in it runs, loads anything or becomes a part of this page.
import { startsWithHeadings } from '../engine/headings.js';
import { fillMerged } from './merged.js';

/** The names of U+00A0 to U+00FF, in their order. */
const LATIN =
  'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest ' +
  'Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig ' +
  'agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml';
const NAMES = new Map([
  ...LATIN.split(' ').map((name, i) => [name, String.fromCharCode(160 + i)]),
  ...Object.entries({
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
    Gbreve: 'Ğ', gbreve: 'ğ', Scedil: 'Ş', scedil: 'ş', Idot: 'İ', imath: 'ı', inodot: 'ı',
    euro: '€', trade: '™', hellip: '…', ndash: '–', mdash: '—', minus: '−', bull: '•', permil: '‰',
    lsquo: '‘', rsquo: '’', sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„', lsaquo: '‹', rsaquo: '›',
    ensp: ' ', emsp: ' ', thinsp: ' ', le: '≤', ge: '≥', ne: '≠', asymp: '≈', infin: '∞',
    larr: '←', rarr: '→', uarr: '↑', darr: '↓', check: '✓', cross: '✗',
    OElig: 'Œ', oelig: 'œ', Scaron: 'Š', scaron: 'š', Yuml: 'Ÿ', fnof: 'ƒ', dagger: '†', Dagger: '‡',
  }),
]);
/** Old pages number these by Windows and not by Unicode, and every browser follows them. */
const WINDOWS = new TextDecoder('windows-1252').decode(Uint8Array.from({ length: 32 }, (_, i) => i + 128));

function character(code) {
  if (code >= 128 && code < 160) return WINDOWS[code - 128];
  return code && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : '\ufffd';
}
const written = (text) =>
  text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z][a-z\d]{1,30}));?/gi, (whole, decimal, hex, name) => {
    if (name) return NAMES.get(name) ?? (/^(?:nbsp|amp|lt|gt|quot)$/i.test(name) ? NAMES.get(name.toLowerCase()) : whole);
    return character(decimal ? Number(decimal) : parseInt(hex, 16));
  });

/** What stands on lines of its own. */
const BLOCKS = new Set('address article blockquote center dd div dl dt fieldset footer h1 h2 h3 h4 h5 h6 header hr li ol p pre section ul'.split(' '));
/** Their content is no text. */
const SILENT = new Set(['script', 'style', 'xml', 'title', 'noscript', 'template']);
/** The parts of a table. What is hidden inside of a cell ends with the cell, even when nobody closed it. */
const PARTS = new Set(['tr', 'td', 'th', 'tbody', 'thead', 'tfoot', 'caption', 'colgroup', 'col']);
/** Nobody has to close these, so nobody can tell from their name where they end. */
const OPEN_ENDED = new Set('area br embed hr img input link meta source track wbr p li dt dd option optgroup html head body'.split(' '));
/** What a field shows. The others hold keys of the page, or a password. */
const FIELDS = /^(?:|text|number|date|datetime-local|month|time|week|tel|email|url|search)$/i;

/** Adds the classes and ids to `names` that a sheet of styles hides on every screen. */
function readStyles(css, names) {
  if (css.length > 1 << 20) return;
  const always = css.replace(/\/\*[^]*?\*\//g, '').replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/gi, '');
  for (const [, selectors, body] of always.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const display = /(?:^|[\s;])display\s*:\s*([a-z]+)/i.exec(body)?.[1].toLowerCase();
    if (!display) continue;
    for (const selector of selectors.split(',')) {
      const name = /^\s*[a-z\d]*([.#][\w-]+)\s*$/i.exec(selector)?.[1];
      if (name) names[display === 'none' ? 'add' : 'delete'](name);
    }
  }
}
function isHidden(own, names) {
  if (own.hidden !== undefined || (own.style && /display\s*:\s*none/i.test(own.style))) return true;
  if (!names.size || /display\s*:/i.test(own.style ?? '')) return false;
  return names.has('#' + own.id) || !!own.class?.split(/\s+/).some((name) => names.has('.' + name));
}

const NEEDED = new Set(['colspan', 'rowspan', 'span', 'style', 'class', 'id', 'hidden', 'selected', 'checked', 'type', 'value']);
/** The end of the tag whose name ends at `at`, and the attributes that matter for a table. */
function attributesAt(html, at) {
  const own = {};
  const step = /[\s/]*(?:(>)|([^\s=>/]+|=)(\s*=\s*)?)/y;
  for (;;) {
    step.lastIndex = at;
    const [, end, name, equals] = step.exec(html) ?? [];
    if (!end && !name) return { own, end: html.length };
    at = step.lastIndex;
    if (end) return { own, end: at };
    let value = '';
    if (equals) {
      const quote = html[at];
      if (quote === '"' || quote === "'") {
        const close = html.indexOf(quote, at + 1);
        value = html.slice(at + 1, close < 0 ? html.length : close);
        at = close < 0 ? html.length : close + 1;
      } else {
        const from = at;
        while (at < html.length && !/[\s>]/.test(html[at])) at++;
        value = html.slice(from, at);
      }
    }
    const key = name.toLowerCase();
    if (NEEDED.has(key)) own[key] ??= value;
  }
}

function newLine(cell) {
  if (cell.line.trim()) cell.lines.push(cell.line);
  cell.line = '';
}
function write(cell, source) {
  let text = source.replace(/[\t\n\f\r ]+/g, ' ');
  if (text[0] === ' ' && (!cell.line || cell.line.endsWith(' '))) text = text.slice(1);
  if (!text) return;
  cell.line += text.includes('&') ? written(text) : text;
  cell.isOwn ||= text !== ' ';
}
const textOf = ({ lines, line }) =>
  [...lines, line]
    .map((own) => own.replaceAll('\u00a0', ' ').trim())
    .join('\n')
    .trim();

/** A list to choose from shows one of its words. */
function endList(cell) {
  const { list } = cell;
  if (!list) return;
  cell.list = null;
  const chosen = list.filter(({ isChosen }) => isChosen);
  const text = (chosen.length ? chosen : list.slice(0, 1)).map((own) => textOf(own)).join(' ');
  if (!text) return;
  cell.line += ` ${text} `;
  cell.isOwn = true;
}
function endCell(table) {
  const { cell, row } = table;
  if (!cell) return;
  endList(cell);
  const text = textOf(cell);
  if (cell.isCut || (cell.isGone && text)) table.cut++;
  if (text && !cell.isGone) {
    row.values[cell.at] = text;
    table.width = Math.max(table.width, cell.at + 1);
    if (cell.isOwn) table.filled++;
  }
  table.cell = null;
}
function endRow(table, outer) {
  endCell(table);
  const { row, below } = table;
  if (!row) return;
  below.forEach((left, column) => left && below[column]--);
  for (const { at, columns, rows } of row.tall) {
    for (let i = at; i < at + columns; i++) below[i] = Math.max(below[i] ?? 0, rows - 1);
    if (row.values[at]) table.merged.push({ row: table.rows.length, column: at, end: table.rows.length + rows - 1 });
  }
  if (row.at) {
    if (row.isHidden) table.hidden.push(table.rows.length);
    if (row.isHeading) table.headings.add(table.rows.length);
    table.rows.push(row.values);
  }
  // Nothing may be missing from the cell around this table either.
  if (outer && !table.isHidden) {
    newLine(outer);
    outer.line = row.values.filter(Boolean).join(' ');
    newLine(outer);
  }
  table.row = null;
}
function startRow(table, isGone, outer) {
  endRow(table, outer);
  table.row = { values: [], at: 0, tall: [], isHidden: table.isGroupHidden || isGone, isHeading: true };
}
/** As many as a browser allows. A cell that reaches further is a mistake or an attack. */
const span = (text, most) => Math.min(most, Math.max(1, parseInt(text, 10) || 1));
function startCell(table, own, isGone, isHeading, outer) {
  endCell(table);
  if (!table.row) startRow(table, false, outer);
  const { row, below } = table;
  while (below[row.at]) row.at++;
  table.cell = { at: row.at, lines: [], line: '', isOwn: false, isGone: isGone && table.isUneven, isHidden: isGone || row.isHidden };
  if (table.cell.isGone) return;
  if (!isHeading && !table.isHead) row.isHeading = false;
  const columns = span(own.colspan, 1000);
  const rows = own.rowspan === '0' ? 65534 : span(own.rowspan, 65534);
  if (rows > 1) row.tall.push({ at: row.at, columns, rows });
  // A wide cell stands above the columns that are shown.
  if (!row.isHidden) for (let i = 0; i < columns; i++) (isGone ? table.veiled : table.seen).add(row.at + i);
  row.at += columns;
}

/** Excel writes a hidden column down before the rows, other programs in every cell. */
function columnsOf(table, own, isGone) {
  const columns = span(own.span, 1000);
  if (isGone) for (let i = 0; i < columns; i++) table.closed.add(table.columns + i);
  table.columns += columns;
}

/** Leaves out the empty rows around a table. `hidden` follows. */
function trimmed({ rows, merged, hidden, width, filled, heading, headings, isInner, isHidden, closed, veiled, seen, cut }) {
  const spread = fillMerged(rows, merged);
  let from = 0;
  let to = rows.length;
  while (from < to && !rows[from].some(Boolean)) from++;
  while (to > from && !rows[to - 1].some(Boolean)) to--;
  return {
    title: heading ? textOf(heading).replaceAll('\n', ' ') : '',
    rows: rows.slice(from, to),
    hidden: {
      rows: hidden.filter((at) => at >= from && at < to).map((at) => at - from),
      columns: Array.from({ length: width }, (_, i) => i).filter((i) => closed.has(i) || (veiled.has(i) && !seen.has(i))),
    },
    width,
    filled,
    cut,
    spread,
    isInner,
    isHidden,
    isNamed: headings.has(from),
  };
}

const TAG = /<(\/?)([a-z][^\s/>]*)/iy;

/**
 * Reads a page from its first letter to its last. A cell that the page hides keeps its place, or the columns behind it
 * would move; but in the tables of `uneven` it has none, as in a browser.
 */
function scan(html, progress, uneven = new Set()) {
  const all = [];
  const open = [];
  const names = new Set();
  /** What Excel cuts off at the edge of a cell comes back as a hidden end of the text. */
  const isExcel = /<meta\s[^>]*\bcontent\s*=\s*["']?Microsoft Excel/i.test(html.slice(0, 8192));
  const close = () => {
    const table = open.pop();
    endRow(table, open.at(-1)?.cell);
  };
  let isMore = false;
  let veil = null;
  let at = 0;
  let told = 0;
  while (at < html.length) {
    if (at - told > 1 << 20) progress?.((told = at), html.length);
    const table = open.at(-1);
    const cell = table?.cell;
    const target = cell?.list ? cell.list.at(-1) : (cell ?? table?.title);
    const isVeiled = veil?.level === open.length;
    const next = html.indexOf('<', at);
    if (next !== at && (target || (!table && !isMore && !isVeiled))) {
      const text = html.slice(at, next < 0 ? html.length : next);
      if (!target) isMore = !!written(text).replaceAll('\u00a0', ' ').trim();
      else if (!isVeiled) write(target, text);
      else if (cell && text.trim()) cell.isCut = true;
    }
    if (next < 0) break;
    TAG.lastIndex = next;
    const [tag, slash, word = ''] = TAG.exec(html) ?? [];
    if (!tag) {
      const isComment = html.startsWith('<!--', next);
      if (isComment || /[!?/]/.test(html[next + 1])) {
        const end = isComment ? html.indexOf('-->', next + 4) : html.indexOf('>', next);
        at = end < 0 ? html.length : end + (isComment ? 3 : 1);
      } else {
        if (target && !isVeiled) write(target, '&lt;');
        at = next + 1;
      }
      continue;
    }
    const name = word.toLowerCase();
    const { own, end } = attributesAt(html, next + tag.length);
    at = end;
    if (SILENT.has(name)) {
      const last = slash ? null : new RegExp(`</${name}[\\s/>]`, 'gi');
      if (last) last.lastIndex = at;
      const from = at;
      at = last?.exec(html)?.index ?? at;
      if (name === 'style') readStyles(html.slice(from, at), names);
      continue;
    }
    if (veil && name === veil.name) {
      veil.depth += slash ? -1 : 1;
      if (!veil.depth) veil = null;
      continue;
    }
    if (isVeiled && table && (PARTS.has(name) || (name === 'table' && slash))) veil = null;
    const isGone = !slash && isHidden(own, names);
    if (name === 'table') {
      if (slash) {
        if (table) close();
        continue;
      }
      const fresh = {
        rows: [], hidden: [], below: [], merged: [], headings: new Set(), width: 0, filled: 0, cut: 0, columns: 0,
        closed: new Set(), veiled: new Set(), seen: new Set(),
        isInner: !!table,
        isHidden: isGone || !!veil || !!table?.isHidden || !!cell?.isHidden,
        isUneven: uneven.has(all.length),
      };
      open.push(fresh);
      all.push(fresh);
    } else if (isGone && !veil && !isExcel && !PARTS.has(name) && !OPEN_ENDED.has(name)) veil = { name, depth: 1, level: open.length };
    else if (table) {
      const outer = open.at(-2)?.cell;
      if (name === 'tr') {
        if (slash) endRow(table, outer);
        else startRow(table, isGone, outer);
      } else if (name === 'td' || name === 'th') {
        if (slash) endCell(table);
        else startCell(table, own, isGone, name === 'th', outer);
      } else if (name === 'col') columnsOf(table, own, isGone);
      else if (name === 'tbody' || name === 'thead' || name === 'tfoot') {
        endRow(table, outer);
        // A merged cell ends with its group.
        for (const own of table.merged) own.end = Math.min(own.end, table.rows.length - 1);
        Object.assign(table, { below: [], isGroupHidden: isGone, isHead: name === 'thead' && !slash });
      } else if (name === 'caption') table.title = slash ? null : (table.heading = { lines: [], line: '' });
      else if (isVeiled) continue;
      else if (cell && name === 'select') {
        endList(cell);
        if (!slash) cell.list = [];
      } else if (cell?.list && name === 'option') {
        if (!slash) cell.list.push({ lines: [], line: '', isChosen: own.selected !== undefined });
      } else if (cell && name === 'input') {
        const type = own.type ?? '';
        if (/^(?:checkbox|radio)$/i.test(type)) write(cell, own.checked === undefined ? '' : ' ✓ ');
        else if (FIELDS.test(type) && own.value) write(cell, ` ${own.value} `);
      } else if (target && name === 'br') {
        target.lines.push(target.line);
        target.line = '';
      } else if (target && BLOCKS.has(name)) newLine(target);
    }
  }
  while (open.length) close();
  return { all, isMore };
}

/**
 * Every table with content of its own: `{ title, rows, hidden, width, filled, cut, isInner, isHidden, isNamed }`.
 * `hidden` names the rows and columns that the page does not show, and `cut` is the number of cells with a text that it
 * does not show, which is left out. A table inside another one comes by itself, and as text in the cell around it. One
 * that only arranges others is left out. `about.isMore` tells that there are words around the tables.
 */
export function tablesOf(html, progress, about = {}) {
  let page = scan(html, progress);
  // A place that is hidden in one row and shown in another: whoever keeps it moves the values below a wrong heading.
  const uneven = page.all.flatMap(({ veiled, seen }, i) => ([...veiled].some((place) => seen.has(place)) ? [i] : []));
  if (uneven.length) page = scan(html, progress, new Set(uneven));
  about.isMore = page.isMore;
  return page.all.filter(({ filled }) => filled).map(trimmed);
}

/**
 * The rows of a DIF file, an exchange format of the first spreadsheets that is still offered. The values stay as they
 * are written: whoever reads 03.11.2025 as a date here would have to guess which number is the month.
 */
export function difRows(text) {
  const lines = text.split(/\r?\n/);
  const rows = [];
  for (let i = lines.indexOf('BOT') - 1; i > 0 && i + 1 < lines.length; ) {
    const [type, ...value] = lines[i++].split(',');
    let data = lines[i++];
    while (data.split('"').length % 2 === 0 && i < lines.length) data += '\n' + lines[i++];
    if (type === '-1') {
      if (data.trim() !== 'BOT') break;
      rows.push([]);
    } else if (type === '1') rows.at(-1).push(/^".*"$/s.test(data) ? data.slice(1, -1).replaceAll('""', '"') : data);
    else rows.at(-1).push(data.trim() === 'V' ? value.join(',').trim() : data.trim());
  }
  return rows;
}

const same = (a, b) => a.length === b.length && a.every((text, i) => (text ?? '') === (b[i] ?? ''));

/** Those that the page shows, or all when it shows none. */
export const shownOf = (tables) => (tables.some((own) => !own.isHidden) ? tables.filter((own) => !own.isHidden) : tables);

export const count = (number) => number.toLocaleString('tr-TR');
/** What to call the tables when there is one to choose, with all of them below each other as the last. */
export function choicesOf(tables) {
  const titles = tables.map(
    ({ title, rows, width, isHidden }, i) => `${title || `Tablo ${i + 1}`} (${isHidden ? 'gizli, ' : ''}${count(Math.max(1, rows.length - 1))} satır, ${count(width)} sütun)`,
  );
  const shown = shownOf(tables).length;
  return shown > 1 ? [...titles, `${shown < tables.length ? 'Görünen' : 'Bütün'} tablolar, alt alta`] : titles;
}

/**
 * The tables of a page below each other, as Excel shows them. A heading that comes again on every page is kept once, and
 * `again` counts the others. A row of data may come again too, so it has to be a heading beyond doubt.
 */
export function stacked(tables) {
  const shown = shownOf(tables);
  const outer = shown.filter(({ isInner }) => !isInner);
  const parts = outer.length > 1 ? outer : shown;
  const spread = { written: parts.some((own) => own.spread?.written), left: parts.some((own) => own.spread?.left) };
  const out = { title: '', rows: [], hidden: { rows: [], columns: [] }, width: Math.max(...parts.map(({ width }) => width)), cut: parts.reduce((sum, { cut }) => sum + cut, 0), again: 0, spread };
  const isNamed = parts[0].isNamed || startsWithHeadings(parts[0].rows);
  // A column that is hidden in all of them stays, and is told. Hidden in some, it would stand below a heading that is shown.
  out.hidden.columns = parts[0].hidden.columns.filter((at) => parts.every(({ hidden, width }) => width <= at || hidden.columns.includes(at)));
  parts.forEach(({ rows: all, hidden }, i) => {
    const gone = new Set(hidden.columns.filter((at) => !out.hidden.columns.includes(at)));
    const rows = gone.size ? all.map((row) => row.filter((text, at) => !gone.has(at) || (text && !++out.cut))) : all;
    const again = i && isNamed && rows.length > 1 && same(rows[0], parts[0].rows[0]) ? 1 : 0;
    out.again += again;
    for (const at of hidden.rows) if (at >= again) out.hidden.rows.push(at - again + out.rows.length);
    for (let at = again; at < rows.length; at++) out.rows.push(rows[at]);
  });
  return out;
}

/** Which one somebody most likely means: the largest, or all when one table is spread over several pages. */
export function likely(tables) {
  const shown = shownOf(tables);
  const [{ rows, width }] = shown;
  if (shown.length > 1 && shown.every((own) => own.width === width && same(own.rows[0], rows[0]))) return tables.length;
  return tables.indexOf(shown.reduce((best, own) => (own.filled > best.filled ? own : best)));
}
