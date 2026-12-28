// Rows that add the others up: "TOPLAM", "Genel Toplam", "Kadıköy Toplam", or nothing but the sums below their columns.
// They belong to the file, but not to a calculation, which would count everything twice. A word alone rarely proves it:
// a claim may be of the kind "Toplam". Wherever the words leave a doubt, the numbers have to add up.
import { readOrdered } from './filter.js';
import { measured } from './infer.js';
import { plain } from './text.js';

const LEAD =
  '(?:genel|ara|alt|ust|tum|son|sayfa|rapor|donem|grup|aylik|yillik|haftalik|gunluk|kumulatif|nakli|net|brut|grand|sub|page|overall)';
const SUM = '(?:toplam(?:i|lar|lari)?|yekun(?:u|lar)?|nakliyekun|totals?|subtotal|gesamt|gesamtsumme|summe)';
const MEAN = '(?:ortalama(?:si)?|average)';
/** "Toplam", "Genel Toplam (TL)", "ARATOPLAM", "TOPLAM 12 adet": nothing else than a total. */
const LABEL = new RegExp(`^(?:${LEAD} ?)*${SUM}(?: [\\d ]+(?:[a-z]+(?: [a-z]+)?)?| (?:tl|try|usd|eur|gbp|adet|kg))?$`);
const AVERAGE = new RegExp(`^(?:${LEAD} )*${MEAN}$`);
/** Nothing in a list is called "Ara Toplam", whatever else stands in its row. */
const CERTAIN = new RegExp(`^(?:genel|ara|alt|ust|sayfa|grup|nakli|grand|sub|page|overall) ?${SUM}|^(?:subtotal|nakliyekun)`);
/** "Toplam Tutar", "Kasım Toplamı", "Genel Top.": an entry of a list may be called that as well. */
const PHRASE = new RegExp(`^(?:\\w+ ){0,4}${SUM}(?: \\w+){0,3}$|^(?:(?:${LEAD}|g|gn) )*(?:topl|top|tpl|icmal|suma?)$`);
const HINT = /t\s?o\s?p|yek[uûü]n|total|summe|gesamt|ortalama|average|[iİ]cmal|\bsum|^\s*[Σ∑]\s*$/i;

/** What stands below the total of an invoice or a statement is made of these words only: "Hesaplanan KDV (%20)". */
const FOOT_WORDS = {
  /** Never an entry of its own. */
  sure: 'kdv otv oiv vat iskonto iskontosu matrah matrahi odenecek bakiye bakiyesi yuvarlama balance ortalama average minimum maksimum maximum min max toplam toplami',
  /** An entry where the next total has it in: "Ara Toplam 100, Damga Vergisi 10, Toplam 110". */
  open: 'indirim indirimi discount tevkifat tevkifati stopaj stopaji damga konaklama kalan odenen devir devreden',
  beside:
    'genel ara net brut hesaplanan tutar tutari bedel bedeli vergi vergisi vergiler vergileri dahil haric mal hizmet ve fatura adet adedi miktar miktari edilen indirilecek onceki tl try usd eur gbp',
};
const ROLES = new Map(Object.entries(FOOT_WORDS).flatMap(([role, words]) => words.split(' ').map((word) => [word, role])));
const EXTREME = /^en (?:yuksek|dusuk|buyuk|kucuk)(?: \w+)?$/;
const LAST_SUM = /^(?:net|genel|brut) tutari?$/;
const FOOT_HINT =
  /kdv|[öo]tv|[öo][iİ]v|vat|[iİ]skonto|matrah|[öo]dene|bak[iİ]ye|yuvarla|balance|topl|ortalama|average|m[iİ]n|ma[xk]|[iİ]nd[iİ]r[iİ]m|d[iİ]scount|tevk[iİ]fat|stopaj|damga|konaklama|kalan|dev[iİ]r|devreden|net|genel|br[üu]t|^en\s/i;
/** Taxes and discounts are a part of the sum. The others say it once more. */
const PART = /kdv|otv|oiv|vat|iskonto|indirim|discount|tevkifat|stopaj|damga|konaklama|yuvarlama/;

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

