// The table: an index over the source, a set of declarative options, and the state each row ends up in.
import { CHUNK, formatCsv, isRisky, readBlock, readTable } from './csv.js';
import {
  ALL,
  DETECTORS,
  NAME,
  PARTIES,
  PLACES,
  THINGS,
  WORKS,
  columnContext,
  detect,
  detectHeading,
  detectHeadings,
  explains,
  findBirths,
  leftOver,
  remains,
  verified,
} from './detect.js';
import { compileDoubts, compileFilters, readOrdered } from './filter.js';
import { readPeriod } from './values.js';
import { createWatcher, inferReplaced, inferType, isOrdered, measured } from './infer.js';
import { FULL, HIDDEN, createMasker } from './mask.js';
import { readMerged, readMergedBlock, unify } from './merge.js';
import { areNames, isSumLabel, sumTail } from './people.js';
import { compileSteps, fold, lower, rulesFor, typeAfter } from './text.js';
import { asksForTotals, createTotals, isTotalNow } from './totals.js';

const NO_ROWS = 'Bu seçimle tabloda hiç satır kalmıyor. Koşulları gözden geçirin.';

// What a cell looks like in the output, from quiet to urgent.
export const BLANK = 0;
const PLAIN = 1;
export const GUARDED = 2;
export const MASKED = 3;
export const OPEN = 4;

export const newKey = () => crypto.getRandomValues(new Uint8Array(32));

export function defaultOptions(width, hasHeaders) {
  return {
    columns: Array.from({ length: width }, (_, column) => column),
    masks: new Map(),
    personal: 0,
    mode: FULL,
    allowed: 0,
    allowedColumns: new Set(),
    trim: false,
    dropEmpty: false,
    unique: false,
    uniqueBy: null,
    filters: [],
    removed: new Set(),
    replace: [],
    transforms: new Map(),
    readings: new Map(),
    sort: null,
    hasHeaders,
    key: newKey(),
  };
}

// Bit sets: one bit per row, so a million rows cost 125 KB.
export const bits = (length) => new Uint8Array(Math.ceil(length / 8));
const setBit = (set, i) => {
  set[i >> 3] |= 1 << (i & 7);
};
export const hasBit = (set, i) => !!(set && set[i >> 3] & (1 << (i & 7)));
export function countBits(set) {
  let count = 0;
  for (let byte of set) for (; byte; byte &= byte - 1) count++;
  return count;
}

/** `rules` counts the cells that each replacement changes, `texts` those that somebody should read. */
const newAudit = () => ({
  hits: new Map(),
  places: new Map(),
  sure: new Map(),
  rules: new Map(),
  unread: new Map(),
  texts: new Map(),
  spaces: 0,
  blank: 0,
});
const bump = (map, key, by = 1) => map.set(key, (map.get(key) || 0) + by);

/** Cells whose value matches any of the given categories. */
export function countHits(audit, flags) {
  let total = 0;
  for (const [found, count] of audit.hits) if (found & flags) total += count;
  return total;
}
/** `[{ column, count }]` for one category, busiest first. */
export function placesOf(audit, flag) {
  const out = [];
  for (const [key, count] of audit.places) if (key % 4096 === flag) out.push({ column: Math.floor(key / 4096), count });
  return out.sort((a, b) => b.count - a.count || a.column - b.column);
}

function mergeAudits(blocks) {
  const all = newAudit();
  for (const { audit } of blocks) {
    all.spaces += audit.spaces;
    all.blank += audit.blank;
    for (const name of ['hits', 'places', 'sure', 'rules', 'unread']) for (const [key, count] of audit[name]) bump(all[name], key, count);
    for (const [key, { count, id }] of audit.texts) noteText(all.texts, key, id, count);
  }
  return all;
}

const BRIEF = 0;
const LONG = 1;
const SENTENCE = 2;
function noteText(texts, key, id, count = 1) {
  const own = texts.get(key);
  if (own) own.count += count;
  else texts.set(key, { count, id });
}
const TWO_WORDS = /\p{L}{2}\S*\s\P{L}*\p{L}{2}/u;
/** "Kapıcı Hediyetullah beye bırakın" is a sentence, "Mavi Yapı Ltd. Şti." a title. */
const SMALL_WORDS = /(?:^|\s)\p{Ll}{3}.*\s\p{Ll}{3}/su;
/** A name may be in a text that no list knows. Two words are BRIEF, from four on it is LONG or a SENTENCE; otherwise -1. */
function textKind(text) {
  if (text.length < 5 || !text.includes(' ')) return -1;
  // Pages of text need no closer look, and in millions of characters the patterns would run out of memory.
  if (text.length > 4000) return SENTENCE;
  if (!TWO_WORDS.test(text)) return -1;
  let spaces = 0;
  for (let at = text.indexOf(' '); at !== -1 && spaces < 3; at = text.indexOf(' ', at + 1)) spaces++;
  return spaces < 3 || text.length < 16 ? BRIEF : SMALL_WORDS.test(text) ? SENTENCE : LONG;
}

/** What a column of the output holds: replacements and changes of notation are already part of it. */
export function outputType(table, column) {
  const steps = table.options.transforms.get(column) ?? [];
  return steps.reduce((type, step) => typeAfter(step, type), table.types?.[column] ?? { kind: 'text' });
}

