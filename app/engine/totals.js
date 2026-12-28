// Rows that add the others up: "TOPLAM", "Genel Toplam", "Kadıköy Toplam", or nothing but the sums below their columns.
// They belong to the file, but not to a calculation, which would count everything twice.
import { readOrdered } from './filter.js';
import { measured } from './infer.js';
import { plain } from './text.js';

const LEAD =
  '(?:genel|ara|alt|ust|tum|son|sayfa|rapor|donem|grup|aylik|yillik|haftalik|gunluk|kumulatif|nakli|net|brut|grand|sub|page|overall)';
const SUM = '(?:toplam(?:i|lar|lari)?|yekun(?:u|lar)?|nakliyekun|totals?|subtotal|gesamt|gesamtsumme|summe)';
const MEAN = '(?:ortalama(?:si)?|average)';
/** "Toplam", "Genel Toplam (TL)", "TOPLAM 12 adet": nothing else than a total. */
const LABEL = new RegExp(`^(?:${LEAD} )*${SUM}(?: [\\d ]+(?:[a-z]+(?: [a-z]+)?)?| (?:tl|try|usd|eur|gbp|adet|kg))?$`);
const AVERAGE = new RegExp(`^(?:${LEAD} )*${MEAN}$`);
/** "Toplam Tutar", "Kasım Toplamı": an entry of a list may be called that as well. */
const PHRASE = new RegExp(`^(?:${LEAD} )*${SUM} \\w+(?: \\w+){0,2}$|^\\w+(?: \\w+){0,3} ${SUM}$`);
const HINT = /topl|yek[uûü]n|total|summe|gesamt|ortalama|average/i;
/** What stands below the total of an invoice or a statement. */
const FOOT =
  /^(?:kdv|otv|oiv|iskonto|indirim|tevkifat|stopaj|damga vergisi|vergi|matrah|odenecek|odenen|kalan|bakiye|devir|devreden|yuvarlama|ortalama|en (?:yuksek|dusuk|buyuk|kucuk)|tax|vat|discount|balance|average|min|max)\b/;