const LONGEST = 80;
/** "T O P L A M" and "G E N E L  T O P L A M" */
const SPACED = /^\s*(?:\p{L}\s{1,3}){3,}\p{L}[\s:]*$/u;
const wordsOf = (cell) => {
  if (/[Σ∑]/.test(cell)) return 'sum';
  return plain(SPACED.test(cell) ? cell.trim().split(/\s{2,}/).map((word) => word.replace(/\s/g, '')).join(' ') : cell);
};
const isLabel = (text) => text.length < LONGEST && HINT.test(text) && LABEL.test(wordsOf(text));
/** True for conditions that speak of totals themselves: "yalnızca toplam satırları". */
export const asksForTotals = (filters) =>
  filters.some(({ value, values = [value], all }) => (all ? asksForTotals(all) : values.some((own) => typeof own === 'string' && isLabel(own))));

/** "Kadıköy Toplam" ends the rows of Kadıköy above it. */
const endsGroup = (phrase, before) => {
  const own = plain(phrase);
  // Not itself: the second row of a company called "Toplam Enerji" ends nothing.
  const group = [own.replace(new RegExp(` ${SUM}$`), ''), own.replace(new RegExp(`^${SUM} `), '')].filter((name) => name !== own);
  return !!before?.some((cell) => cell && cell.length < LONGEST && group.includes(plain(cell)));
};

// What a row may be, judged by its looks.
const SURE = 'sure';
/** A number stands in front of the label: "102, Toplam, 900" may be a claim as well. */
const NUMBERED = 'numbered';
/** A total or an average where nothing follows it. Elsewhere it has to add up. */
const LAST = 'last';
const LAST_MEAN = 'last mean';
/** Enough of its numbers have to add up. */
const SOME = 'some';
/** "Kadıköy, Toplam, 1, 500" below a row of Kadıköy: the same, and that row may be the only one. */
const GROUP = 'group';
/** One number of it has to be the average. */
const MIDDLE = 'middle';
/** Below a total it belongs to it, unless entries follow; see `FOOT_WORDS`. */
const FOOT = 'foot';
const OPEN_FOOT = 'open foot';

function footOf(cell) {
  if (cell.length >= LONGEST || !FOOT_HINT.test(cell)) return null;
  const own = wordsOf(cell);
  if (EXTREME.test(own)) return FOOT;
  if (LAST_SUM.test(own)) return OPEN_FOOT;
  let found = null;
  for (const word of own.split(' ')) {
    const role = ROLES.get(word) ?? (/^\d{1,3}$/.test(word) ? 'beside' : null);
    if (!role) return null;
    if (role === 'sure') found = FOOT;
    else if (role === 'open') found ??= OPEN_FOOT;
  }
  return found;
}

/** Numbers without a word: ", , 300", or "2026, , 300" below "2026, 2, 125". "3, 90, , 80" is a row like the others. */
function isBare(row, before) {
  let column = 0;
  while (row[column] && row[column] === before?.[column] && kindOf(row[column]) === NUMBER) column++;
  return kindOf(row[column]) === BLANK;
}

