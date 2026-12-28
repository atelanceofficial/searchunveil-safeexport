// Numbers written with digits or words ("10 bin", "bin beş yüz"), ranges, and stretches of time.
import { ABLATIVE, DATIVE, NOMINATIVE, looseEnding, nounEnding, stemsOf } from './turkish.js';

const UNITS = { sifir: 0, bir: 1, iki: 2, uc: 3, dort: 4, dord: 4, bes: 5, alti: 6, yedi: 7, sekiz: 8, dokuz: 9 };
const TENS = { on: 10, yirmi: 20, otuz: 30, kirk: 40, elli: 50, altmis: 60, yetmis: 70, seksen: 80, doksan: 90 };
const SCALES = { bin: 1e3, milyon: 1e6, milyar: 1e9 };
const ORDINAL = /^[iu]?nc[iu](.*)$/;
/** These also mean "him", "one of them", "below", "reset": only the bare word counts as a number. */
const BARE_ONLY = new Set(['on', 'bir', 'alti', 'sifir']);
const MONEY = ['tl', 'lira', 'dolar', 'euro', 'avro', 'usd', 'eur', 'sterlin'];
const DASH = /^[-–—]$/;

/** The ending of `token` after `stem`, or 0 when it is another word. */
function endingOf(token, stem) {
  if (token.kind !== 'word') return 0;
  if (token.word === stem) return token.tail ? looseEnding(token.tail) : NOMINATIVE;
  return !token.tail && token.word.startsWith(stem) ? nounEnding(stem, token.word.slice(stem.length)) : 0;
}

function readNumberWord(token) {
  if (token?.kind !== 'word') return null;
  for (const [words, kind] of [
    [UNITS, 'unit'],
    [TENS, 'ten'],
    [{ yuz: 100 }, 'hundred'],
    [SCALES, 'scale'],
  ])
    for (const [stem, value] of Object.entries(words)) {
      if (!token.word.startsWith(stem)) continue;
      const rest = token.word.slice(stem.length);
      const ordinal = ORDINAL.exec(rest);
      if (ordinal && (!ordinal[1] || nounEnding('i', ordinal[1])))
        return {
          kind,
          value,
          ordinal: true,
          bits: ordinal[1] ? nounEnding('i', ordinal[1]) : NOMINATIVE,
          closed: true,
        };
      if (stem === 'dord') continue;
      const bits = rest && BARE_ONLY.has(stem) && !/^d[ae]n$/.test(rest) ? 0 : endingOf(token, stem);
      if (bits) return { kind, value, bits, closed: !!(rest || token.tail), pronoun: !!rest && BARE_ONLY.has(stem) };
    }
  return null;
}

/** The longest number starting at `from`: "1,5 milyon", "yüz bin", "iki buçuk". */
function readAmount(tokens, from) {
  const first = tokens[from];
  let at = from;
  let total = 0;
  let current = null;
  let bits = NOMINATIVE;
  let ordinal = false;
  let closed = false;
  let words = 0;
  let last = 'scale';
  const digits = first.kind === 'number';
  if (digits) {
    current = first.value;
    if (first.tail) bits = looseEnding(first.tail);
    ordinal = !!first.ordinal;
    closed = !!first.tail || ordinal;
    at++;
    // "3 numaralı satır"
    if (!closed && /^(?:numarali|nolu)$/.test(tokens[at]?.word)) {
      ordinal = closed = true;
      at++;
    }
  }
  while (at < tokens.length && !closed) {
    const token = tokens[at];
    if (token.word === 'bucuk' && current !== null) {
      current += 0.5;
      at++;
      continue;
    }
    if (token.word === 'yarim' && current === null && SCALES[tokens[at + 1]?.word]) {
      current = 0.5;
      at++;
      continue;
    }
    const word = readNumberWord(token);
    if (!word) break;
    const fits =
      word.kind === 'scale' ||
      (word.kind === 'hundred' && (current === null || (current < 10 && last !== 'ten'))) ||
      (!digits && word.kind === 'ten' && last !== 'ten' && last !== 'unit') ||
      (!digits && word.kind === 'unit' && last !== 'unit');
    if (!fits) break;
    if (word.kind === 'scale') {
      total += (current ?? 1) * word.value;
      current = null;
    } else if (word.kind === 'hundred') current = (current ?? 1) * 100;
    else current = (current ?? 0) + word.value;
    last = word.kind;
    bits = word.bits;
    ordinal = !!word.ordinal;
    closed = word.closed;
    words++;
    at++;
    if (word.pronoun && words === 1 && !/^(?:fazla|az|buyuk|kucuk|cok|yuksek|dusuk)/.test(tokens[at]?.word ?? ''))
      return null;
  }
  if (at === from) return null;
  const amount = { from, to: at, value: total + (current ?? 0), bits, ordinal, percent: !!first.percent, words };
  if (digits && !words) Object.assign(amount, { english: first.english, plain: /^\d+$/.test(first.text) });
  const unit = !closed && tokens[at] && MONEY.find((stem) => endingOf(tokens[at], stem));
  if (unit) Object.assign(amount, { to: at + 1, bits: endingOf(tokens[at], unit), money: true });
  if (tokens[from - 1]?.word === 'yuzde') Object.assign(amount, { from: from - 1, percent: true });
  // "bir" alone is an article far more often than a number, but "birden fazla" counts.
  const one = !digits && words === 1 && /^bir/.test(first.word);
  amount.loose = one && first.word !== 'bir';
  amount.weak = one && !amount.loose;
  return amount;
}

