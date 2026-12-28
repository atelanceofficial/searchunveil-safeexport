// Decides what a column holds. Codes, long numbers and personal data stay text on purpose.
import { CARD, IBAN, IDENTITY, PHONE, WORKS, detect } from './detect.js';
import { MARKS, habitsOf, hasTime, notationOf, readBoolean, readDate, readMarks, readNumber, readPeriod, weigh } from './values.js';

const CODE = /^[+-]?0\d|^\D*\d{16,}/;
/** Phone, identity, card and account numbers are names made of digits. */
const isCode = (text) => CODE.test(text) || (detect(text, WORKS) & (PHONE | IDENTITY | CARD | IBAN)) !== 0;
const UNIT = /₺|\$|€|£|(?<!\p{L})(?:TL|TRY|USD|EUR|GBP)(?!\p{L})/iu;

/**
 * How the numbers of a column look: `plain` when long ones carry no thousands separator, as years and codes do,
 * `cents` when two decimals belong to each of them, and `years` when they all lie in the last or the next century.
 */
function habitOf(numbers, style, money) {
  const point = style === 'en' ? '.' : ',';
  let long = 0;
  let grouped = 0;
  let cents = 0;
  let years = 0;
  for (const text of numbers) {
    const digits = text.replace(/[^\d.,]/g, '');
    const at = digits.lastIndexOf(point);
    const whole = at < 0 ? digits : digits.slice(0, at);
    if (whole.replace(/\D/g, '').length > 3) {
      long++;
      if (/\D/.test(whole)) grouped++;
    }
    if (at >= 0 && digits.length - at === 3) cents++;
    if (/^(?:19|20)\d\d$/.test(text)) years++;
  }
  const out = {};
  if (long && !grouped) out.plain = true;
  if (cents === numbers.length || (money && cents)) out.cents = true;
  if (years === numbers.length) out.years = true;
  return out;
}

/** The first value that means something else in the other notation, as an example to show. */
const doubtful = (texts, read, a, b) =>
  texts.find((text) => {
    const [first, second] = [read(text, a), read(text, b)];
    return first !== second && !Number.isNaN(first) && !Number.isNaN(second);
  });

/** Nearly all values have to fit, so that a column is a number or a date column. */
const MOST = 0.9;
/** With a third of them it is still text, but one that can be sorted, compared and added up. */
const SOME = 1 / 3;

/**
 * `{ kind: 'number', style, unit, plain, cents, years }`, `{ kind: 'date', order, time }`, `{ kind: 'boolean' }` or `{ kind: 'text' }`.
 * Text may come with `loose`, the type of the numbers or dates among it, with `torn`, when its dates begin with the day
 * in some rows and with the month in others, and with `periods`, when it names months or weekdays. A number or a date
 * comes with `guess`, one of its values, when the file does not tell how it is meant.
 */
export function inferType(values, notation) {
  const filled = [];
  for (const value of values) {
    const text = value?.trim();
    if (text) filled.push(text);
  }
  const out = { kind: 'text' };
  if (!filled.length) return out;
  const { style, order, torn, open } = notation ?? notationOf(filled);
  const read = (test) => filled.filter(test);

  const numbers = read((text) => !Number.isNaN(readNumber(text, style)));
  if (numbers.length >= filled.length * SOME && !numbers.some(isCode)) {
    const unit = UNIT.exec(numbers[0])?.[0];
    const money = unit && numbers.every((text) => UNIT.exec(text)?.[0] === unit);
    const type = { kind: 'number', style, ...habitOf(numbers, style, money) };
    if (money) type.unit = unit;
    else if (numbers.every((text) => text.includes('%'))) type.unit = '%';
    const guess = open?.style && doubtful(numbers, readNumber, 'tr', 'en');
    if (guess) type.guess = guess;
    if (numbers.length >= filled.length * MOST) return type;
    out.loose = type;
  }
  const dates = read((text) => !Number.isNaN(readDate(text, order)));
  if (dates.length >= filled.length * SOME) {
    if (torn) return { kind: 'text', torn };
    const type = { kind: 'date', order, time: dates.some(hasTime) };
    // Dots are Turkish wherever they stand, so they are no example.
    const guess = open?.order && doubtful(dates.filter((text) => !text.includes('.')), readDate, 'dmy', 'mdy');
    if (guess) type.guess = guess;
    if (dates.length >= filled.length * MOST) return type;
    if (!out.loose || dates.length > numbers.length) out.loose = type;
  }
  if (filled.every((text) => readBoolean(text) !== undefined)) return { kind: 'boolean' };
  if (read((text) => !Number.isNaN(readPeriod(text))).length >= filled.length * MOST) out.periods = true;
  return out;
}

/** How a column is sorted, compared and added up: a few stray words among its numbers do not make them words. */
export const measured = (type) => type?.loose ?? type ?? { kind: 'text' };
export const isOrdered = (type) => type.kind === 'number' || type.kind === 'date';

const SAMPLE = 400;
/** As a string of its own: a plain slice would keep the text of its whole block in memory. */
const copy = (value) => (value.length < 13 ? value : (' ' + value.slice(0, 64)).slice(1));

/**
 * Watches the rows of one file go by. It counts how all of the numbers and dates are written, and keeps a sample of
 * every column that is spread evenly over the file. `known`, `signs` and `habits` as in values.js.
 */
export function createWatcher(width, limit = SAMPLE) {
  const marks = new Uint32Array(width * MARKS);
  const samples = Array.from({ length: width }, () => ({ values: [], stride: 1, seen: 0 }));
  return {
    add(rows, from = 0) {
      for (let i = from; i < rows.length; i++) {
        const row = rows[i];
        for (let column = 0; column < width; column++) {
          const value = row[column];
          if (!value) continue;
          weigh(value, marks, column * MARKS);
          const own = samples[column];
          if (own.seen++ % own.stride) continue;
          own.values.push(copy(value));
          if (own.values.length < limit) continue;
          own.values = own.values.filter((_, at) => !(at % 2));
          own.stride *= 2;
        }
      }
    },
    values: (column) => samples[column].values,
    habits: (known, signs) => habitsOf(marks, known, signs),
    notations: (known, habits) => readMarks(marks, known, habits),
  };
}

/**
 * The type of a column after its texts have been replaced. The style that leaves the values as they were wins, so that
 * 12.5 is still twelve and a half once its point has become a comma. `chosen` is what a person has said about it.
 */
export function inferReplaced(before, after, type, habits, chosen = {}) {
  const own = measured(type);
  const seen = notationOf(after, habits);
  const keep = (read, was, a, b) => {
    const same = (now) => before.reduce((n, text, i) => n + Number(read(text, was) === read(after[i], now)), 0);
    const [first, second] = [same(a), same(b)];
    return first > second ? a : second > first ? b : null;
  };
  const style = own.kind === 'number' && keep(readNumber, own.style, 'tr', 'en');
  const order = own.kind === 'date' && keep(readDate, own.order, 'dmy', 'mdy');
  return inferType(after, {
    style: style || chosen.style || seen.style,
    order: order || chosen.order || seen.order,
    torn: !order && seen.torn,
    open: { style: style ? !!own.guess : seen.open.style, order: order ? !!own.guess : seen.open.order },
  });
}
