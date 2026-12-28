// Reads numbers and dates the way people write them in Turkish and English files.

const CURRENCY = /₺|\$|€|£|(?<![\p{L}])(?:tl|try|usd|eur|gbp)(?![\p{L}])/giu;
// Line breaks and tabs are left out: two numbers on two lines are not one number.
const GAP = '[ \\u00a0\\u2007\\u2009\\u202f]';
const SPACE = "[ \\u00a0\\u2007\\u2009\\u202f']";
// Thousands may be set apart by spaces or apostrophes, but only in groups of three.
const DIGITS = `\\d{1,3}(?:${SPACE}\\d{3})+(?:[.,]\\d+)?|\\d[\\d.,]*`;
const UNIT = '%|₺|\\$|€|£|(?:tl|try|usd|eur|gbp)(?![\\p{L}])';
const NUMBER = new RegExp(
  `^(?:(?<open>\\()|(?<sign>[+\\-−]))?${GAP}?(?:${UNIT})?${GAP}?(?<inner>[+\\-−])?${GAP}?(?<digits>${DIGITS})(?:${GAP}?(?<behind>[\\-−])|${GAP}?(?:${UNIT})?(?<close>\\))?)$`,
  'iu',
);
const GAPS = new RegExp(SPACE, 'g');
const GROUPED = { tr: /^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?$/, en: /^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/ };

/**
 * The number in a text as plain digits ("-1234.50"), every digit kept, or null when the text is not one number.
 * `style` is "tr" (1.234,5) or "en" (1,234.5).
 */
export function plainNumber(text, style = 'tr') {
  const body = text.trim();
  if (!body || body.length > 60) return null;
  const found = NUMBER.exec(body)?.groups;
  if (!found || !!found.open !== !!found.close || (found.inner && (found.sign || found.open))) return null;
  // SAP writes minus 1.250,00 as "1.250,00-". "250-" and "1.250,-" may mean something else.
  if (found.behind && (found.sign || found.inner || !/[.,]\d/.test(found.digits))) return null;
  const digits = found.digits.replace(GAPS, '');
  if (/[.,]$/.test(digits)) return null;
  const [group, point] = style === 'en' ? [',', '.'] : ['.', ','];
  const groups = digits.split(group).length - 1;
  const points = digits.split(point).length - 1;
  let plain;
  if (groups && GROUPED[style === 'en' ? 'en' : 'tr'].test(digits)) plain = digits.replaceAll(group, '').replace(point, '.');
  else if (groups + points <= 1) plain = digits.replace(/[.,]/, '.');
  else return null;
  const negative = found.open || found.behind || /[-−]/.test((found.sign ?? '') + (found.inner ?? ''));
  return (negative ? '-' : '') + plain;
}

/** The same as a number; NaN when the text is not one. */
export function readNumber(text, style = 'tr') {
  if (typeof text !== 'string') return typeof text === 'number' ? text : NaN;
  const plain = plainNumber(text, style);
  return plain === null ? NaN : Number(plain);
}

const ALONE = new RegExp(CURRENCY.source, 'iu');
const SIGNS = { TL: '₺', TRY: '₺', USD: '$', EUR: '€', GBP: '£' };
const isDigit = (code) => code > 47 && code < 58;
/** The sign of the currency an amount is written with ("₺" for "5 TL"), or an empty text. */
export function currencyOf(text) {
  // Asked for every value of a table, and most of them are nothing but a number.
  if (!text || (isDigit(text.charCodeAt(0)) && isDigit(text.charCodeAt(text.length - 1)))) return '';
  const found = ALONE.exec(text)?.[0].toUpperCase();
  return found ? (SIGNS[found] ?? found) : '';
}

// Most numbers and dates show how they are meant: 1.250,75 is Turkish, 01/25/2025 begins with the month. Others, such as
// 1.250 or 01/05/2025, can be read both ways. These marks count what the values of a column show.
const [TR, EN, EITHER_STYLE, SURE_TR, SURE_EN, DAY_FIRST, MONTH_FIRST, EITHER_ORDER, DOTS] = [0, 1, 2, 3, 4, 5, 6, 7, 8];
// Small decimals, which hint at the notation of other columns, and dates with dots: undecided, day first, month first.
const [COMMA_CENTS, POINT_CENTS, DOTTED, DOTTED_DAY, DOTTED_MONTH] = [9, 10, 11, 12, 13];
/** How many marks one column has. */
export const MARKS = 14;

