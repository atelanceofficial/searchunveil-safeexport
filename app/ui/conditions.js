// Conditions and orders in plain words: the choices of a list, and the line that says what has been chosen.
import { readOperand } from '../engine/filter.js';
import { isOrdered, measured } from '../engine/infer.js';
import { columnName, outputType } from '../engine/table.js';
import { listOf, numberWith } from './intent/turkish.js';
import { num, valueText } from './format.js';

const REST = { empty: 'boş olan', filled: 'dolu olan' };
const WORDS = {
  contains: 'şunu içeren',
  excludes: 'şunu içermeyen',
  in: 'şuna eşit',
  out: 'şundan farklı',
  starts: 'şununla başlayan',
  ends: 'şununla biten',
};
const NUMBERS = {
  gt: 'şundan büyük',
  gte: 'en az',
  lt: 'şundan küçük',
  lte: 'en çok',
  between: 'şunların arasında',
  in: 'şuna eşit',
  out: 'şundan farklı',
};
const DATES = {
  gt: 'şu tarihten sonra',
  gte: 'şu tarihten itibaren',
  lt: 'şu tarihten önce',
  lte: 'şu tarihe kadar',
  between: 'şu tarihler arasında',
  in: 'şu tarihte',
  out: 'şu tarih dışında',
};

/** `[[op, title], …]` for the rows to keep. Numbers with stray words among them can be asked for either way. */
export function conditionChoices(type) {
  const own = measured(type);
  if (!isOrdered(own)) return Object.entries({ ...WORDS, ...REST });
  const ordered = own.kind === 'date' ? DATES : NUMBERS;
  return Object.entries(type.kind === 'text' ? { ...ordered, ...WORDS, ...REST } : { ...ordered, ...REST });
}

/** The two directions of an order, the rising one first. */
export function wayTitles(type) {
  const { kind } = measured(type);
  if (kind === 'number') return ['Küçükten büyüğe', 'Büyükten küçüğe'];
  if (kind === 'date') return ['Eskiden yeniye', 'Yeniden eskiye'];
  return type?.periods ? ['Takvim sırasıyla', 'Takvimin tersine'] : ['A’dan Z’ye', 'Z’den A’ya'];
}

const SHOWN = 4;
function named(values, link) {
  const names = values.map((value) => String(value).trim().slice(0, 60) || 'boş');
  return names.length > SHOWN ? `${names.slice(0, SHOWN).join(', ')} ve ${num(names.length - SHOWN)} değer daha` : listOf(names, link);
}
const LINES = {
  in: (values) => named(values, 'veya'),
  out: (values) => `${named(values, 've')} dışındakiler`,
  contains: (values) => `“${named(values, 'veya')}” içerenler`,
  excludes: (values) => `“${named(values, 'veya')}” içermeyenler`,
  starts: (values) => `“${named(values, 'veya')}” ile başlayanlar`,
  ends: (values) => `“${named(values, 'veya')}” ile bitenler`,
  empty: () => 'boş olanlar',
  filled: () => 'dolu olanlar',
};
const NUMBER_LINES = {
  gt: (limit) => `${limit('abl')} büyük`,
  gte: (limit) => `en az ${limit()}`,
  lt: (limit) => `${limit('abl')} küçük`,
  lte: (limit) => `en çok ${limit()}`,
};
const DATE_LINES = {
  gt: (limit) => `${limit()} sonrası`,
  gte: (limit) => `${limit()} ve sonrası`,
  lt: (limit) => `${limit()} öncesi`,
  lte: (limit) => `${limit()} ve öncesi`,
};

/** "Tutar: 300’den büyük", "Şehir: Ankara dışındakiler", "Çıkarılanlar: Departman Satış ve Unvan Müdür" */
export const filterText = (table, filter) =>
  textOf(filter, (column) => columnName(table, column), (column) => measured(outputType(table, column)));

/** The same for a rule of a recipe whose column is missing here: only its heading is known. */
export const ruleText = (filter) =>
  textOf(filter, (name) => name, (_, value) => ({ kind: typeof value === 'number' ? 'number' : 'date' }));

function textOf(filter, nameOf, typeOf) {
  const line = (own) => wordsFor(own, typeOf(own.column, own.value));
  if (filter.op !== 'not') return `${nameOf(filter.column)}: ${line(filter)}`;
  const words = (own) => (own.op === 'not' ? `${own.all.map(words).join(' ve ')} dışındakiler` : `${nameOf(own.column)} ${line(own)}`);
  return `Çıkarılanlar: ${listOf(filter.all.map(words))}`;
}

function wordsFor({ op, value, values = value === undefined ? [] : [value], to }, type) {
  if (LINES[op]) return LINES[op](values);
  // A limit is written without the decimals and the currency of the column, so that it can take an ending.
  const written = { kind: type.kind, time: type.time && /\d:\d/.test(`${value}${to ?? ''}`), plain: type.plain, unit: type.unit === '%' ? '%' : undefined };
  const limit = (raw) => (form) => {
    const read = readOperand(raw, type);
    if (Number.isNaN(read)) return String(raw);
    const text = valueText(written, read);
    return form ? numberWith(read, form, text) : text;
  };
  if (op !== 'between') return (type.kind === 'date' ? DATE_LINES : NUMBER_LINES)[op](limit(value));
  if (value === to) return limit(value)();
  const [low, high] = readOperand(value, type) <= readOperand(to, type) ? [value, to] : [to, value];
  return `${limit(low)()} ile ${limit(high)()} arası`;
}