/** Turns one source row into what the output shows. Built once per run, then called for every row. */
export function createProjector(table) {
  const { options, edits, types = [] } = table;
  const { columns, masks, personal, mode, trim, dropEmpty, hasHeaders, removed, filters } = options;
  const width = columns.length;
  const contexts = columns.map((column) => table.context?.get(column) ?? 0);
  const modes = columns.map((column) => masks.get(column) ?? null);
  const allowed = columns.map((column) => (options.allowedColumns.has(column) ? ALL : options.allowed));
  const steps = columns.map((column) => compileSteps(options, column, types[column]));
  const rules = columns.flatMap((column) => {
    const own = rulesFor(options.replace, column);
    return own.length ? [{ column, own }] : [];
  });
  const mask = createMasker(options.key);
  const spareSteps = new Map();
  const typeOf = (column) => outputType(table, column);
  const meets = filters.length ? compileFilters(filters, typeOf) : null;
  const doubts = meets && compileDoubts(filters, typeOf);
  // A total is no longer true once rows are left out, and "over 1.000" does not mean it.
  const totals = meets && !asksForTotals(filters) ? table.totals : null;
  const keyColumns = options.uniqueBy?.length ? options.uniqueBy : null;

  function cell(source, edit, column) {
    let value = edit?.get(column) ?? source[column] ?? '';
    if (!value) return value;
    if (trim) value = value.trim();
    const place = columns.indexOf(column);
    let step = steps[place];
    if (place === -1) {
      if (!spareSteps.has(column)) spareSteps.set(column, compileSteps(options, column, types[column]));
      step = spareSteps.get(column);
    }
    return step ? step(value) : value;
  }

  /**
   * What an edit or a replacement has left of the personal data that stood in a cell. Without it "ayse@firma.com" would
   * show itself as soon as its sign is replaced.
   */
  function left(value, source, edit, column, context, flags) {
    let more = 0;
    for (const before of new Set([source[column], edit?.get(column)]))
      if (before && before !== value) more |= leftOver(before, value, detect(before, context) & ~flags);
    return more;
  }

  /** Values before masking. */
  function clean(source, id, audit) {
    const edit = edits.size ? edits.get(id) : undefined;
    const out = new Array(width);
    if (hasHeaders && id === 0) {
      for (let i = 0; i < width; i++) out[i] = edit?.get(columns[i]) ?? source[columns[i]] ?? '';
      return out;
    }
    for (let i = 0; i < width; i++) {
      let value = edit?.get(columns[i]) ?? source[columns[i]] ?? '';
      if (value) {
        if (audit || trim) {
          const trimmed = value.trim();
          if (audit && trimmed !== value) audit.spaces++;
          if (trim) value = trimmed;
        }
        if (steps[i]) value = steps[i](value);
      }
      out[i] = value;
    }
    return out;
  }

  /** False for rows that a condition, a deletion or the blank-row rule leaves out. */
  function accepts(source, id, values, audit) {
    if (hasHeaders && id === 0) return true;
    if (removed.size && removed.has(id)) return false;
    if (audit || dropEmpty) {
      if (values.every((value) => !value || !value.trim())) {
        if (audit) audit.blank++;
        if (dropEmpty) return false;
      }
    }
    if (meets) {
      if (totals?.has(id)) return false;
      const edit = edits.size ? edits.get(id) : undefined;
      const read = (column) => cell(source, edit, column);
      const isIn = meets(read);
      const unread = audit && doubts?.(read, isIn);
      if (unread !== undefined) bump(audit.unread, unread * 2 + Number(isIn));
      return isIn;
    }
    return true;
  }

  /** Counts the cells of a row that each replacement changes. */
  function tally(source, id, counts) {
    const edit = edits.size ? edits.get(id) : undefined;
    for (const { column, own } of rules) {
      let text = edit?.get(column) ?? source[column] ?? '';
      if (trim) text = text.trim();
      for (const { index, apply } of own) {
        const next = apply(text);
        if (next !== text) bump(counts, index);
        text = next;
      }
    }
  }

  /** What makes two rows the same. Hidden values are compared as they are, not as their mask. */
  function identity(source, id, values) {
    if (!keyColumns) return JSON.stringify(values);
    const edit = edits.size ? edits.get(id) : undefined;
    const key = keyColumns.map((column) => fold(cell(source, edit, column)).trim());
    return key.some(Boolean) ? JSON.stringify(key) : '#' + id;
  }

  /**
   * Applies the masks in place. `note` collects states, categories and statistics. A heading stays readable in a hidden
   * column, unless it is personal data itself: then the first row was no heading at all. The word "Toplam" in a row with
   * totals stays as well, or the sum would pass for one more entry of the list.
   */
  function finish(values, id, note, source) {
    const header = hasHeaders && id === 0;
    const edit = edits.size ? edits.get(id) : undefined;
    const isTotal = !header && !!table.totals?.has(id);
    const headings = header && detectHeadings(source.map((own, column) => edit?.get(column) ?? own ?? ''), table.people);
    for (let i = 0; i < width; i++) {
      const value = values[i];
      let state = BLANK;
      if (value) {
        let chosen = modes[i];
        let flags = 0;
        if (header) flags = headings[columns[i]].flags;
        else if (note || personal || (chosen && chosen !== FULL)) {
          flags = detect(value, contexts[i]);
          if (steps[i] || edit?.has(columns[i])) flags |= left(value, source, edit, columns[i], contexts[i], flags);
        }
        if ((header && !flags) || (isTotal && chosen && isSumLabel(value))) chosen = null;
        const audit = note?.audit;
        if (audit && flags) {
          bump(audit.hits, flags);
          const sure = verified(value, flags);
          for (const { flag } of DETECTORS) {
            if (!(flags & flag)) continue;
            bump(audit.places, columns[i] * 4096 + flag);
            if (sure & flag) bump(audit.sure, flag);
          }
        }
        let open = flags & ~allowed[i];
        if (chosen || personal & flags) {
          const own = chosen ? flags : flags & personal;
          const tail = isTotal ? sumTail(value) : '';
          values[i] = header
            ? mask.heading(value, own, chosen ?? mode, headings[columns[i]].names)
            : mask(tail ? value.slice(0, -tail.length) : value, own, chosen ?? mode, !!chosen) + tail;
          state = MASKED;
          open &= ~personal;
          // Where only a part is hidden, another kind may stay readable in the rest.
          if (chosen || values[i] === HIDDEN || (mode === FULL && !header)) open = 0;
          else if (open && !header) open &= detect(remains(value, flags & personal), contexts[i]);
          if (note) {
            note.masked++;
            if (!chosen) note.locked?.add(columns[i]);
          }
        } else if (note && flags && !open) note.allowed++;
        if (note && open) {
          state = OPEN;
          note.pending++;
        }
        if (note && isRisky(values[i])) {
          note.guards++;
          if (state !== OPEN) state = GUARDED;
        } else if (state === BLANK) state = PLAIN;
        if (note?.flags) note.flags[i] = flags;
        if (audit && !header && !(contexts[i] & THINGS) && allowed[i] !== ALL) {
          // What nobody has recognised, once everything that was found is hidden.
          const hidden = chosen || (mode === FULL && (state === MASKED || open));
          const rest = hidden ? '' : flags ? remains(value, flags) : value;
          const kind = textKind(rest);
          if (kind >= (contexts[i] & PLACES ? SENTENCE : BRIEF) && !isSumLabel(rest)) noteText(audit.texts, columns[i] * 4 + kind, id);
        }
      }
      if (note?.states) note.states[i] = state;
    }
    return values;
  }

  /** The value of a column that was left out of the output. Its masks stay in force, and personal data is not read out. */
  function aside(source, edit, column) {
    const value = cell(source, edit, column);
    const context = table.context?.get(column) ?? 0;
    let flags = value ? detect(value, context) : 0;
    if (value) flags |= left(value, source, edit, column, context, flags);
    const chosen = masks.get(column);
    if (value && (chosen || personal & flags)) return { value: mask(value, chosen ? flags : flags & personal, chosen ?? mode, !!chosen), covered: true };
    const open = flags & ~(options.allowedColumns.has(column) ? ALL : options.allowed);
    return open ? { value: HIDDEN, covered: true } : { value, covered: false };
  }

  return {
    width,
    clean,
    accepts,
    identity,
    finish,
    tally,
    cell,
    aside,
    row: (source, id, note) => finish(clean(source, id), id, note, source),
  };
}