const BLANK = 0;
const NUMBER = 1;
const TEXT = 2;
const NOTHING = /^[\s\-–—.…_=*]*$/;
const UNITS = /^(?:tl|try|usd|eur|gbp|₺|\$|€|£|%|adet|ad|kg|lt|saat|gün|kişi)\.?$/i;
const AMOUNT = /^(?:[+\-−–(]|[₺$€£%]|(?:TL|TRY|USD|EUR|GBP)(?=[\s\d-]))*\s*[-(]?\d[\d.,'\s]*(?:\s?\p{L}{1,6}\.?|[₺$€£%])?\)?$|^[=#]/iu;
const DATE = /^\d{1,4}[./-]\d{1,2}[./-]\d{1,4}/;

function kindOf(cell) {
  if (!cell) return BLANK;
  const code = cell.charCodeAt(0);
  const isLetter = (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || (code > 191 && code < 8192);
  // Most cells are words or plain numbers, and those are settled by their first sign.
  if (isLetter && cell.length > 6) return AMOUNT.test(cell) ? NUMBER : TEXT;
  if (code >= 48 && code <= 57) return AMOUNT.test(cell) && !DATE.test(cell) ? NUMBER : TEXT;
  if (NOTHING.test(cell) || UNITS.test(cell.trim())) return BLANK;
  const text = cell.trim();
  return AMOUNT.test(text) && !DATE.test(text) ? NUMBER : TEXT;
}

const isLabel = (text) => text.length < 80 && HINT.test(text) && LABEL.test(plain(text));
/** True for conditions that speak of totals themselves: "yalnızca toplam satırları". */
export const asksForTotals = (filters) =>
  filters.some(({ value, values = [value], all }) => (all ? asksForTotals(all) : values.some((own) => typeof own === 'string' && isLabel(own))));

/** "Kadıköy Toplam" ends the rows of Kadıköy above it. */
const endsGroup = (phrase, before) => {
  const own = plain(phrase);
  const group = [own.replace(new RegExp(` ${SUM}$`), ''), own.replace(new RegExp(`^${SUM} `), '')];
  return !!before?.some((cell) => cell && cell.length < 80 && group.includes(plain(cell)));
};

// What a row may be, judged by its looks.
const SURE = 'sure';
/** A total or an average where nothing follows it. Elsewhere it has to add up. */
const LAST = 'last';
const LAST_MEAN = 'last mean';
/** "Kadıköy, Toplam, 6, 500": all of its numbers have to add up. */
const EVERY = 'every';
/** One number of it has to add up. */
const SOME = 'some';
/** One number of it has to be the average. */
const MIDDLE = 'middle';

function judge(row, before, aside) {
  let words = 0;
  let numbers = 0;
  let blanks = 0;
  let label = '';
  let phrase = '';
  for (let column = 0; column < row.length; column++) {
    if (column === aside) continue;
    const cell = row[column];
    const kind = kindOf(cell);
    if (kind === BLANK) blanks++;
    else if (kind === NUMBER) numbers++;
    else {
      words++;
      if (!label && cell.length < 80 && HINT.test(cell)) {
        const own = plain(cell);
        if (LABEL.test(own) || AVERAGE.test(own)) label = own;
        else if (PHRASE.test(own)) phrase ||= cell;
      }
      // Two words and no label: a row like most others.
      if (words > 1 && !label && !phrase) return null;
    }
  }
  if (!numbers) return null;
  if (label && words > 1) return AVERAGE.test(label) ? null : EVERY;
  if (label) {
    if (AVERAGE.test(label)) return blanks ? LAST_MEAN : MIDDLE;
    // A filling station may be called Total.
    if (label === 'total') return blanks ? LAST : SOME;
    return blanks ? SURE : LAST;
  }
  if (phrase) return words === 1 && endsGroup(phrase, before) ? SURE : SOME;
  return words || !blanks ? null : SOME;
}

const isBlank = (row, aside) => row.every((cell, column) => column === aside || kindOf(cell) === BLANK);
function isFoot(row, aside) {
  const kinds = row.map((cell, column) => (column === aside ? BLANK : kindOf(cell)));
  const words = row.filter((_, column) => kinds[column] === TEXT);
  return words.length === 1 && FOOT.test(plain(words[0])) && kinds.includes(NUMBER) && kinds.filter((kind) => kind === BLANK).length > Number(aside !== undefined);
}

/** What a row is once somebody has written in it: what was a total stays one as long as it may be one. */
export const isStillTotal = (row, wasTotal) => {
  const found = judge(row, null);
  return wasTotal ? !!found || isFoot(row) : found === SURE || found === LAST || found === LAST_MEAN;
};

/** Rows are read a second time only where that is quick. */
const SMALL = 24 * 1024 ** 2;
const MANY = 5000;

/** Finds the totals of a table while it is read, file by file. `aside` is a column that names the file of each row. */
export function createTotals(aside) {
  const sure = new Set();
  const maybe = new Map();
  let ordinary = 0;
  let before = null;
  let source = 0;
  /** Totals that nothing has followed yet. */
  let last = [];
  /** What stands below a total: notes, and amounts that belong to it. */
  let isBelow = false;
  function endSource() {
    for (const [id] of last) sure.add(id);
    [before, last, isBelow] = [null, [], false];
  }
  return {
    add(rows, first, skip, from = 0) {
      if (from !== source) endSource();
      source = from;
      for (let i = skip; i < rows.length; i++) {
        const row = rows[i];
        const id = first + i;
        const found = judge(row, before, aside);
        if (found === SURE || (isBelow && isFoot(row, aside))) sure.add(id);
        else if (found === LAST || found === LAST_MEAN) last.push([id, found === LAST ? SOME : MIDDLE]);
        else if (found) {
          ordinary++;
          if (maybe.size < MANY) maybe.set(id, found);
          continue;
        } else if (isBlank(row, aside)) continue;
        else {
          ordinary++;
          before = row;
          isBelow = false;
          for (const [own, how] of last.splice(0)) if (maybe.size < MANY) maybe.set(own, how);
          continue;
        }
        isBelow = true;
      }
    },
    /** The ids of all totals. `read(block)` returns its rows: what looks like a total only from afar has to add up. */
    async settle(table, read) {
      endSource();
      if (maybe.size && (table.file?.size ?? 0) < SMALL) {
        const adding = createAddition(table.types.map(measured));
        for (const block of table.blocks) {
          const rows = await read(block);
          adding.open(block.source);
          for (let i = Number(!block.first && table.options.hasHeaders); i < rows.length; i++) {
            const id = block.first + i;
            const how = maybe.get(id);
            if (how && adding.fits(rows[i], how)) sure.add(id);
            if (sure.has(id)) adding.close();
            else adding.add(rows[i]);
          }
        }
      }
      // A list of nothing but totals is a table like any other.
      return sure.size && ordinary > 0 ? sure : undefined;
    },
  };
}

/** Adds the columns up as they come, since the start and since the last total. */
function createAddition(types) {
  const isSum = types.map((type) => type.kind === 'number' && !type.years);
  const fresh = () => types.map(() => ({ count: 0, sum: 0 }));
  const near = (a, b) => Math.abs(a - b) < 0.011 + Math.abs(b) * 1e-9;
  let source = 0;
  let rows = 0;
  let filled = types.map(() => 0);
  let all = fresh();
  let since = fresh();
  return {
    open(next) {
      if (next === source) return;
      [source, rows, filled, all, since] = [next, 0, types.map(() => 0), fresh(), fresh()];
    },
    close: () => (since = fresh()),
    add(row) {
      if (row.every((cell) => kindOf(cell) === BLANK)) return;
      rows++;
      for (let column = 0; column < types.length; column++) {
        if (kindOf(row[column]) !== BLANK) filled[column]++;
        if (!isSum[column]) continue;
        const number = readOrdered(row[column] ?? '', types[column]);
        if (Number.isNaN(number)) continue;
        for (const own of [all[column], since[column]]) {
          own.count++;
          own.sum += number;
        }
      }
    },
    /** True where the numbers of a row are what stands above them, added up or on average. */
    fits(row, how) {
      const kinds = row.map(kindOf);
      const hasWords = kinds.includes(TEXT);
      // Without a word it is a total only where the others have more to say.
      if (!hasWords && !kinds.some((kind, column) => kind === BLANK && filled[column] > rows * 0.7)) return false;
      const least = how === EVERY ? 1 : 2;
      let adds = 0;
      let differs = 0;
      for (let column = 0; column < types.length; column++) {
        const number = isSum[column] ? readOrdered(row[column] ?? '', types[column]) : NaN;
        if (Number.isNaN(number)) continue;
        const holds = [all[column], since[column]].some(
          ({ count, sum }) => count >= least && near(number, how === MIDDLE ? sum / count : sum),
        );
        if (!holds) differs++;
        else if (number) adds++;
      }
      return adds > 0 && (how !== EVERY || !differs);
    },
  };
}
