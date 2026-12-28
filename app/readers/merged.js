// A merged cell stands beside several rows, but a file keeps its text in the first of them. The others would come
// without it, and a filter or a group would lose them.
import { wordsOf } from '../engine/detect.js';
import { findHeadings } from '../engine/headings.js';
import { readNumber } from '../engine/values.js';

/** Numbers that name something and are never added up: a year, the number of an order. */
const NAMES = /\b(?:no|nosu|numara\w*|sira\w*|id|kod\w*|barkod\w*|yil\w*|ay|ayi|hafta\w*|donem\w*|code|number|year|month|week)\b/;
const isNumber = (text) => !Number.isNaN(readNumber(text)) || !Number.isNaN(readNumber(text, 'en'));

/** So many rows tell where a table begins. */
export const HEADS = 71;

/**
 * Writes the text of merged cells into all of their rows, one row after the other. An amount stays where it is, or it
 * would be added up once for every row. `heads` are the first rows, and `numbers` tells what they are counted as.
 */
export function createMerged(heads, numbers) {
  const found = findHeadings(heads);
  const top = numbers ? numbers[found.row] : found.row;
  const labels = (found.names ?? heads[found.row] ?? []).map(wordsOf);
  const open = [];
  const told = { written: false, left: false };
  return {
    told,
    /** `starts` are the merged cells that begin in row `at`: `[{ column, end }]`, down to row `end`. */
    fill(values, at, starts = []) {
      // A row with nothing else in it is a gap, not a part of the table.
      if (values.some(Boolean))
        open.forEach((own, column) => {
          if (!own || at > own.end || values[column]) return;
          told[own.isAmount ? 'left' : 'written'] = true;
          if (!own.isAmount) values[column] = own.text;
        });
      for (const { column, end } of starts) {
        const text = values[column];
        // Merged headings are read by those who look for them.
        open[column] = text && at > top ? { text, end, isAmount: isNumber(text) && !NAMES.test(labels[column] ?? '') } : null;
      }
    },
  };
}

/** The same for rows that are all there. `merged` is `[{ row, column, end }]`. */
export function fillMerged(rows, merged) {
  if (!merged.length) return {};
  const starts = new Map();
  for (const own of merged) starts.set(own.row, [...(starts.get(own.row) ?? []), own]);
  const { fill, told } = createMerged(rows.slice(0, HEADS).map((row) => Array.from(row, (text) => text ?? '')));
  rows.forEach((row, at) => fill(row, at, starts.get(at)));
  return told;
}

/** What to say about it, as the other notes of a reader. */
export function mergedNotes({ written, left } = {}) {
  if (written && left) return [{ note: 'Birleşik hücrelerin yazısı kapladığı her satıra yazıldı, sayısı ilk satırda kaldı.', done: 'birleşik hücrelerin yazısı her satıra yazıldı, sayısı ilk satırda kaldı' }];
  if (written) return [{ note: 'Birleşik hücrelerin yazısı kapladığı her satıra yazıldı.', done: 'birleşik hücrelerin yazısı her satıra yazıldı' }];
  if (left) return [{ note: 'Birleşik hücrelerdeki sayılar yalnızca ilk satırda duruyor.', done: 'birleşik hücrelerdeki sayılar ilk satırda kaldı' }];
  return [];
}