const SEGMENTS = 192;
const NUMERIC = /^[+\-−(]?\s?%?\s?[₺$€£]?\s?\d[\d.,]*(?:\s?(?:%|[KMGTP]B|TL|₺|\$|€|£))?\)?$/;

/** Reduces per-row states to at most `limit` rings, keeping the most urgent state of each group. */
function reduceStates(states, rows, width, limit) {
  if (rows <= limit) return { rings: rows, states: states.slice(0, rows * width) };
  const out = new Uint8Array(limit * width);
  for (let ring = 0; ring < limit; ring++) {
    const from = Math.floor((ring * rows) / limit);
    const to = Math.floor(((ring + 1) * rows) / limit);
    for (let row = from; row < to; row++)
      for (let i = 0; i < width; i++) {
        const state = states[row * width + i];
        if (state > out[ring * width + i]) out[ring * width + i] = state;
      }
  }
  return { rings: limit, states: out };
}

/**
 * What is known about whole columns: from their headings, and from values that speak for themselves. A new heading adds to
 * what was known `before` and never takes anything back: whoever calls "Doğum Tarihi" just "Tarih" gives nothing free.
 */
function contextOf(labels, known, before) {
  const context = columnContext(labels ? labels.map((label) => label.slice(0, 200)) : [], known);
  if (!before) return context;
  const all = new Map();
  for (const column of new Set([...before.keys(), ...context.keys()])) {
    const old = before.get(column) ?? 0;
    const now = context.get(column) ?? 0;
    const flags = ((old | now) & ~WORKS) | (old & now & WORKS);
    if (flags) all.set(column, flags);
  }
  return all;
}
/** The first rows are enough to tell what a column holds. */
const sampleOf = (rows) => rows.slice(0, Math.max(24, Math.min(200, Math.ceil(40000 / (rows[0]?.length || 1)))));
/** Columns that hold people although no heading says so. */
function findPeople(rows, context) {
  const sample = sampleOf(rows);
  const found = [];
  for (let column = 0; column < (rows[0]?.length ?? 0); column++) {
    const own = context.get(column) ?? 0;
    if (!(own & NAME) && areNames(sample.map((row) => row[column] ?? ''), !!(own & WORKS))) found.push(column);
  }
  return found;
}
/** What the values say: `{ people, births }`, lists of columns. */
function knownOf(labels, rows, people) {
  const context = columnContext(labels || [], { people });
  return { people, births: findBirths(labels || [], sampleOf(rows), context) };
}
/** The same for a few rows that begin with their headings. `given` is what is known about them from elsewhere. */
export function contextOfRows([labels, ...rows], given) {
  return contextOf(labels, knownOf(labels, rows, findPeople(rows, columnContext(labels))), given);
}

/** Short texts that differ from row to row: "HAVALE MEHMET DAĞTEKİN" may name anybody, "Teslim edildi" does not. */
function isVaried(values) {
  const texts = values.filter((value) => textKind(value) >= 0);
  return texts.length > 4 && new Set(texts).size >= texts.length * (texts.length < 20 ? 0.8 : 0.6);
}

/** What the columns hold, once every row has been seen. `watchers` has one entry per file. */
function settle(table, watchers) {
  const labels = table.options.hasHeaders ? table.labels : [];
  if (table.sources) Object.assign(table, unify(table.sources, watchers, labels));
  else {
    const [watcher] = watchers;
    table.habits = watcher.habits(table.known, { labels, delimiter: table.delimiter });
    table.types = watcher.notations(table.known, table.habits).map((notation, column) => inferType(watcher.values(column), notation));
  }
  table.found = table.types;
  table.varied = new Set(table.types.flatMap((_, column) => (isVaried(watchers.flatMap((own) => own.values(column))) ? [column] : [])));
}

const LOOKS = 24;
/**
 * Replacements can change what a column holds: 12,5 becomes 12.5, and "3 adet" becomes 3. `readings` holds what a
 * person has said about columns whose notation was a guess: `{ style }` or `{ order }`.
 */
async function settleAgain(table, blocks) {
  const { replace, readings, hasHeaders } = table.options;
  table.types = [...table.found];
  const touched = table.found.flatMap((_, column) => (rulesFor(replace, column).length ? [column] : []));
  if (!touched.length && !readings.size) return;
  const watcher = createWatcher(table.width);
  const every = Math.max(1, blocks.length / LOOKS);
  for (let at = 0; at < blocks.length; at += every) {
    const block = blocks[Math.floor(at)];
    watcher.add(await rowsOfBlock(table, block), Number(hasHeaders && !block.first));
  }
  for (const [column, own] of readings)
    table.types[column] = inferType(watcher.values(column), { style: 'tr', order: 'dmy', ...own, open: { style: !!own.style, order: !!own.order } });
  for (const column of touched) {
    const step = compileSteps({ replace }, column);
    const before = watcher.values(column);
    table.types[column] = inferReplaced(before, before.map(step), table.types[column], table.habits, readings.get(column));
  }
}