export function findAmounts(tokens) {
  const amounts = [];
  for (let at = 0; at < tokens.length;) {
    const { kind } = tokens[at];
    const amount = kind === 'number' || kind === 'word' ? readAmount(tokens, at) : null;
    if (
      amount &&
      !(tokens[at].word === 'yuzde' && (tokens[at + 1]?.kind === 'number' || readNumberWord(tokens[at + 1])))
    ) {
      amounts.push(amount);
      at = amount.to;
    } else at++;
  }
  return amounts;
}

/** Joins two neighbours into a range: "5-9", "5 ile 9 arası", "5'ten 9'a kadar". */
export function findRanges(tokens, items) {
  const ranges = [];
  for (let i = 0; i + 1 < items.length; i++) {
    const [low, high] = [items[i], items[i + 1]];
    const between = tokens.slice(low.to, high.from).map((token) => token.word);
    const isBetween = (at) => /^aral?[is]|^araliginda/.test(tokens[at]?.word ?? '');
    const after = tokens[high.to]?.word ?? '';
    // "1000 ile 9000 ziyaretçi arası": the thing that is counted may stand in between.
    const apart = isBetween(high.to + 1);
    const enclosed = apart || isBetween(high.to);
    const dash = between.length === 1 && DASH.test(between[0]);
    const linked = between.length === 1 && /^(?:ile|ila|ve)$/.test(between[0]) && enclosed;
    const walked = !between.length && low.bits & ABLATIVE && high.bits & DATIVE;
    if (!dash && !linked && !walked) continue;
    const to = high.to + Number((enclosed && !apart) || (walked && /^(?:kadar|dek|degin)$/.test(after)));
    ranges.push({ from: low.from, to, low, high, bits: enclosed ? NOMINATIVE : high.bits });
    i++;
  }
  return ranges;
}

// Time. Everything is written as ISO days, so conditions do not depend on the reader's time zone.

const MONTHS = [
  'ocak',
  'subat',
  'mart',
  'nisan',
  'mayis',
  'haziran',
  'temmuz',
  'agustos',
  'eylul',
  'ekim',
  'kasim',
  'aralik',
];
const MONTH_NAMES = [
  'Ocak',
  'Şubat',
  'Mart',
  'Nisan',
  'Mayıs',
  'Haziran',
  'Temmuz',
  'Ağustos',
  'Eylül',
  'Ekim',
  'Kasım',
  'Aralık',
];
const MONTH_STEMS = MONTHS.map((name) => stemsOf(name).map(({ text }) => text));
const DAY = 86400000;

const two = (n) => String(n).padStart(2, '0');
const iso = (time) => new Date(time).toISOString().slice(0, 10);
const daysIn = (year, month) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

const dayLabel = (day) => {
  const [year, month, date] = day.split('-').map(Number);
  return `${date} ${MONTH_NAMES[month - 1]} ${year}`;
};
export const daySpan = (day) => ({ unit: 'day', start: day, end: day, label: dayLabel(day) });
const monthSpan = (year, month) => ({
  unit: 'month',
  start: `${year}-${two(month + 1)}-01`,
  end: `${year}-${two(month + 1)}-${two(daysIn(year, month))}`,
  label: `${MONTH_NAMES[month]} ${year}`,
});
const yearSpan = (year) => ({
  unit: 'year',
  start: `${year}-01-01`,
  end: `${year}-12-31`,
  label: String(year),
  year,
});

