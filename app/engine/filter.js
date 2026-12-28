// Row conditions. All conditions must hold; `in` and `out` accept several values. `{ op: 'not', all: […] }` leaves out the
// rows that meet every condition in `all`; it is how rows are deleted.
import { isOrdered, measured } from './infer.js';
import { fold } from './text.js';
import { hasTime, isoDate, readDate, readNumber } from './values.js';

export const OPERATORS = {
  in: { title: 'şunlardan biri', values: true },
  out: { title: 'şunlardan biri değil', values: true },
  contains: { title: 'içeriyor', values: true },
  excludes: { title: 'içermiyor', values: true },
  starts: { title: 'ile başlıyor', values: true },
  ends: { title: 'ile bitiyor', values: true },
  empty: { title: 'boş' },
  filled: { title: 'dolu' },
  gt: { title: '>', ordered: true },
  gte: { title: '≥', ordered: true },
  lt: { title: '<', ordered: true },
  lte: { title: '≤', ordered: true },
  between: { title: 'arasında', ordered: true },
};

export const readOrdered = (text, type) =>
  type?.kind === 'date' ? readDate(text, type.order) : readNumber(text, type?.style);

/**
 * A limit typed by a person. Numbers may use either notation, and the one of the column comes first. Days written with
 * dots are Turkish wherever they stand; with other signs they follow the column.
 */
export function readOperand(value, type) {
  if (typeof value === 'number') return value;
  const text = String(value).trim();
  const first = (readings) => readings.find((found) => !Number.isNaN(found)) ?? NaN;
  if (type?.kind !== 'date')
    return first((type?.style === 'en' ? ['en', 'tr'] : ['tr', 'en']).map((style) => readNumber(text, style)));
  const monthFirst = type.order === 'mdy' && !/^\d{1,2}\.\d{1,2}\./.test(text);
  const year = /^\d{4}$/.test(text) ? Date.UTC(Number(text), 0, 1) : NaN;
  return first([...(monthFirst ? ['mdy', 'dmy'] : ['dmy', 'mdy']).map((order) => readDate(text, order)), year]);
}

/** A value to be kept in a condition: a number or an ISO date means the same whichever way the column is written later. */
export function settleOperand(value, type) {
  const own = measured(type);
  if (!isOrdered(own)) return value;
  const found = readOperand(value, own);
  if (Number.isNaN(found)) return value;
  return own.kind === 'number' ? found : isoDate(found, hasTime(String(value)));
}

function compileCondition({ op, value, values = value === undefined ? [] : [value], to }, type) {
  const rule = OPERATORS[op];
  if (!rule) throw new Error('Bilinmeyen koşul.');
  if (op === 'empty') return (text) => !text || !text.trim();
  if (op === 'filled') return (text) => !!text && !!text.trim();
  const own = measured(type);
  if (rule.ordered) {
    const from = readOperand(value, own);
    const until = op === 'between' ? readOperand(to, own) : NaN;
    if (Number.isNaN(from) || (op === 'between' && Number.isNaN(until)))
      throw new Error('Karşılaştırma için geçerli bir sayı ya da tarih yazın.');
    const [low, high] = from <= until ? [from, until] : [until, from];
    return (text) => {
      const amount = readOrdered(text ?? '', own);
      if (Number.isNaN(amount)) return false;
      if (op === 'gt') return amount > from;
      if (op === 'gte') return amount >= from;
      if (op === 'lt') return amount < from;
      if (op === 'lte') return amount <= from;
      return amount >= low && amount <= high;
    };
  }
  const wanted = values.map((item) => fold(String(item)).trim()).filter((item) => item || op === 'in' || op === 'out');
  if (!wanted.length) throw new Error('Aranacak bir değer yazın.');
  if (op === 'in' || op === 'out') {
    const texts = new Set(wanted);
    // 1.250 and 1250,00 are the same amount.
    const amounts = new Set(isOrdered(own) ? values.map((item) => readOperand(item, own)).filter((n) => !Number.isNaN(n)) : []);
    const has = (text) => texts.has(fold(text).trim()) || (amounts.size > 0 && amounts.has(readOrdered(text, own)));
    return (text) => has(text ?? '') === (op === 'in');
  }
  const test = {
    contains: (text, item) => text.includes(item),
    excludes: (text, item) => text.includes(item),
    starts: (text, item) => text.startsWith(item),
    ends: (text, item) => text.endsWith(item),
  }[op];
  const any = (text) => {
    const own = fold(text ?? '').trim();
    return wanted.some((item) => test(own, item));
  };
  return op === 'excludes' ? (text) => !any(text) : any;
}