function scan(table, projector, { first, start, end, source, repaired }, rows, { skip, seen, rings }) {
  const { options, edits } = table;
  const { width } = projector;
  const length = rows.length;
  if (!first) {
    const edit = edits.get(0);
    table.labels = rows[0].map((label, column) => (edit?.get(column) ?? label).slice(0, 500));
    table.openHeadings = [];
  }
  const audit = newAudit();
  const mayDrop =
    options.unique || options.uniqueBy || options.dropEmpty || options.removed.size > 0 || options.filters.length > 0;
  const kept = mayDrop ? bits(length) : null;
  let guarded = null;
  let sensitive = null;
  let count = 0;
  let guardRows = 0;
  let reviewRows = 0;
  let protectedCount = 0;
  let pendingCount = 0;
  let maskedCount = 0;
  let allowedCount = 0;
  const textColumns = bits(width);
  const report = [];
  const note = { audit, states: new Uint8Array(width), pending: 0, guards: 0, masked: 0, allowed: 0 };
  const body = rings ? new Uint8Array(length * width) : null;
  for (let i = 0; i < length; i++) {
    const id = first + i;
    const header = options.hasHeaders && !id;
    const clean = projector.clean(rows[i], id, audit);
    if (!projector.accepts(rows[i], id, clean, audit) || hasBit(skip, i)) continue;
    if (seen && !header) {
      const key = projector.identity(rows[i], id, clean);
      if (seen.has(key)) continue;
      seen.add(key);
    }
    note.pending = note.guards = note.masked = note.allowed = 0;
    const before = header ? [...clean] : null;
    const values = projector.finish(clean, id, note, rows[i]);
    if (kept) setBit(kept, i);
    if (header) {
      table.openHeadings = options.columns.filter((_, place) => note.states[place] === OPEN);
      for (const [place, value] of values.entries()) {
        // Of a heading that shows two kinds of data, one may be hidden while the other still stands open.
        if (value !== before[place]) table.labels[options.columns[place]] = value;
        if (isRisky(value) && report.length < 12) report.push({ id, column: options.columns[place], value: excerpt(value) });
      }
    } else {
      projector.tally(rows[i], id, audit.rules);
      if (body) body.set(note.states, (count - Number(options.hasHeaders && !first)) * width);
      for (let place = 0; place < width; place++) {
        const value = values[place];
        if (!value) continue;
        if (!hasBit(textColumns, place) && !NUMERIC.test(value)) setBit(textColumns, place);
        if (note.guards && report.length < 12 && isRisky(value))
          report.push({
            id,
            column: options.columns[place],
            value: excerpt(value),
          });
      }
    }
    if (note.guards) {
      setBit((guarded ??= bits(length)), i);
      guardRows++;
      protectedCount += note.guards;
    }
    if (note.pending) {
      setBit((sensitive ??= bits(length)), i);
      reviewRows++;
      pendingCount += note.pending;
    }
    maskedCount += note.masked;
    allowedCount += note.allowed;
    count++;
  }
  const block = {
    start,
    end,
    first,
    source,
    repaired,
    audit,
    length,
    count,
    kept: count === length ? null : kept,
    guarded,
    sensitive,
    textColumns,
    protectedCount,
    guardRows,
    pendingCount,
    reviewRows,
    maskedCount,
    allowedCount,
    report,
  };
  if (body) {
    block.body = reduceStates(body, count - Number(options.hasHeaders && !first), width, rings);
  }
  return block;
}

/** The start of a cell as a string of its own: a plain slice would keep the text of its whole block in memory. */
const excerpt = (value) => (' ' + value.slice(0, 90)).slice(1) + (value.length > 90 ? '…' : '');

const total = (blocks, field) => blocks.reduce((sum, block) => sum + (block[field] || 0), 0);

function finalize(table) {
  const { blocks, options } = table;
  table.uid = newId();
  table.length = total(blocks, 'length');
  table.count = total(blocks, 'count');
  table.audit = mergeAudits(blocks);
  const header = Number(options.hasHeaders);
  // A file may well consist of a heading and blank rows only; without them the heading is what is left.
  const onlyBlank = options.dropEmpty && header && table.audit.blank === table.length - header;
  if (!table.count || (table.count === header && table.length > header && !onlyBlank)) throw new Error(NO_ROWS);
  table.firstOutput = blocks.find((block) => block.count).first;
  table.totalRows = [...(table.totals ?? [])].filter((id) => isKept(blocks, id)).length;
  for (const field of ['pendingCount', 'protectedCount', 'maskedCount', 'allowedCount', 'guardRows', 'reviewRows', 'repaired'])
    table[field] = total(blocks, field);
  // Columns that somebody should read, most of it first. It is `likely` that people are named in sentences, and where others are.
  const { texts, places } = table.audit;
  table.prose = options.columns
    .flatMap((column) => {
      const context = table.context.get(column) ?? 0;
      const named = !(context & NAME) && places.has(column * 4096 + NAME);
      const kinds = table.varied.has(column) || named || context & PARTIES ? [BRIEF, LONG, SENTENCE] : [LONG, SENTENCE];
      const own = kinds.map((kind) => texts.get(column * 4 + kind)).filter(Boolean);
      if (!own.length) return [];
      return [{ column, count: total(own, 'count'), id: Math.min(...own.map(({ id }) => id)), likely: named || texts.has(column * 4 + SENTENCE) }];
    })
    .sort((a, b) => b.likely - a.likely || b.count - a.count);
  table.numeric = options.columns.map((_, place) => blocks.every((block) => !hasBit(block.textColumns, place)));
  table.report = [];
  for (const block of blocks) {
    if (table.report.length >= 12) break;
    table.report.push(...block.report.slice(0, 12 - table.report.length));
  }
  return table;
}

// Reading a large file again is slow and people scroll back and forth, so recent blocks stay parsed.
// `origin` is a plain text id because tables travel between the page and its worker as copies.
const newId = () => crypto.getRandomValues(new Uint32Array(3)).join('-');
const recent = new Map();
const RECENT = 24;
const RECENT_TABLES = 3;
export const forgetBlocks = () => recent.clear();
export async function rowsOfBlock(table, block) {
  if (table.memory) return table.memory;
  const { origin } = table;
  let cache = recent.get(origin);
  if (!cache) {
    recent.set(origin, (cache = new Map()));
    if (recent.size > RECENT_TABLES) recent.delete(recent.keys().next().value);
  }
  const known = cache.get(block.start);
  if (known) {
    cache.delete(block.start);
    cache.set(block.start, known);
    return known;
  }
  const loading = (
    table.sources
      ? readMergedBlock(table, block)
      : readBlock(table.file, block, table.delimiter, table.width, table.repair)
  ).catch((error) => {
    cache.delete(block.start);
    throw error;
  });
  cache.set(block.start, loading);
  if (cache.size > RECENT) cache.delete(cache.keys().next().value);
  return loading;
}