function readMonth(token) {
  if (token?.kind !== 'word') return null;
  for (let month = 0; month < 12; month++)
    for (const stem of MONTH_STEMS[month]) {
      const bits = endingOf(token, stem);
      if (bits && (stem === MONTHS[month] || token.word !== stem)) return { month, bits };
    }
  return null;
}
const readYear = (token) =>
  token?.kind === 'number' && /^(?:19|20)\d{2}$/.test(token.text) && !token.percent
    ? { year: token.value, bits: token.tail ? looseEnding(token.tail) : NOMINATIVE }
    : null;

/** "ayı", "ayındaki", "yılından" after a month or a year; returns the bits of that word. */
const calendarWord = (token, stem) => (token && endingOf(token, stem)) || 0;

function relativeSpan(tokens, from, today) {
  const [first, second, third] = [tokens[from]?.word ?? '', tokens[from + 1], tokens[from + 2]];
  const now = Date.parse(today);
  const [year, month] = today.split('-').map(Number);
  const day = /^(bugun|dun|yarin)(.*)$/.exec(first);
  if (day && tokens[from].kind === 'word') {
    const bits = day[2] ? nounEnding('n', day[2]) : NOMINATIVE;
    const shift = { dun: -DAY, bugun: 0, yarin: DAY }[day[1]];
    if (bits) return { ...daySpan(iso(now + shift)), to: from + 1, bits };
  }
  const units = [
    ['gun', 1],
    ['hafta', 7],
    ['ay', 30],
    ['yil', 365],
    ['sene', 365],
  ];
  const unitOf = (token) =>
    token && units.map(([stem, days]) => ({ stem, days, bits: endingOf(token, stem) })).find(({ bits }) => bits);
  const span = (start, end, label) => ({ unit: 'span', start: iso(start), end: iso(end), label });
  if (/^(?:bu|gecen|onceki|gectigimiz)$/.test(first)) {
    const unit = unitOf(second);
    if (!unit || unit.stem === 'gun') return null;
    const back = first === 'bu' ? 0 : 1;
    const place = { to: from + 2, bits: unit.bits };
    if (unit.stem === 'hafta') {
      const monday = now - ((new Date(now).getUTCDay() + 6) % 7) * DAY - back * 7 * DAY;
      return { ...span(monday, monday + 6 * DAY, back ? 'Geçen hafta' : 'Bu hafta'), ...place };
    }
    if (unit.stem !== 'ay') return { ...yearSpan(year - back), ...place };
    const place0 = new Date(Date.UTC(year, month - 1 - back, 1));
    return { ...monthSpan(place0.getUTCFullYear(), place0.getUTCMonth()), ...place };
  }
  if (first === 'son') {
    // "son 3 ay", "son üç ay", "son hafta"
    const word = second?.kind === 'number' ? second : readNumberWord(second);
    const count = word?.ordinal ? 0 : (word?.value ?? 1);
    const unit = unitOf(word ? third : second);
    if (!unit || !count || (!word && unit.stem === 'gun')) return null;
    const names = { gun: 'gün', hafta: 'hafta', ay: 'ay', yil: 'yıl', sene: 'yıl' };
    const start = new Date(now);
    if (unit.days < 30) start.setTime(now - (count * unit.days - 1) * DAY);
    else start.setUTCMonth(start.getUTCMonth() - count * (unit.days === 30 ? 1 : 12));
    const label = `Son ${word ? `${count} ` : ''}${names[unit.stem]}`;
    return { ...span(start.getTime(), now, label), to: from + (word ? 3 : 2), bits: unit.bits };
  }
  // "yıl sonuna kadar", "ay sonu"
  const close = second && /^sonu(.*)$/.exec(second.word);
  const bits = close && /^(?:ay|yil|sene)$/.test(first) && (close[1] ? nounEnding('sonu', close[1]) : NOMINATIVE);
  if (bits) {
    const last = first === 'ay' ? `${year}-${two(month)}-${two(daysIn(year, month - 1))}` : `${year}-12-31`;
    return { ...daySpan(last), to: from + 2, bits };
  }
  return null;
}

function quarterSpan(tokens, from) {
  const [first, second, third] = [tokens[from], tokens[from + 1], tokens[from + 2]];
  const year = readYear(first);
  const at = from + Number(!!year);
  const [lead, word] = year ? [second, third] : [first, second];
  const place =
    lead?.word === 'ilk'
      ? 1
      : lead?.word === 'son'
        ? 4
        : lead?.kind === 'number' && lead.ordinal
          ? lead.value
          : readNumberWord(lead)?.ordinal
            ? readNumberWord(lead).value
            : 0;
  const bits = word ? endingOf(word, 'ceyrek') || endingOf(word, 'ceyreg') : 0;
  if (!bits || place < 1 || place > 4) return null;
  return { quarter: place, year: year?.year, to: at + 2, bits };
}