/** The columns that a condition looks at. */
export const columnsOf = ({ column, all }) => (all ? [...new Set(all.flatMap(columnsOf))] : [column]);

/** The same condition with every column put through `change`; null when that finds no place for one of them. */
export function moveCondition({ all, ...rest }, change) {
  if (!all) {
    const column = change(rest.column);
    return column === undefined ? null : { ...rest, column };
  }
  const moved = all.map((own) => moveCondition(own, change));
  return moved.includes(null) ? null : { ...rest, all: moved };
}

/** True or false; null where the cell is empty and so tells neither, `{ unread }` with the column where nobody can read it. */
function judge(condition, typeOf) {
  const { op, column, all, value, values = [value] } = condition;
  if (op === 'not') {
    if (!all?.length) throw new Error('Bilinmeyen koşul.');
    const parts = all.map((own) => judge(own, typeOf));
    return (read) => {
      let known = false;
      for (const part of parts) {
        const holds = part(read);
        if (holds === false) return true;
        if (holds !== true && known !== null) known = holds;
      }
      return known;
    };
  }
  const type = typeOf(column);
  const test = compileCondition(condition, type);
  if (op === 'empty' || op === 'filled') return (read) => test(read(column));
  const own = measured(type);
  const measures = OPERATORS[op].ordered || (isOrdered(own) && (op === 'in' || op === 'out') && values.every((item) => !Number.isNaN(readOperand(item, own))));
  const asksForBlank = values.some((item) => !String(item ?? '').trim());
  const unread = { unread: column };
  return (read) => {
    const text = read(column);
    if (!text?.trim()) return asksForBlank ? test(text) : null;
    return measures && Number.isNaN(readOrdered(text, own)) ? unread : test(text);
  };
}

/**
 * Finds the rows whose place was decided by a cell that nobody can read, such as "9.500 TL + KDV" where amounts are
 * compared: `(read, isIn)` gives the column of that cell, or undefined. Null when no condition measures anything.
 */
export function compileDoubts(filters, typeOf) {
  const measures = ({ op, all, column }) => (all ? all.some(measures) : op !== 'out' && isOrdered(measured(typeOf(column))));
  if (!filters.some(measures)) return null;
  const rules = filters.map((condition) => ({ isNot: condition.op === 'not', rule: judge(condition, typeOf) }));
  return (read, isIn) => {
    let found;
    for (const { isNot, rule } of rules) {
      if (isIn && !isNot) continue;
      const holds = rule(read);
      // Another condition has settled it already.
      if (holds === false || (holds === null && !isNot)) return undefined;
      if (holds?.unread !== undefined && isNot === isIn) found ??= holds.unread;
    }
    return found;
  };
}

/** All conditions as one test of a row. `read(column)` returns the text of a cell. */
export function compileFilters(filters, typeOf) {
  const tests = filters.map((condition) => {
    if (condition.op !== 'not') {
      const test = compileCondition(condition, typeOf(condition.column));
      return (read) => test(read(condition.column));
    }
    const rule = judge(condition, typeOf);
    // Only what surely meets the conditions leaves.
    return (read) => rule(read) !== false;
  });
  return (read) => tests.every((test) => test(read));
}