function preview(rows) {
  let redacted = false;
  const cells = rows.slice(0, 4).map((row) =>
    row.slice(0, 3).map((value) => {
      if (value.length > 512 || detect(value)) {
        redacted = true;
        return HIDDEN;
      }
      return value.length > 60 ? value.slice(0, 60) + '…' : value;
    }),
  );
  return { cells, redacted, width: rows[0].length };
}

const ringsFor = (table) =>
  table.memory ? 0 : Math.max(1, Math.min(SEGMENTS, Math.ceil(SEGMENTS / Math.max(1, (table.file?.size ?? 0) / CHUNK))));

/** Nobody calls a column ali@firma.com, or by the name of somebody when people are listed below: such a file starts with its data. */
function isData(label, below, people) {
  const flags = detectHeading(label);
  return !!flags && (flags & NAME ? people : !explains(label, flags, below));
}

/**
 * `known[column]` may tell `{ style, order }` of numbers and dates whose notation is certain, because a reader or this
 * page has written them. Several files have it in their `sources`. `given` is what a table that was made from another one
 * inherits: `Map<column, flags>` as in `columnContext`. `above` rows of the file stood over the headings and were left out.
 * `isChosen` tells that somebody has named the first row the headings, whatever stands in it. `people` are names that
 * are known to stand in the headings, because the table was made from another one.
 */
export async function openTable({ file, delimiter = 'auto', data, sources, addSource, repair = false, known, given, above = 0, isChosen = false, people: named }, run = {}) {
  const table = { file, delimiter, repair, above, people: named, edits: new Map(), blocks: [], origin: newId() };
  if (sources) table.sources = sources.map((source) => ({ ...source }));
  else table.known = known;
  const blocks = sources
    ? readMerged(table, addSource, { ...run, repair })
    : data
      ? [{ rows: data, start: 0, end: 0, first: 0, delimiter: ',', repaired: 0 }]
      : readTable(file, delimiter, { ...run, repair, above });
  const watchers = [];
  let projector;
  let totals = null;
  for await (const block of blocks) {
    const { rows, end, first, source = 0 } = block;
    if (!first) {
      table.delimiter = block.delimiter;
      table.width = rows[0].length;
      const mayHaveHeaders = block.delimiter !== 'lines' && (rows.length > 1 || end < (file?.size ?? 0));
      const people = findPeople(rows.slice(1), columnContext(rows[0]));
      table.startsWithData = !sources && !isChosen && mayHaveHeaders && rows[0].some((label, column) => isData(label, rows[1]?.[column] ?? '', people.includes(column)));
      const hasHeaders = !!sources || (mayHaveHeaders && !table.startsWithData);
      table.options = defaultOptions(table.width, hasHeaders);
      if (data || (!sources && file.size <= CHUNK && file.size === end)) table.memory = rows;
      if (file && end < file.size) run.preview?.(preview(rows));
      table.told = knownOf(hasHeaders && rows[0], rows.slice(1), people);
      table.context = contextOf(hasHeaders && rows[0], table.told, given);
      projector = createProjector(table);
    }
    // Many files share the room for samples.
    watchers[source] ??= createWatcher(table.width, sources && Math.max(24, Math.ceil(800 / sources.length)));
    const skip = Number(!first && table.options.hasHeaders);
    watchers[source].add(rows, skip);
    // Its last column names the file, where that was asked for.
    totals ??= createTotals(addSource ? table.width - 1 : undefined);
    if (table.width > 1 && table.delimiter !== 'lines') totals.add(rows, first, skip, source);
    table.blocks.push(scan(table, projector, block, rows, { rings: ringsFor(table) }));
  }
  run.signal?.throwIfAborted();
  settle(table, watchers);
  table.totals = await totals.settle(table, (block) => rowsOfBlock(table, block));
  table.foundTotals = table.totals;
  return finalize(table);
}

/** A counting filter: false means "certainly unique", so most rows never enter the exact comparison. */
function repeatFilter(length) {
  const size = 2 ** Math.ceil(Math.log2(Math.max(32, Math.min(length * 16, 67108864))));
  const once = bits(size);
  const twice = bits(size);
  return (text, add) => {
    let hash = 2166136261;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
    const step = (hash >>> 16) | (hash << 16) | 1;
    for (let i = 0; i < 4; i++) {
      const at = (hash + i * step) & (size - 1);
      if (add) setBit(hasBit(once, at) ? twice : once, at);
      else if (!hasBit(twice, at)) return false;
    }
    return true;
  };
}

export async function findRepeats(table, readRows, run = {}, budget = 16 * 1024 ** 2) {
  const { blocks, options, length } = table;
  const projector = createProjector(table);
  const maybe = repeatFilter(length);
  const repeats = blocks.map((block) => bits(block.length));
  const keyOf = (source, id) => {
    const values = projector.clean(source, id);
    return projector.accepts(source, id, values) ? projector.identity(source, id, values) : null;
  };
  for (const block of blocks) {
    run.signal?.throwIfAborted();
    const rows = await readRows(block);
    for (let i = 0; i < rows.length; i++) {
      const id = block.first + i;
      if (!id && options.hasHeaders) continue;
      const key = keyOf(rows[i], id);
      if (key) maybe(key, true);
    }
    run.progress?.((block.first + block.length) / 3, length, 'Tekrarlar taranıyor');
  }
  let from = Number(options.hasHeaders);
  while (from < length) {
    const seen = new Set();
    let until = length;
    let room = budget;
    for (const [index, block] of blocks.entries()) {
      run.signal?.throwIfAborted();
      if (block.first + block.length <= from) continue;
      const rows = await readRows(block);
      for (let i = Math.max(0, from - block.first); i < rows.length; i++) {
        if (hasBit(repeats[index], i)) continue;
        const key = keyOf(rows[i], block.first + i);
        if (!key || !maybe(key, false)) continue;
        if (seen.has(key)) setBit(repeats[index], i);
        else if (room > 0) {
          seen.add(key);
          room -= key.length * 2 + 64;
          if (room <= 0) until = block.first + i + 1;
        }
      }
      const done = Math.min(block.first + block.length, until);
      run.progress?.((length + done) / 3, length, 'Tekrarlar karşılaştırılıyor');
    }
    from = until;
  }
  return repeats;
}

