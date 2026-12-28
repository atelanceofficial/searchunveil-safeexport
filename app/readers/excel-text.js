// Writes the cells of a workbook the way someone in Turkey sees them in Excel.
import { NOTATIONS, swapPoints } from '../engine/values.js';

const NAMES = {
  January: 'Ocak', February: 'Şubat', March: 'Mart', April: 'Nisan', May: 'Mayıs', June: 'Haziran',
  July: 'Temmuz', August: 'Ağustos', September: 'Eylül', October: 'Ekim', November: 'Kasım', December: 'Aralık',
  Jan: 'Oca', Feb: 'Şub', Mar: 'Mar', Apr: 'Nis', Jun: 'Haz', Jul: 'Tem', Aug: 'Ağu', Sep: 'Eyl', Oct: 'Eki', Nov: 'Kas', Dec: 'Ara',
  Monday: 'Pazartesi', Tuesday: 'Salı', Wednesday: 'Çarşamba', Thursday: 'Perşembe', Friday: 'Cuma', Saturday: 'Cumartesi', Sunday: 'Pazar',
  Mon: 'Pzt', Tue: 'Sal', Wed: 'Çar', Thu: 'Per', Fri: 'Cum', Sat: 'Cmt', Sun: 'Paz',
};
const EVERY_NAME = new RegExp(`\\b(?:${Object.keys(NAMES).join('|')})\\b`, 'g');

/**
 * These formats mean "as this computer writes it". The library would write them the American way, and a day in front of
 * a month cannot be told from a month in front of a day afterwards.
 */
const OF_THE_COMPUTER = [
  [/^m\/d\/yy$/i, 'dd\\.mm\\.yyyy'],
  [/^m\/d\/yy h:mm$/i, 'dd\\.mm\\.yyyy hh:mm'],
  [/^\[\$-F800\].*$/i, 'd mmmm yyyy dddd'],
  [/^\[\$-F400\].*$/i, 'hh:mm:ss'],
];
const MONTH_FIRST = /^((?:\[\$-[^\]]*\])?)m{1,2}\\?[/.-]d{1,2}\\?[/.-]y{2,4}/i;

function dateCode(code) {
  for (const [pattern, own] of OF_THE_COMPUTER) if (pattern.test(code)) return own;
  return (
    code
      .replace(MONTH_FIRST, '$1dd.mm.yyyy')
      // The library takes a bare point for the fraction of a second.
      .replace(/(?<=[dmyhs])\.(?=[dmyhs])/gi, '\\.')
  );
}
const isTurkish = (code) => /^\[\$-(?:41F|F800|tr\b)/i.test(code);

/**
 * A date or a time of an OpenDocument file as its program shows it. The format often stands at the column, where the
 * library does not look, so the text is the better witness: 24:30 hours stay 24:30. Only a month in front of the day has
 * to give way, or nobody could tell the two apart afterwards.
 */
function dateFrom(shown, code, value, SSF) {
  const [, first, second, rest] = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](?:\d{4}|\d{2})(?!\d)(.*)$/s.exec(shown) ?? [];
  if (!first) return shown;
  const { y, m, d } = SSF.parse_date_code(value);
  const isMonth = m === d ? /^m+"/i.test(code) : Number(first) === m && Number(second) === d;
  return isMonth ? `${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}.${y}${rest}` : shown;
}
/** Excel has no date before 1900 and shows ##### for a negative time. The hours that somebody still owes are kept. */
function before(code, value, SSF) {
  const isTime = !/[yd]/i.test(code.replace(/"[^"]*"|\[\$[^\]]*\]|\\./g, ''));
  return isTime ? '-' + SSF.format(code, -value) : general(value);
}

/** Whole digits, never an exponent: 0.00000015. */
function digitsOf(value) {
  const text = String(value);
  const [, , fraction = '', shift] = /^(\d+)(?:\.(\d+))?e-(\d+)$/.exec(text) ?? [];
  return shift ? value.toFixed(Math.min(100, fraction.length + Number(shift))) : text;
}

/**
 * The value with the 15 digits that Excel keeps, without the dust that calculating leaves behind: 0.1+0.2 is 0.3, and
 * 1234.56-1234.5 is 0.06. Dust is a long tail after at least six zeros or nines.
 */
function settled(value) {
  if (Math.round(value * 1e4) / 1e4 === value) return value;
  const digits = value.toPrecision(15);
  const kept = Number(digits);
  if (!/0{5}|9{5}/.test(digits) && Math.abs(kept) > 1e-9) return kept;
  if (Number(value.toPrecision(12)) === kept) return kept;
  for (let places = 0; places < 10; places++) {
    const near = Number(kept.toFixed(places));
    if (near && Math.abs(kept - near) <= 10 ** (-6 - places)) return near;
  }
  return Math.abs(kept) < 1e-9 ? 0 : kept;
}

/** Excel shortens long numbers on the screen only: 123456789012 must not become 1.23457E+11. */
export const general = (value) => {
  if (Number.isInteger(value)) return BigInt(value).toString();
  const own = settled(value);
  return (own < 0 ? '-' : '') + digitsOf(Math.abs(own));
};

/** The bookkeeping formats of Excel show nothing but a dash for zero. It is written like the amounts around it. */
function zero(code, text, SSF) {
  if (/\d/.test(text) || !text.trim()) return text;
  const [first] = code.match(/^(?:"[^"]*"|\\.|[^;"\\])*/) ?? [''];
  const written = SSF.format(first, 0);
  return /\d/.test(written) ? written : text;
}