/** `{ how, foot }`, or null for an ordinary row. `how` is what it may be anywhere, `foot` what it is below a total. */
function judge(row, before, aside) {
  let words = 0;
  let numbers = 0;
  let blanks = 0;
  let label = '';
  let phrase = '';
  let word = '';
  let isNumbered = false;
  for (let column = 0; column < row.length; column++) {
    if (column === aside) continue;
    const cell = row[column];
    const kind = kindOf(cell);
    if (kind === BLANK) blanks++;
    else if (kind === NUMBER) {
      numbers++;
      if (!words) isNumbered = true;
    } else {
      words++;
      word = cell;
      if (!label && cell.length < LONGEST && HINT.test(cell)) {
        const own = wordsOf(cell);
        if (LABEL.test(own) || AVERAGE.test(own)) label = own;
        else if (PHRASE.test(own)) phrase ||= cell;
      }
      // Two words and no label: a row like most others.
      if (words > 1 && !label && !phrase) return null;
    }
  }
  if (!numbers) return null;
  if (CERTAIN.test(label)) return { how: SURE };
  const isMean = AVERAGE.test(label);
  if (label && words > 1) return isMean ? null : { how: row.some((cell, column) => cell === before?.[column] && kindOf(cell) === TEXT) ? GROUP : SOME };
  if (label) {
    if (isMean) return isNumbered ? null : { how: blanks ? LAST_MEAN : MIDDLE, foot: FOOT };
    if (isNumbered) return { how: NUMBERED };
    // A filling station may be called Total.
    if (label === 'total') return { how: blanks ? LAST : SOME };
    return { how: blanks ? SURE : LAST };
  }
  const foot = words === 1 && !isNumbered ? footOf(word) : null;
  if (phrase) return { how: words === 1 && endsGroup(phrase, before) ? SURE : SOME, foot };
  if (words) return foot && { how: PART.test(wordsOf(word)) ? null : SOME, foot };
  return blanks && isBare(row, before) ? { how: SOME } : null;
}

const looksLikeOne = (own) => [SURE, LAST, LAST_MEAN].includes(own?.how);
/**
 * What a row is once somebody has written in it. One that was a total in its file stays one as long as it may be one.
 * Any other has to be given a label: a claim of the kind "Toplam" stays a claim when its amount is corrected.
 */
export function isTotalNow(row, source, wasTotal) {
  const own = judge(row, null);
  return wasTotal ? !!own : looksLikeOne(own) && !looksLikeOne(judge(source, null));
}

/** Rows are read a second time only where that is quick. */
const SMALL = 24 * 1024 ** 2;

/** Finds the totals of a table while it is read, file by file. `aside` is a column that names the file of each row. */
export function createTotals(aside) {
  const looks = createReading(aside);
  return {
    add: looks.add,
    /** The ids of all totals. `read(block)` returns its rows: where looks leave a doubt, the sums decide. */
    async settle(table, read) {
      let found = looks.end();
      if (found.hasDoubts && (table.file?.size ?? 0) < SMALL) {
        const again = createReading(aside, createSums(table.types.map(measured), aside));
        for (const block of table.blocks)
          again.add(await read(block), block.first, Number(!block.first && table.options.hasHeaders), block.source);
        found = again.end();
      }
      // A list of nothing but totals is a table like any other.
      return found.totals.length && found.entries > 0 ? new Set(found.totals.sort((a, b) => a - b)) : undefined;
    },
  };
}