const SORT_LIMIT = 3e6;
/** Output order as row numbers. Rows without a value go last; equal rows keep their order. */
async function sortRows(table, run = {}) {
  const { column, descending } = table.options.sort;
  const own = outputType(table, column);
  const type = measured(own);
  const ordered = isOrdered(type) || !!type.periods;
  const read = type.periods ? readPeriod : (value) => readOrdered(value, type);
  const rows = table.count - Number(table.options.hasHeaders);
  if (!ordered && rows > SORT_LIMIT)
    throw new Error('Bu kadar büyük bir tabloda metin sıralanamıyor. Önce satırları süzün.');
  const projector = createProjector(table);
  const ids = new Uint32Array(rows);
  const keys = ordered ? new Float64Array(rows) : new Array(rows);
  // The words among the numbers follow them in their own order.
  const words = (own.loose || own.periods) && rows <= SORT_LIMIT ? new Array(rows) : null;
  let at = 0;
  for (const block of table.blocks) {
    run.signal?.throwIfAborted();
    if (!block.count) continue;
    const source = await rowsOfBlock(table, block);
    for (let i = 0; i < block.length; i++) {
      const id = block.first + i;
      if ((!id && table.options.hasHeaders) || (block.kept && !hasBit(block.kept, i))) continue;
      const value = projector.cell(source[i], table.edits.get(id), column);
      ids[at] = id;
      keys[at] = ordered ? read(value) : value.trim();
      if (words && Number.isNaN(keys[at])) words[at] = value.trim();
      at++;
    }
    run.progress?.(block.end, table.file?.size, 'Sıralanıyor');
  }
  const places = new Uint32Array(rows);
  for (let i = 0; i < rows; i++) places[i] = i;
  const way = descending ? -1 : 1;
  const { compare } = new Intl.Collator('tr', { numeric: true, sensitivity: 'base' });
  const byText = (texts, a, b) => {
    if (!texts?.[a] || !texts[b]) return texts?.[a] ? -1 : texts?.[b] ? 1 : a - b;
    return compare(texts[a], texts[b]) * way || a - b;
  };
  if (ordered)
    places.sort((a, b) => {
      const x = keys[a];
      const y = keys[b];
      if (x !== x || y !== y) return x === x ? -1 : y === y ? 1 : byText(words, a, b);
      return (x - y) * way || a - b;
    });
  else places.sort((a, b) => byText(keys, a, b));
  const order = places.map((place) => ids[place]);
  if (!table.totalRows) return order;
  // Totals stay below the rows they add up.
  const above = order.filter((id) => !table.totals.has(id));
  const below = order.filter((id) => table.totals.has(id)).sort();
  order.set(above);
  order.set(below, above.length);
  return order;
}

/** Writing in a row can make it a total, or an ordinary row. */
async function totalsAfter(table, touched) {
  const totals = new Set(table.totals);
  for (const id of touched) {
    if (!id && table.options.hasHeaders) continue;
    const { source, edit } = await sourceRow(table, id);
    if (isTotalNow(source.map((value, column) => edit?.get(column) ?? value), source, !!table.foundTotals?.has(id))) totals.add(id);
    else totals.delete(id);
  }
  return totals.size ? totals : undefined;
}

/** Applies new options and cell changes; untouched blocks are carried over. */
export async function reviseTable({ table, options, changes }, run = {}) {
  const next = { ...table, blocks: [], options: options ?? table.options, order: undefined };
  next.origin = table.origin;
  if (next.sources && !next.options.hasHeaders) throw new Error('Birleştirilmiş dosyalarda başlık satırı gereklidir.');
  if (!next.options.columns.length) throw new Error('En az bir sütun görünür kalmalı.');
  const touched = changes && new Set();
  if (changes) {
    next.edits = new Map(table.edits);
    for (const { id, column, value } of changes) {
      const row = new Map(next.edits.get(id));
      if (value === undefined) row.delete(column);
      else row.set(column, value);
      if (row.size) next.edits.set(id, row);
      else next.edits.delete(id);
      touched.add(id);
    }
    next.totals = await totalsAfter({ ...next, blocks: table.blocks }, touched);
  }
  const unique = next.options.unique || !!next.options.uniqueBy;
  const headerChanged =
    next.options.hasHeaders !== table.options.hasHeaders || (touched?.has(0) && next.options.hasHeaders);
  if (headerChanged) {
    const [labels] = await rowsOfBlock(table, table.blocks[0]);
    const edit = next.edits.get(0);
    next.context = contextOf(next.options.hasHeaders && labels.map((label, column) => edit?.get(column) ?? label), table.told, table.context);
  }
  if (next.options.replace !== table.options.replace || next.options.readings !== table.options.readings) await settleAgain(next, table.blocks);
  const seen = unique && next.memory ? new Set() : null;
  const repeats = unique && !next.memory ? await findRepeats({ ...next, blocks: table.blocks }, (block) => rowsOfBlock(table, block), run) : null;
  const projector = createProjector(next);
  const partial = touched && !options && !unique && !headerChanged;
  for (const [index, block] of table.blocks.entries()) {
    run.signal?.throwIfAborted();
    if (partial && ![...touched].some((id) => id >= block.first && id < block.first + block.length)) {
      next.blocks.push(block);
      continue;
    }
    const rows = await rowsOfBlock(table, block);
    next.blocks.push(
      scan(next, projector, block, rows, { skip: repeats?.[index], seen, rings: ringsFor(next) }),
    );
    if (repeats) run.progress?.((2 * table.length + block.first + rows.length) / 3, table.length, 'Tablo güncelleniyor');
    else run.progress?.(block.end, next.file?.size);
  }
  finalize(next);
  if (next.options.sort) next.order = await sortRows(next, run);
  return next;
}

// Views: which of the kept rows are on screen, as a count and an optional bit set per block.
export function wholeView(table, { onlyGuarded = false, onlyOpen = false } = {}) {
  let sum = 0;
  const parts = table.blocks.map((block) => {
    const header = table.options.hasHeaders && !block.first;
    let count = onlyOpen ? block.reviewRows : onlyGuarded ? block.guardRows : block.count;
    const mask = onlyOpen ? block.sensitive : onlyGuarded ? block.guarded : null;
    if (header && (onlyOpen || onlyGuarded ? hasBit(mask, 0) : block.count > 0)) count--;
    sum += count;
    return { count, mask };
  });
  return { uid: newId(), total: sum, parts, narrowed: onlyGuarded || onlyOpen };
}