const RUN = /\d[\d,]*\.?\d*|\.\d+/g;
/** The digits in `text` that stand for the value, exactly or rounded. A digit behind a letter, as in m2, comes last. */
function runOf(text, own) {
  let best = null;
  RUN.lastIndex = 0;
  for (let match; (match = RUN.exec(text)); ) {
    const { 0: run, index } = match;
    const places = run.split('.')[1]?.length ?? 0;
    const off = Math.abs(Number(run.replaceAll(',', '')) - own);
    const rank = off + (/\p{L}/u.test(text[index - 1]) ? 1e-9 : 0);
    if (off <= 0.500001 * 10 ** -places && !(best?.rank <= rank)) best = { text, own, run, index, places, off, rank };
  }
  return best;
}

/**
 * The amount as its format writes it, but with every decimal the cell holds: 12.5 shown as "13 ₺" is "12.5 ₺". A format
 * that cannot tell the value, as one that counts in thousands, gives way to the plain number. `scales` are the factors
 * that may lie between the value and the text, 100 for percentages.
 */
function amount(value, shown, scales, localized) {
  if (!/\d/.test(shown)) return shown.trim() ? shown : general(value);
  if (Number(shown.replaceAll(',', '')) === value && !localized && !/(?<!\d)\.|\.$/.test(shown)) return shown;
  const size = Math.abs(value) < 1e-9 ? 0 : Math.abs(value);
  let best = null;
  for (const text of localized ? [shown, swapPoints(shown)] : [shown])
    for (const scale of scales) best ??= runOf(text, settled(size * scale));
  if (!best) return !/[.,]/.test(shown) && Number(shown.replace(/\D/g, '')) === size ? shown : general(value);
  const { text, own, run, index, places, off } = best;
  let out = text;
  if (off || !/^\d.*\d$|^\d$/.test(run)) {
    let [whole, fraction = ''] = digitsOf(own).split('.');
    if (/^0\d/.test(run)) whole = whole.padStart(run.split('.')[0].length, '0');
    else if (run.includes(',')) whole = whole.replace(/\B(?=(?:\d{3})+$)/g, ',');
    fraction = fraction.padEnd(places, '0');
    out = text.slice(0, index) + whole + (fraction && '.' + fraction) + text.slice(index + run.length);
  }
  // Some formats tell a debt by its color alone.
  return value < 0 && own && !/[-−(]/.test(text) ? '-' + out.trimStart() : out;
}

/** What a format does to a number, found once for each: `{ kind, scales }`. */
const FORMATS = new Map();
function formatOf(code, SSF) {
  let format = FORMATS.get(code);
  if (!format) {
    const bare = code.replace(/"[^"]*"|\[[^\]]*\]|\\.|_./g, '');
    let kind = 'amount';
    if (SSF.is_date(code)) kind = 'date';
    else if (/^(?:General|@)$/i.test(bare)) kind = 'plain';
    else if (/E[+-]/i.test(bare)) kind = 'science';
    else if (bare.includes('/')) kind = 'fraction';
    format = { kind, scales: bare.includes('%') ? [100] : [1] };
    FORMATS.set(code, format);
  }
  return format;
}
/** An OpenDocument file mostly brings the finished text instead of the format. */
function formatFrom(text) {
  let kind = 'amount';
  if (/\dE[+-]\d/i.test(text)) kind = 'science';
  else if (/^\s*-?(?:\d+ +)?\d+\/\d+\s*$/.test(text)) kind = 'fraction';
  return { kind, scales: text.includes('%') ? [100, 1] : [1] };
}

/**
 * `turkish` writes numbers as 1.234,56, for a column whose other cells are texts like that. `localized` tells that the
 * texts in the file may be written that way already.
 */
export function cellText(cell, SSF, { date1904 = false, turkish = false, localized = false } = {}) {
  const seen = cell.w ?? (cell.v == null ? '' : String(cell.v));
  if (cell.t !== 'n') return seen;
  const code = cell.z ?? 'General';
  const { kind, scales } = localized && !cell.z ? formatFrom(seen) : formatOf(code, SSF);
  if (kind === 'date') {
    if (localized && /\d/.test(seen)) return dateFrom(seen, code, cell.v, SSF);
    if (cell.v < 0) return before(dateCode(code), cell.v, SSF);
    const written = SSF.format(dateCode(code), cell.v, { date1904 });
    return isTurkish(code) ? written.replace(EVERY_NAME, (name) => NAMES[name]) : written;
  }
  let shown;
  if (kind === 'plain') shown = general(cell.v);
  else if (kind === 'fraction') shown = seen;
  // 1.50E-07 is exact. 8.69E+12 has lost most of a barcode.
  else if (kind === 'science') shown = Number(seen) === settled(cell.v) ? seen : general(cell.v);
  else if (cell.v) shown = amount(cell.v, seen, scales, localized);
  else shown = zero(code, localized ? seen.replace(/^(\D*0),(?=0)/, '$1.') : seen, SSF);
  return turkish ? NOTATIONS.tr(shown) : shown;
}
