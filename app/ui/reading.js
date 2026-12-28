// Columns whose numbers or dates can be meant in two ways, such as 12,500 or 05/01/2025, and the switch between them.
import { columnName } from '../engine/table.js';
import { readDate, readNumber } from '../engine/values.js';
import { num } from './format.js';

const plain = new Intl.NumberFormat('tr', { useGrouping: false, maximumFractionDigits: 15 });
const day = new Intl.DateTimeFormat('tr', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** `{ text, now, other, to }`: an example, how it is read, how else it could be read, and what to set for that. */
export function readingOf(type) {
  const { kind, guess, style, order } = type ?? {};
  if (!guess) return null;
  if (kind === 'date') {
    const to = order === 'dmy' ? 'mdy' : 'dmy';
    return { text: guess, now: day.format(readDate(guess, order)), other: day.format(readDate(guess, to)), to: { order: to } };
  }
  const to = style === 'tr' ? 'en' : 'tr';
  return { text: guess, now: plain.format(readNumber(guess, style)), other: plain.format(readNumber(guess, to)), to: { style: to } };
}

/** Says it for the whole file, with one step that turns all columns of the same kind: `{ text, action, patch, label }`. */
export function doubtOf(table) {
  const open = table.types.flatMap((type, column) => (type.guess && table.options.columns.includes(column) ? [{ type, column }] : []));
  if (!open.length) return null;
  const [{ type, column }] = open;
  const own = readingOf(type);
  const alike = open.filter(({ type: { kind, style, order } }) => kind === type.kind && (kind === 'date' ? order === type.order : style === type.style)).map((found) => found.column);
  const others = open.length - 1;
  return {
    text: `“${columnName(table, column)}” sütununda ${own.text} değeri ${own.now} olarak okundu.${others ? ` ${num(others)} sütun daha iki türlü okunabilir.` : ''}`,
    action: `${own.other} olarak oku`,
    patch: readAs(alike, own.to),
  };
}

export const readAs = (columns, to) => (options) => ({ ...options, readings: new Map([...options.readings, ...columns.map((column) => [column, to])]) });