/** `kind` is a detector flag: only rows where that kind of data was found, hidden or not. */
export async function searchTable({ table, query = '', onlyGuarded, onlyOpen, column = null, exact = false, kind = 0 }, run = {}) {
  // Capitals typed on another keyboard, as in INFO, should still find info@firma.com.
  const wanted = [...new Set([fold(query), lower(query)])];
  const view = wholeView(table, { onlyGuarded, onlyOpen });
  if (!query && !kind) return view;
  const place = column === null ? -1 : table.options.columns.indexOf(column);
  if (column !== null && place === -1) throw new Error('Aranan sütun artık görünmüyor.');
  const match = (text) => {
    const own = fold(text);
    return wanted.some((way) => (exact ? own === way : own.includes(way)));
  };
  const projector = createProjector(table);
  const note = kind ? { flags: new Uint16Array(projector.width) } : undefined;
  const parts = [];
  let sum = 0;
  for (const [index, block] of table.blocks.entries()) {
    run.signal?.throwIfAborted();
    const part = view.parts[index];
    let count = 0;
    let mask = null;
    if (part.count) {
      const rows = await rowsOfBlock(table, block);
      for (let i = 0; i < block.length; i++) {
        const id = block.first + i;
        if ((!id && table.options.hasHeaders) || (block.kept && !hasBit(block.kept, i)) || (part.mask && !hasBit(part.mask, i)))
          continue;
        note?.flags.fill(0);
        const values = projector.row(rows[i], id, note);
        if (kind && !note.flags.some((flags) => flags & kind)) continue;
        const found = !query || (place >= 0 ? match(values[place]) : exact ? values.some(match) : match(values.join('\0')));
        if (!found) continue;
        setBit((mask ??= bits(block.length)), i);
        count++;
      }
    }
    sum += count;
    parts.push({ count, mask });
    run.progress?.(block.end, table.file?.size);
  }
  return { uid: newId(), total: sum, parts, narrowed: true };
}

const blockOf = (blocks, id) => {
  let low = 0;
  let high = blocks.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (blocks[middle].first <= id) low = middle;
    else high = middle - 1;
  }
  return low;
};

const isKept = (blocks, id) => {
  const { first, length, count, kept } = blocks[blockOf(blocks, id)];
  return id - first < length && count > 0 && (!kept || hasBit(kept, id - first));
};

/** Row numbers of a view in output order; only needed when the table is sorted. */
function orderOf(table, view) {
  if (!view?.narrowed) return table.order;
  return (view.order ??= table.order.filter((id) => {
    const index = blockOf(table.blocks, id);
    const part = view.parts[index];
    return part.count > 0 && hasBit(part.mask, id - table.blocks[index].first);
  }));
}

function shown(table, projector, source, id) {
  const { width } = projector;
  const note = { states: new Uint8Array(width), flags: new Uint16Array(width), locked: new Set(), pending: 0, guards: 0, masked: 0 };
  const values = projector.row(source, id, note);
  const edit = table.edits.get(id);
  return { id, values, states: note.states, flags: note.flags, locked: note.locked, edited: edit ? new Set(edit.keys()) : null };
}

/** `limit` rows of the view starting at `offset`, ready to display. */
export async function rowsAt(table, view, offset, limit) {
  const projector = createProjector(table);
  const out = [];
  if (table.order) {
    const order = orderOf(table, view);
    const ids = order.subarray(offset, offset + limit);
    const wanted = new Map();
    for (const id of ids) {
      const index = blockOf(table.blocks, id);
      if (!wanted.has(index)) wanted.set(index, rowsOfBlock(table, table.blocks[index]));
    }
    for (const id of ids) {
      const index = blockOf(table.blocks, id);
      out.push(shown(table, projector, (await wanted.get(index))[id - table.blocks[index].first], id));
    }
    return out;
  }
  for (const [index, part] of view.parts.entries()) {
    if (offset >= part.count) {
      offset -= part.count;
      continue;
    }
    const block = table.blocks[index];
    const rows = await rowsOfBlock(table, block);
    const plain = !part.mask && !block.kept;
    let i = 0;
    if (plain) {
      i = offset + Number(table.options.hasHeaders && !block.first);
      offset = 0;
    }
    for (; i < block.length; i++) {
      const id = block.first + i;
      if ((!id && table.options.hasHeaders) || (block.kept && !hasBit(block.kept, i)) || (part.mask && !hasBit(part.mask, i)))
        continue;
      if (offset > 0) {
        offset--;
        continue;
      }
      out.push(shown(table, projector, rows[i], id));
      if (out.length === limit) return out;
    }
  }
  return out;
}

/** Place of a row inside the view, or -1. */
export function offsetOf(table, view, id) {
  if (table.order) return orderOf(table, view).indexOf(id);
  const index = blockOf(table.blocks, id);
  const block = table.blocks[index];
  const part = view.parts[index];
  const own = id - block.first;
  if ((block.kept && !hasBit(block.kept, own)) || (part.mask && !hasBit(part.mask, own))) return -1;
  let offset = 0;
  for (let i = 0; i < index; i++) offset += view.parts[i].count;
  for (let i = 0; i < own; i++) {
    if (!(block.first + i) && table.options.hasHeaders) continue;
    if ((!block.kept || hasBit(block.kept, i)) && (!part.mask || hasBit(part.mask, i))) offset++;
  }
  return offset;
}

/** Whether the headings themselves show personal data. */
export const openHeading = ({ options, blocks }) => options.hasHeaders && hasBit(blocks[0].sensitive, 0);
/** How many rows of a view still show personal data. The headings leave with every view and count as one of them. */
export function openRows(table, view) {
  if (!table.pendingCount) return 0;
  const { total: all, parts } = wholeView(table, { onlyOpen: true });
  let sum = Number(openHeading(table));
  if (!view.narrowed) return all + sum;
  for (const [index, { count, mask }] of parts.entries()) {
    const own = view.parts[index];
    if (!count || !own.count) continue;
    for (let i = Number(table.options.hasHeaders && !index); i < table.blocks[index].length; i++) if (hasBit(mask, i) && hasBit(own.mask, i)) sum++;
  }
  return sum;
}