/** Goes through the rows in their order: by their looks alone, or with `sums` at hand. */
function createReading(aside, sums) {
  const totals = [];
  let entries = 0;
  let hasDoubts = false;
  let source = 0;
  let before = null;
  /** The last total, and what stands below it until something ordinary or the next total follows. */
  let total = null;
  let waiting = [];
  /** What looks like a total and stands above the first entry: it may add up the rows below. */
  let top = [];

  const isBlank = (row) => row.every((cell, column) => column === aside || kindOf(cell) === BLANK);
  const hasNumber = (row) => row.some((cell, column) => column !== aside && kindOf(cell) === NUMBER);
  function fits(row, how) {
    hasDoubts = true;
    return sums ? sums.fits(row, how) : false;
  }
  function enter(row) {
    entries++;
    before = row;
    sums?.add(row);
  }
  /** Below 250 and a tax of 50 stand 300, and perhaps once more: "Vergiler Dahil Toplam", "Ödenecek Tutar". */
  const completes = (row) => !!total && !!sums?.isBalance(total, waiting.map((own) => own.row), row);
  /** Taxes and discounts below a total are entries as soon as a later total has them in. */
  function enterAdded(next) {
    const open = waiting.filter(({ foot }) => foot === OPEN_FOOT);
    if (!open.length) return;
    hasDoubts = true;
    const later = [...waiting.slice(waiting.indexOf(open[0]) + 1).map(({ row }) => row), ...(next ? [next] : [])];
    if (!sums?.isAdded(total, open.map(({ row }) => row), later)) return;
    for (const { row } of open) enter(row);
    waiting = waiting.filter((own) => !open.includes(own));
  }
  const close = () => totals.push(...waiting.splice(0).map(({ id }) => id));
  function endSource() {
    enterAdded(null);
    close();
    for (const { id, row, how } of top)
      if ((!before && how !== SOME) || sums?.isAbove(row, how)) totals.push(id);
      else entries++;
    [before, total, top] = [null, null, []];
    sums?.open();
  }
  /** One row after the other: each is a total, an entry, or has to wait for what follows. */
  function read(row, id) {
    const { how, foot } = judge(row, before, aside) ?? {};
    const isTop = !!how && how !== SURE && how !== NUMBERED && !before && !total;
    if (isTop) {
      hasDoubts = true;
      top.push({ id, row, how });
      sums?.add(row, true);
      return;
    }
    if (how) enterAdded(row);
    const found = how && how !== SURE ? fits(row, how) : null;
    if (how === SURE || found === true || (how && completes(row))) {
      close();
      totals.push(id);
      total = row;
      sums?.close();
    } else if ([how, found].some((own) => own === LAST || own === LAST_MEAN) || (how === NUMBERED && !sums) || (foot && total)) {
      waiting.push({ id, row, foot });
      total ??= row;
    } else if (how === undefined && (isBlank(row) || (total && !hasNumber(row)))) {
      // "Hazırlayan: Pelin"
      if (!isBlank(row)) entries++;
    } else {
      if (waiting.length) hasDoubts = true;
      for (const own of waiting.splice(0)) enter(own.row);
      total = null;
      enter(row);
    }
  }
  return {
    add(rows, first, skip, from = 0) {
      if (from !== source) endSource();
      source = from;
      for (let i = skip; i < rows.length; i++) read(rows[i], first + i);
    },
    end() {
      endSource();
      return { totals, entries, hasDoubts };
    },
  };
}