/** One stretch of time starting at `from`. Without a year it stays open: `{ month, day }`. */
function readTime(tokens, from, today) {
  const token = tokens[from];
  if (token.kind === 'date')
    return { ...daySpan(token.iso), to: from + 1, bits: token.tail ? looseEnding(token.tail) : NOMINATIVE };
  const relative = relativeSpan(tokens, from, today);
  if (relative) return relative;
  const quarter = quarterSpan(tokens, from);
  if (quarter) return quarter;
  let at = from;
  let bits = NOMINATIVE;
  let year = readYear(token);
  if (year) {
    ({ bits } = year);
    at++;
    if (
      DASH.test(tokens[at]?.word) &&
      tokens[at + 1]?.kind === 'number' &&
      /^(?:0?[1-9]|1[0-2])$/.test(tokens[at + 1].text)
    )
      return {
        ...monthSpan(year.year, tokens[at + 1].value - 1),
        to: at + 2,
        bits: tokens[at + 1].tail ? looseEnding(tokens[at + 1].tail) : NOMINATIVE,
      };
    const word = calendarWord(tokens[at], 'yil') || calendarWord(tokens[at], 'sene');
    if (word) {
      bits = word;
      at++;
    }
  }
  let day = null;
  if (
    tokens[at]?.kind === 'number' &&
    !tokens[at].tail &&
    tokens[at].value >= 1 &&
    tokens[at].value <= 31 &&
    readMonth(tokens[at + 1])
  )
    day = tokens[at++].value;
  const month = readMonth(tokens[at]);
  if (!month) return year ? { ...yearSpan(year.year), to: at, bits, bare: at === from + 1 } : null;
  at++;
  ({ bits } = month);
  const word = calendarWord(tokens[at], 'ay');
  if (word) {
    bits = word;
    at++;
  }
  if (!year) {
    year = readYear(tokens[at]);
    if (year) {
      ({ bits } = year);
      at++;
      const calendar = calendarWord(tokens[at], 'yil');
      if (calendar) {
        bits = calendar;
        at++;
      }
    }
  }
  const span = resolveTime({ month: month.month, day }, year?.year);
  return { ...(span ?? { month: month.month, day }), to: at, bits };
}

/** Fills in the year of an open stretch; null when it is still missing or the day does not exist. */
export function resolveTime(time, year) {
  if (time.start) return time;
  if (!year) return null;
  if (time.quarter) {
    const month = (time.quarter - 1) * 3;
    return {
      unit: 'span',
      start: monthSpan(year, month).start,
      end: monthSpan(year, month + 2).end,
      label: `${year} yılının ${time.quarter}. çeyreği`,
    };
  }
  if (!time.day) return monthSpan(year, time.month);
  if (time.day > daysIn(year, time.month)) return null;
  return daySpan(`${year}-${two(time.month + 1)}-${two(time.day)}`);
}

/** The first day of "1-15 kasım". */
function startOfDays(tokens, at, time) {
  const [lead, dash] = [tokens[at - 2], tokens[at - 1]];
  const day = time.day ?? Number(time.unit === 'day' && time.start.slice(8));
  if (!day || !DASH.test(dash?.word) || lead?.kind !== 'number' || lead.tail) return null;
  if (!Number.isInteger(lead.value) || lead.value < 1 || lead.value >= day) return null;
  const month = time.month ?? Number(time.start.slice(5, 7)) - 1;
  const span = resolveTime({ month, day: lead.value }, time.start?.slice(0, 4));
  return { from: at - 2, ...(span ?? { month, day: lead.value }), to: at - 1, bits: NOMINATIVE };
}

export function findTimes(tokens, today) {
  const times = [];
  for (let at = 0; at < tokens.length;) {
    const time = readTime(tokens, at, today);
    if (time && (time.start || time.quarter || time.month !== undefined)) {
      const first = startOfDays(tokens, at, time);
      if (first) times.push(first);
      times.push({ from: at, ...time });
      at = time.to;
    } else at++;
  }
  return times;
}

/** The day after or before, for "sonrası" and "öncesi". */
export const shiftDay = (day, by) => iso(Date.parse(day) + by * DAY);