/** The rows of a view as a table of their own, so they can be exported. */
export function subsetTable(table, view) {
  if (!view?.total || view.parts.length !== table.blocks.length) throw new Error('İndirilecek arama sonucu yok.');
  if (!view.narrowed) return table;
  const blocks = [];
  for (const [index, part] of view.parts.entries()) {
    const block = table.blocks[index];
    const header = !block.first && table.options.hasHeaders;
    const count = part.count + Number(header);
    if (!count) continue;
    let kept = part.mask;
    if (header) {
      kept = part.count ? part.mask.slice() : bits(block.length);
      setBit(kept, 0);
    }
    blocks.push({ ...block, kept, count });
  }
  return {
    ...table,
    uid: newId(),
    blocks,
    order: table.order && orderOf(table, view),
    firstOutput: blocks[0].first,
    count: view.total + Number(table.options.hasHeaders),
  };
}

const WINDOW = 120000;
/** Finished rows in output order, one array per step. The header, if any, is the first row of the first array. */
export async function* outputRows(table, { signal, progress, from = 0, to = table.blocks.length } = {}) {
  const projector = createProjector(table);
  const { hasHeaders } = table.options;
  if (table.order && !from) {
    if (hasHeaders) yield [projector.row((await rowsOfBlock(table, table.blocks[0]))[0], 0)];
    const { order, blocks } = table;
    for (let at = 0; at < order.length; at += WINDOW) {
      const ids = order.subarray(at, at + WINDOW);
      const places = Uint32Array.from(ids, (_, i) => i).sort((a, b) => ids[a] - ids[b]);
      const out = new Array(ids.length);
      let index = -1;
      let rows;
      for (const [done, place] of places.entries()) {
        const id = ids[place];
        if (index < 0 || id >= blocks[index].first + blocks[index].length) {
          signal?.throwIfAborted();
          index = blockOf(blocks, id);
          rows = await rowsOfBlock(table, blocks[index]);
          progress?.(at + done, order.length);
        }
        out[place] = projector.row(rows[id - blocks[index].first], id);
      }
      yield out;
    }
    progress?.(order.length, order.length);
    return;
  }
  for (let index = from; index < to; index++) {
    signal?.throwIfAborted();
    const block = table.blocks[index];
    if (block.count) {
      const rows = await rowsOfBlock(table, block);
      signal?.throwIfAborted();
      const out = [];
      for (let i = 0; i < rows.length; i++)
        if (!block.kept || hasBit(block.kept, i)) out.push(projector.row(rows[i], block.first + i));
      yield out;
    }
    progress?.(block.end, table.file?.size);
  }
  signal?.throwIfAborted();
}

export async function* csvChunks(table, { delimiter = ',', byteOrderMark = true } = {}, run = {}) {
  // The mark belongs to the first row that is left, wherever its block stands.
  let started = table.blocks.slice(0, run.from ?? 0).some((block) => block.count);
  for await (const rows of outputRows(table, run)) {
    if (!rows.length) continue;
    yield formatCsv(rows, { delimiter, byteOrderMark: byteOrderMark && !started });
    started = true;
  }
}

/** Splits a large table into parts small enough to show as text. */
export function csvSections(table) {
  const sections = [];
  let size = 0;
  for (const [index, block] of table.blocks.entries()) {
    if (!block.count) continue;
    if (!sections.length || size >= CHUNK * 4) {
      sections.push({ from: index, to: index + 1 });
      size = 0;
    }
    sections.at(-1).to = index + 1;
    size += block.end - block.start;
  }
  return sections;
}

export const columnName = (table, column) => {
  const label = table.options.hasHeaders ? table.labels[column]?.trim() : '';
  return label ? label.slice(0, 80) : 'Sütun ' + (column + 1);
};
export const dataRows = (table) => table.count - Number(table.options.hasHeaders);

/** Rows that are in one state of a table and not in the other. Total rows are counted apart. */
export function movedRows(before, after) {
  const moved = { gone: 0, back: 0, goneTotals: 0, backTotals: 0 };
  for (const [index, { kept: was, first, length }] of before.blocks.entries()) {
    const { kept: is } = after.blocks[index];
    if (was === is) continue;
    for (let i = 0; i < length; i++) {
      const isIn = !is || hasBit(is, i);
      if (isIn === (!was || hasBit(was, i))) continue;
      const isTotal = (isIn ? after : before).totals?.has(first + i);
      moved[(isIn ? 'back' : 'gone') + (isTotal ? 'Totals' : '')]++;
    }
  }
  return moved;
}

/** State of the whole output as concentric rings: exact for small tables, grouped for large ones. */
export function bodyOf(table, limit = SEGMENTS) {
  const width = table.options.columns.length;
  if (table.memory) {
    const projector = createProjector(table);
    const count = dataRows(table);
    const states = new Uint8Array(Math.max(0, count) * width);
    const note = { states: new Uint8Array(width), pending: 0, guards: 0, masked: 0 };
    const [block] = table.blocks;
    const ids = table.order;
    let at = 0;
    const add = (i) => {
      projector.row(table.memory[i], block.first + i, note);
      states.set(note.states, at++ * width);
    };
    if (ids) for (const id of ids) add(id - block.first);
    else
      for (let i = Number(table.options.hasHeaders); i < block.length; i++)
        if (!block.kept || hasBit(block.kept, i)) add(i);
    return { width, rows: count, exact: count <= limit, ...reduceStates(states, count, width, limit) };
  }
  const parts = table.blocks.map((block) => block.body).filter((body) => body?.rings);
  const rings = parts.reduce((sum, body) => sum + body.rings, 0);
  const states = new Uint8Array(rings * width);
  let at = 0;
  for (const body of parts) {
    states.set(body.states, at);
    at += body.states.length;
  }
  return { width, rows: dataRows(table), exact: false, ...reduceStates(states, rings, width, limit) };
}

/** The row as the source has it, for editing: `edit` holds what was typed over it. */
export async function sourceRow(table, id) {
  const block = table.blocks[blockOf(table.blocks, id)];
  const rows = await rowsOfBlock(table, block);
  return { id, source: rows[id - block.first], edit: table.edits.get(id) ?? null };
}

/** The given rows the way this table shows them; null for those it leaves out. */
export async function rowsById(table, ids) {
  const projector = createProjector(table);
  const out = [];
  for (const id of ids) {
    const block = table.blocks[blockOf(table.blocks, id)];
    const own = id - block.first;
    if (own >= block.length || (block.kept && !hasBit(block.kept, own))) out.push(null);
    else out.push(shown(table, projector, (await rowsOfBlock(table, block))[own], id));
  }
  return out;
}