/** How many of the totals above a row are kept in mind: it may add up the rows since any of them. */
const DEEP = 40;
/** Adds the columns up as they come. */
function createSums(types, aside) {
  const isSum = types.map((type, column) => column !== aside && type.kind === 'number' && !type.years);
  const none = types.map(() => ({ count: 0, sum: 0 }));
  const fresh = () => none.map((own) => ({ ...own }));
  let rows, filled, all, totals, first, before;
  const open = () => ([rows, filled, all, totals, first, before] = [0, types.map(() => 0), fresh(), [], fresh(), null]);
  open();

  const numbersOf = (row) => types.map((type, column) => (isSum[column] ? readOrdered(row[column] ?? '', type) : NaN));
  let last;
  /** Most rows are looked at twice: first as a total, then as an entry. */
  function read(row) {
    if (last?.row !== row) last = { row, kinds: row.map((cell, column) => (column === aside ? BLANK : kindOf(cell))), numbers: numbersOf(row) };
    return last;
  }
  const near = (a, b, slack = 0) => Math.abs(a - b) < 0.011 + Math.abs(b) * 1e-9 + slack;
  const decimals = (number) => String(number).split('.')[1]?.length ?? 0;
  const digits = (number) => String(Math.abs(number)).replace(/\D/g, '').length;
  const isExactly = (number, sum) => near(number, sum);
  /** Each line may have been rounded: 33,3 and 33,3 and 33,3 are 100. */
  const isAbout = (number, sum, count) =>
    near(number, sum, Math.min((count * 0.5) / 10 ** decimals(number), number === 100 ? 3 : Math.abs(sum) * 0.002));
  const isMean = (number, sum, count) => Math.abs(number - sum / count) <= 0.5 / 10 ** decimals(number) + 1e-9;

  /** How many numbers of a row, from a column on, are the sums of all rows without those before `start`. */
  function compare(numbers, start, holds, { least = 2, from = 0, more = none } = {}) {
    let [adds, differs, size] = [0, 0, 0];
    for (let column = from; column < numbers.length; column++) {
      const number = numbers[column];
      if (Number.isNaN(number)) continue;
      const count = all[column].count - start[column].count + more[column].count;
      if (count < least || !holds(number, all[column].sum - start[column].sum + more[column].sum, count)) differs++;
      else if (number) {
        adds++;
        size += digits(number);
      }
    }
    return { adds, differs, size };
  }
  const isWhole = ({ adds, differs }) => adds > 0 && !differs;
  /** Prices and rates in a total add up to nothing, and a small number may fit by chance. */
  const isEnough = (found) => isWhole(found) || found.size > 2 || (found.adds >= found.differs && found.size > 1);

  /**
   * Without a word it is a total only where the first column is empty, or repeats what stands above: "2026, , 300".
   * "3, 90, " is the third row of a list, whatever the first two add up to. Small numbers may agree by chance: they
   * make a total only where nothing follows.
   */
  function fitsBare({ row, kinds, numbers }) {
    const isUsual = (column) => filled[column] > rows * 0.7;
    const lead = filled.findIndex((_, column) => isUsual(column));
    let from = Math.max(lead, 0);
    while (kinds[from] === NUMBER && before?.[from] === row[from]) from++;
    if (lead < 0 || kinds[from] !== BLANK || !isUsual(from)) return false;
    const found = [none, totals.at(-1) ?? none].map((start) => compare(numbers, start, isExactly, { from })).filter(isWhole);
    if (found.some(({ size }) => size > 2)) return true;
    return found.length > 0 && from === lead ? LAST : false;
  }

  return {
    open,
    close() {
      totals.push(all.map((own) => ({ ...own })));
      if (totals.length > DEEP) totals.shift();
    },
    /** `isTop` rows stand above the first entry, and are none themselves as long as nobody knows better. */
    add(row, isTop = false) {
      const { kinds, numbers } = read(row);
      if (kinds.every((kind) => kind === BLANK)) return;
      if (!isTop) {
        rows++;
        before = row;
        kinds.forEach((kind, column) => kind !== BLANK && filled[column]++);
      }
      const into = isTop ? first : all;
      numbers.forEach((number, column) => {
        if (Number.isNaN(number)) return;
        into[column].count++;
        into[column].sum += number;
      });
    },
    /** True where the numbers of a row are what stands above them, added up or on average. */
    fits(row, how) {
      const own = read(row);
      const { numbers } = own;
      if (!own.kinds.includes(TEXT)) return fitsBare(own);
      const starts = [none, ...totals];
      if (how === MIDDLE || how === LAST_MEAN) return starts.some((start) => compare(numbers, start, isMean).adds > 0);
      if (how === GROUP && isWhole(compare(numbers, starts.at(-1), isExactly, { least: 1 }))) return true;
      return starts.some((start) => isEnough(compare(numbers, start, isAbout))) || isEnough(compare(numbers, none, isAbout, { more: first }));
    },
    /** Whether a row above all entries adds them up. */
    isAbove(row, how) {
      const found = compare(numbersOf(row), none, how === MIDDLE || how === LAST_MEAN ? isMean : isAbout);
      return how === LAST || how === NUMBERED ? isEnough(found) : isWhole(found);
    },
    /** Whether a later total has the rows below the last one in: 100, then 10, then 110. Or nothing but them: a new group. */
    isAdded(total, below, later) {
      const start = numbersOf(total);
      const added = below.map(numbersOf);
      return later.map(numbersOf).some((sums) =>
        sums.some((sum, column) => {
          const more = added.reduce((until, own) => until + (own[column] || 0), 0);
          return more && (near(sum, start[column] + more) || near(sum, more));
        }),
      );
    },
    /** Whether a row is the last total with the taxes and discounts below it, or says one of them again. */
    isBalance(total, below, row) {
      const start = numbersOf(total);
      const parts = below.slice(-6).map(numbersOf);
      return numbersOf(row).some((sum, column) => {
        if (!sum || digits(sum) < 2 || Number.isNaN(start[column])) return false;
        let within = [start[column]];
        for (const { [column]: part } of parts) if (part) within = within.flatMap((one) => [one, one + part, one - part]);
        return within.some((one) => near(sum, one));
      });
    },
  };
}