const START = /^[\s\d(+\-−%₺$€£tueg]/i;
const FITS = {
  tr: /^(?:\d+|[1-9]\d{0,2}(?:\.\d{3})+)(?:,\d+)?$/,
  en: /^(?:\d+|[1-9]\d{0,2}(?:,\d{3})+)(?:\.\d+)?$/,
};
/** 10.30 may also be a time, 1.2 a version, 01.2025 a month and 192.168.100.200 an address: no proof for other columns. */
const LONE = /^0\d|^\d+[.,]\d{1,2}$|^(?:[1-9]|1[0-2])[.,](?:19|20)\d\d$|^\d{1,3}(?:\.\d{1,3}){3}$/;
/** Of these, 45,50 and 45.50 still hint at it: they are neither a time or a day (10.30) nor a version or a list (1.2). */
const COMMA_CENT = /^(?!\d,\d$)\d+,\d{1,2}$/;
const POINT_CENT = /^(?:(?:3[2-9]|[4-9]\d|\d{3,})\.\d{1,2}|\d{1,2}\.[6-9]\d)$/;

/** Adds what one value shows to the marks that start at `at`. */
export function weigh(raw, marks, at = 0) {
  if (raw.length < 3 || raw.length > 60 || !START.test(raw)) return;
  const dot = raw.includes('.');
  if (dot || raw.includes(',')) {
    const bare = raw.replace(CURRENCY, '');
    const text = bare.replace(/[%()+\-−\s\u00a0]/g, '');
    const tr = FITS.tr.test(text);
    const en = FITS.en.test(text);
    if (tr && en) {
      marks[at + EITHER_STYLE]++;
      if (dot) marks[at + DOTS]++;
    } else if (tr || en) {
      marks[at + (tr ? TR : EN)]++;
      if (!LONE.test(text) || bare.length !== raw.length || raw.includes('%')) marks[at + (tr ? SURE_TR : SURE_EN)]++;
      else if (tr ? COMMA_CENT.test(text) : POINT_CENT.test(text)) marks[at + (tr ? COMMA_CENTS : POINT_CENTS)]++;
    }
    if (tr || en || !dot) return;
  }
  if (raw.length < 6 || (!dot && !raw.includes('/') && !raw.includes('-'))) return;
  const date = LOCAL.exec(raw.trim());
  if (!date) return;
  const [first, second] = [Number(date[1]), Number(date[3])];
  const dotted = date[2] === '.';
  if (first <= 12 && second <= 12) marks[at + (dotted ? DOTTED : EITHER_ORDER)]++;
  else if (second <= 12) {
    marks[at + DAY_FIRST]++;
    if (dotted) marks[at + DOTTED_DAY]++;
  } else if (first <= 12) {
    marks[at + MONTH_FIRST]++;
    if (dotted) marks[at + DOTTED_MONTH]++;
  }
}

/** The one of two that has all of the evidence, or nearly all of it: a slip of the pen does not count. */
function winner(a, b, first, second) {
  if (!a && !b) return null;
  if (Math.min(a, b) * 50 > Math.max(a, b)) return undefined;
  return a > b ? first : second;
}

const TURKISH = /[çğıİşöü]|(?<!\p{L})(?:tarih|tutar|ade[dt]|kilo(?![gm])|fiyat|toplam|miktar|fatura|birim|bakiye|gelir|gider|stok|soyad|urun|musteri|siparis|agirlik|maas)/iu;
const ENGLISH = /(?<!\p{L})(?:date|amount|price|quantity|qty|total|weight|name|sales|revenue|units?|cost|customer|order|product)(?!\p{L})/iu;
/** The one of two that is true, or null. */
const either = (tr, en) => (!tr === !en ? null : tr ? 'tr' : 'en');

/**
 * What the file as a whole shows: `{ style, order, hint, origin, sign }`. `style` and `order` are proven by other
 * columns, null where none proves anything and undefined where they contradict each other. `hint` is the style of small
 * decimals such as 45,50, `origin` the country that the dates and the `delimiter` speak for, and `sign` the same with
 * the help of the `labels`. `known` as in `readMarks`.
 */
export function habitsOf(marks, known = [], { labels = [], delimiter } = {}) {
  const sum = { tr: 0, en: 0, comma: 0, point: 0, dmy: 0, mdy: 0, dotted: 0 };
  for (let column = 0, at = 0; at < marks.length; column++, at += MARKS) {
    if (!known[column]?.style) {
      sum.tr += marks[at + SURE_TR];
      sum.en += marks[at + SURE_EN];
      if (!marks[at + EN]) sum.comma += marks[at + COMMA_CENTS];
      if (!marks[at + TR]) sum.point += marks[at + POINT_CENTS];
    }
    if (known[column]?.order) continue;
    if (marks[at + DOTTED] + marks[at + DOTTED_DAY] > marks[at + DOTTED_MONTH]) sum.dotted++;
    // One column, one voice. Dates with dots tell nothing about those with slashes.
    const order = winner(marks[at + DAY_FIRST] - marks[at + DOTTED_DAY], marks[at + MONTH_FIRST] - marks[at + DOTTED_MONTH], 'dmy', 'mdy');
    if (order) sum[order]++;
  }
  const only = (a, b) => (sum[a] && sum[b] ? undefined : sum[a] ? a : sum[b] ? b : null);
  const words = (test) => labels.some((label) => test.test(label.normalize('NFC')));
  const origin = either(sum.dotted || delimiter === ';', sum.mdy);
  return {
    style: only('tr', 'en'),
    order: only('dmy', 'mdy'),
    hint: either(sum.comma, sum.point),
    origin,
    sign: origin ?? either(words(TURKISH), words(ENGLISH)),
  };
}

/**
 * How the numbers and dates of every column are written. A column that shows nothing itself follows the `habits` of its
 * file. `known[column]` may tell `{ style, order }` in advance, as for the numbers a reader has written.
 *
 * Every column gets `{ style, order, torn, proof, open, numbers, dates }`: `torn` when both orders of day and month
 * occur, `proof` with what is certain, `open` with what remains a guess, and how many values depend on the style and on
 * the order.
 */
export function readMarks(marks, known = [], habits = habitsOf(marks, known)) {
  return Array.from({ length: marks.length / MARKS }, (_, column) => {
    const at = column * MARKS;
    const { style: ownStyle, order: ownOrder } = known[column] ?? {};
    const unclear = marks[at + EITHER_STYLE];
    const undecided = marks[at + EITHER_ORDER];
    const dotted = marks[at + DOTTED];
    const tr = marks[at + TR] + (ownStyle === 'tr' ? unclear : 0);
    const en = marks[at + EN] + (ownStyle === 'en' ? unclear : 0);
    const style = winner(tr, en, 'tr', 'en');
    // 05.01.2025 is the fifth of January wherever it stands, unless its own column writes 01.25.2025.
    const dayFirst = marks[at + DOTTED_MONTH] * 4 > dotted ? 0 : dotted;
    const order = winner(
      marks[at + DAY_FIRST] + dayFirst + (ownOrder === 'dmy' ? undecided : 0),
      marks[at + MONTH_FIRST] + (ownOrder === 'mdy' ? undecided : 0),
      'dmy',
      'mdy',
    );
    const look = unclear > 2 * marks[at + DOTS] ? 'en' : 'tr';
    const { sign = null } = habits;
    const shown = habits.style ?? habits.hint ?? null;
    return {
      style: tr !== en ? (tr > en ? 'tr' : 'en') : (ownStyle ?? shown ?? sign ?? look),
      order: order ?? ownOrder ?? habits.order ?? 'dmy',
      torn: order === undefined,
      proof: {
        style: style === null ? (ownStyle ?? shown) : style,
        order: order === null ? (ownOrder ?? habits.order ?? null) : order,
      },
      open: {
        style: !ownStyle && tr === en && unclear > 0 && (shown ? look !== shown && sign !== shown && (sign !== null || !habits.style) : sign !== look),
        order: !ownOrder && order === null && undecided > 0 && !habits.order && (habits.order === undefined || sign !== 'tr'),
      },
      numbers: marks[at + TR] + marks[at + EN] + unclear,
      dates: marks[at + DAY_FIRST] + marks[at + MONTH_FIRST] + undecided + dotted,
    };
  });
}

/** The same for the values of a single column. */
export function notationOf(values, habits) {
  const marks = new Uint32Array(MARKS);
  for (const value of values) if (value) weigh(value, marks);
  return readMarks(marks, [], habits)[0];
}

const MONTHS = new Map();
[
  ['ocak', 'oca', 'january', 'jan'],
  ['subat', 'sub', 'february', 'feb'],
  ['mart', 'mar', 'march'],
  ['nisan', 'nis', 'april', 'apr'],
  ['mayis', 'may'],
  ['haziran', 'haz', 'june', 'jun'],
  ['temmuz', 'tem', 'july', 'jul'],
  ['agustos', 'agu', 'august', 'aug'],
  ['eylul', 'eyl', 'september', 'sep', 'sept'],
  ['ekim', 'eki', 'october', 'oct'],
  ['kasim', 'kas', 'november', 'nov'],
  ['aralik', 'ara', 'december', 'dec'],
].forEach((names, month) => names.forEach((name) => MONTHS.set(name, month + 1)));
const DAYS = new Map();
[
  ['pazartesi', 'pzt', 'monday', 'mon'],
  ['sali', 'sal', 'tuesday', 'tue', 'tues'],
  ['carsamba', 'car', 'wednesday', 'wed'],
  ['persembe', 'per', 'thursday', 'thu', 'thur', 'thurs'],
  ['cuma', 'cum', 'friday', 'fri'],
  ['cumartesi', 'cmt', 'saturday', 'sat'],
  ['pazar', 'paz', 'sunday', 'sun'],
].forEach((names, day) => names.forEach((name) => DAYS.set(name, day + 1)));
const plainName = (name) => name.toLocaleLowerCase('tr').replaceAll('ı', 'i').normalize('NFD').replace(/\p{M}/gu, '');
const monthOf = (name) => MONTHS.get(plainName(name));

const ZONE = 'Z|[+-]\\d{2}:?\\d{2}';
// "10:15 PM", on a Turkish Windows "10:15 ÖS".
const HALF = '[AaPp]\\.?[Mm]\\.?|[Öö][ÖöSs]';
const TIME = `(?:[T ,]+(\\d{1,2}):(\\d{2})(?::(\\d{2})(?:[.,]\\d{1,9})?)?\\s?(${ZONE}|${HALF})?)?`;
/** The clock at the end of a date: hour, seconds, their fraction, the zone and the half of the day. */
export const CLOCK = new RegExp(`(\\d{1,2}):\\d{2}(:\\d{2}(?:[.,](\\d{1,9}))?)?\\s?(?:(${ZONE})|(${HALF}))?$`);
const ISO = new RegExp(`^(\\d{4})([-./])(\\d{1,2})\\2(\\d{1,2})${TIME}$`);
const LOCAL = new RegExp(`^(\\d{1,2})([-./])(\\d{1,2})\\2(\\d{4}|\\d{2})${TIME}$`);
const NAMED = new RegExp(`^(\\d{1,2})[ .-]+(\\p{L}{3,9})\\.?[ .,-]+(\\d{4}|\\d{2})${TIME}$`, 'u');
const NAMED_US = new RegExp(`^(\\p{L}{3,9})\\.? (\\d{1,2}),? (\\d{4})${TIME}$`, 'u');

/** `end` is what follows the clock: a zone or a half of the day. */
function stamp(year, month, day, hour = 0, minute = 0, second = 0, end) {
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return NaN;
  if (end && !/^[Z+-]/.test(end)) {
    if (hour < 1 || hour > 12) return NaN;
    hour = (hour % 12) + (/^(?:p|ös)/iu.test(end) ? 12 : 0);
  }
  // Date.UTC would read the years 0–99 as 1900–1999.
  const date = new Date(Date.UTC(2000, 0, 1, hour, minute, second));
  const time = date.setUTCFullYear(year, month - 1, day);
  if (date.getUTCDate() !== day || date.getUTCMonth() !== month - 1) return NaN;
  if (!/^[+-]/.test(end)) return time;
  const [, sign, h, m] = /([+-])(\d{2}):?(\d{2})/.exec(end);
  const ahead = (sign === '-' ? -1 : 1) * (h * 60 + Number(m));
  // Zones reach from -12:00 to +14:00, in quarters of an hour.
  return ahead < -720 || ahead > 840 || m % 15 ? NaN : time;
}
const yearOf = (text) => Number(text) + (text.length > 2 ? 0 : text < 70 ? 2000 : 1900);
/** "10:15-10:30" after a Turkish date is a span of time, not a zone. */
const spans = (zone) => zone?.startsWith('-');
const NAMED_DAY = /^(\p{L}{3,9})\.?,? +(?=.*\d)|(?<=\d),? +(\p{L}{3,9})$/u;
/** The weekday around a date, as in "Salı, 2 Ocak 2024" and "2 Ocak 2024 Salı", or an empty text. */
export function weekdayIn(text) {
  const found = NAMED_DAY.exec(text);
  return found && DAYS.has(plainName(found[1] ?? found[2])) ? found[0] : '';
}

/**
 * Milliseconds since 1970, or NaN. The day and the clock count as they are written: a zone is never applied, so that an
 * order of 1 February 01:30+03:00 is one of February. `order` is "dmy" or "mdy".
 */
export function readDate(text, order = 'dmy') {
  if (typeof text !== 'string') return NaN;
  const body = text.trim();
  if (body.length < 6 || body.length > 40 || !/\d/.test(body)) return NaN;
  const n = (value) => (value === undefined ? undefined : Number(value));
  let m = ISO.exec(body);
  if (m) return stamp(n(m[1]), n(m[3]), n(m[4]), n(m[5]), n(m[6]), n(m[7]), m[8]);
  m = LOCAL.exec(body);
  if (m) {
    if (spans(m[8])) return NaN;
    const [day, month] = order === 'mdy' ? [n(m[3]), n(m[1])] : [n(m[1]), n(m[3])];
    return stamp(yearOf(m[4]), month, day, n(m[5]), n(m[6]), n(m[7]), m[8]);
  }
  m = NAMED.exec(body);
  if (m) return spans(m[7]) ? NaN : stamp(yearOf(m[3]), monthOf(m[2]) ?? 0, n(m[1]), n(m[4]), n(m[5]), n(m[6]), m[7]);
  m = NAMED_US.exec(body);
  if (m) return spans(m[7]) ? NaN : stamp(n(m[3]), monthOf(m[1]) ?? 0, n(m[2]), n(m[4]), n(m[5]), n(m[6]), m[7]);
  const weekday = weekdayIn(body);
  return weekday ? readDate(body.replace(weekday, ''), order) : NaN;
}

const PERIOD = /^(?:(\p{L}{3,9})\.?(?:[ .,/’'-]+(\d{4}|\d{2}))?|(\d{4})[ ./-]+(\p{L}{3,9}))$/u;
/** The place of a month or a weekday among the others: "Şubat" 2, "Şub 2024" right after "Oca 2024", "Salı" 2. */
export function readPeriod(text) {
  const [, first, after, before, last] = PERIOD.exec(text.trim()) ?? [];
  const name = first ?? last;
  const month = name && monthOf(name);
  if (month) return (after || before ? yearOf(after ?? before) * 12 : 0) + month;
  return (name && !after && !before && DAYS.get(plainName(name))) || NaN;
}

/** Brings a number or a date into the other notation without touching anything else: 1,250.75 becomes 1.250,75. */
export const NOTATIONS = {
  tr: (text) => (/[.,]/.test(text) && plainNumber(text, 'en') !== null ? swapPoints(text) : text),
  en: (text) => (/[.,]/.test(text) && plainNumber(text, 'tr') !== null ? swapPoints(text) : text),
  dmy: (text) => (Number.isNaN(readDate(text, 'mdy')) ? text : swapDays(text)),
  mdy: (text) => (Number.isNaN(readDate(text, 'dmy')) ? text : swapDays(text)),
};
export const swapPoints = (text) => text.replace(/[.,]/g, (sign) => (sign === '.' ? ',' : '.'));
const swapDays = (text) => text.replace(/^(\s*)(\d{1,2})([-./])(\d{1,2})\3/, '$1$4$3$2$3');

export const hasTime = (text) => /\d{1,2}:\d{2}/.test(text);

const two = (n) => String(n).padStart(2, '0');
export function isoDate(time, withTime) {
  const d = new Date(time);
  const day = `${String(d.getUTCFullYear()).padStart(4, '0')}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`;
  return withTime ? `${day}T${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())}` : day;
}
export function turkishDate(time, withTime) {
  const d = new Date(time);
  const day = `${two(d.getUTCDate())}.${two(d.getUTCMonth() + 1)}.${String(d.getUTCFullYear()).padStart(4, '0')}`;
  if (!withTime) return day;
  const seconds = d.getUTCSeconds() ? ':' + two(d.getUTCSeconds()) : '';
  return `${day} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}${seconds}`;
}

const YES = new Set(['evet', 'true', 'var', 'dogru', 'yes', 'aktif']);
const NO = new Set(['hayir', 'false', 'yok', 'yanlis', 'no', 'pasif']);
export function readBoolean(text) {
  const word = text.trim().toLocaleLowerCase('tr').replaceAll('ı', 'i').normalize('NFD').replace(/\p{M}/gu, '');
  return YES.has(word) ? true : NO.has(word) ? false : undefined;
}
