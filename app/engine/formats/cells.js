// Reads the finished text of a cell back into a number, a date or a yes/no. Whatever would lose something visible on
// the way stays text: leading zeros, long digit strings, masks, stray words.
import { outputType } from '../table.js';
import { CLOCK, isoDate, plainNumber, readDate, weekdayIn } from '../values.js';

export const isBlank = (text) => !text || !text.trim();

const CORE = /^(\D*)(\d(?:.*\d)?)(\D*)$/s;
const MARKS = /%|[₺$€£]|tl|try|usd|eur|gbp/gi;
const SIGNS = /[+\-−()]/g;
const UNITS = { TL: '₺', TRY: '₺', USD: '$', EUR: '€', GBP: '£' };
// Numbers of up to 15 digits always survive the trip through a double.
const EXACT = 15;

const frames = new Map();
/**
 * What stands around the digits: `{ unit, before, after, plus, bracketed }`. `before` and `after` are the marks to show
 * next to the number. Null when two units compete, as in "₺5 TL".
 */
function frameOf(before, after) {
  const key = before + '0' + after;
  const known = frames.get(key);
  if (known !== undefined) return known;
  const marks = key.match(MARKS) ?? [];
  const signs = (key.match(SIGNS) ?? []).join('');
  const shown = (part) => (part.search(MARKS) < 0 ? '' : part.replace(SIGNS, ''));
  const frame =
    marks.length < 2
      ? {
          unit: UNITS[marks[0]?.toUpperCase()] ?? marks[0] ?? '',
          before: shown(before).trimStart(),
          after: shown(after).trimEnd(),
          plus: signs === '+',
          bracketed: signs === '()',
        }
      : null;
  if (frames.size > 1000) frames.clear();
  frames.set(key, frame);
  return frame;
}

/**
 * `{ value, digits, fraction, grouped, frame }`, or null when the text is not exactly one number. `digits` and
 * `fraction` hold the digits written before and after the decimal point.
 */
export function readNumberCell(text, style) {
  const plain = plainNumber(text, style);
  if (plain === null) return null;
  const [digits, fraction = ''] = plain.replace('-', '').split('.');
  const value = Number(plain);
  if (digits.length > EXACT || /^0\d/.test(digits)) return null;
  if (
    digits.length + fraction.length > EXACT &&
    String(Math.abs(value)) !== `${digits}.${fraction}`.replace(/\.?0*$/, '')
  )
    return null;
  const [, before, core, after] = CORE.exec(text);
  const frame = frameOf(before, after);
  const whole = fraction ? core.slice(0, -fraction.length - 1) : core;
  return frame && { value, digits, fraction, grouped: /\D/.test(whole), frame };
}

/**
 * `{ time, day, hour, seconds, fraction, zone, half }`, or null. `day` is the text before the clock, `hour` the number of
 * digits of the hour (0 for a date alone), `half` the "PM" of a clock that counts to twelve.
 */
export function readDateCell(text, order) {
  const body = text.trim();
  const time = readDate(body, order);
  // No other format has a place for a weekday, so such a date stays the text it is.
  if (Number.isNaN(time) || weekdayIn(body)) return null;
  const clock = CLOCK.exec(body);
  const [, hour = '', seconds, fraction = '', zone = '', half = ''] = clock ?? [];
  return { time, day: clock ? body.slice(0, clock.index) : body, hour: hour.length, seconds: !!seconds, fraction, zone, half };
}

/** ISO 8601, keeping fractions of a second and the time zone of the source. */
export const isoText = ({ time, hour, fraction, zone }) =>
  isoDate(time, hour > 0) + (fraction && '.' + fraction) + zone.replace(/^(.\d\d)(\d\d)$/, '$1:$2');

/** The unit all numbers of a sample share, if any, and whether they are written with thousands separators. */
function numberHabits(values, style) {
  const cells = values.map((value) => (isBlank(value) ? null : readNumberCell(value, style))).filter(Boolean);
  const units = new Set(cells.map(({ frame }) => frame.unit));
  return { unit: units.size === 1 ? [...units][0] : '', grouped: cells.some(({ grouped }) => grouped) };
}

/** How to read each output column. A masked column holds no values any more. */
export function outputTypes(table, sample) {
  const { columns, masks } = table.options;
  return columns.map((column, i) => {
    const type = outputType(table, column);
    if (type.kind === 'text' || masks.get(column)) return { kind: 'text' };
    if (type.kind !== 'number') return type;
    return { kind: 'number', style: type.style, ...numberHabits(sample.map((row) => row[i]), type.style) };
  });
}

/** Which columns mostly show numbers, so that they can be aligned to the right. */
export const numberColumns = (types, sample) =>
  types.map(({ kind, style }, i) => {
    if (kind !== 'number') return false;
    const filled = sample.map((row) => row[i]).filter((text) => !isBlank(text));
    return filled.filter((text) => readNumberCell(text, style)).length * 2 >= filled.length;
  });

/** One name per output column. A column without a heading is called "Sütun 3", as in the interface. */
export const columnNames = (table, header) =>
  table.options.columns.map((column, i) => header?.[i]?.trim() || 'Sütun ' + (column + 1));

const numbered = (name, n) => `${name} ${n}`;
/** Repeated names get a number: "Ad", "Ad 2". Names that are already unique never change. */
export function uniqueNames(names, { key = (name) => name, rename = numbered } = {}) {
  const taken = new Set(names.map(key));
  const seen = new Set();
  const next = new Map();
  return names.map((name) => {
    const own = key(name);
    if (!seen.has(own)) {
      seen.add(own);
      return name;
    }
    let n = next.get(own) ?? 2;
    while (taken.has(key(rename(name, n)))) n++;
    next.set(own, n + 1);
    const fresh = rename(name, n);
    taken.add(key(fresh));
    return fresh;
  });
}
