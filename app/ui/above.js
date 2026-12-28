// What stands above the headings of a file: titles, periods, the name of a company. It is not part of the table, but it
// is told, and can be taken in again.
import { num } from './format.js';

const rowsText = (count) => (count > 1 ? `${num(count)} satır` : 'satır');

/** `[{ note, done }]`: as a sentence for now, and as a fact for the history and for documents that leave with the copy. */
export function aboveText(above) {
  const out = [];
  const count = above?.lines.length;
  if (count) out.push({ note: `Başlığın üstündeki ${rowsText(count)} tabloya alınmadı.`, done: `başlığın üstündeki ${rowsText(count)} alınmadı` });
  if (above?.joined) out.push({ note: 'İki satırlık başlık tek satırda birleştirildi.', done: 'iki satırlık başlık birleştirildi' });
  return out;
}

/** The same for joined files: `each` is what was left out of every one of them. */
export function aboveInJoined(each) {
  const lines = each.flatMap((above) => above?.lines ?? []);
  const joined = each.some((above) => above?.joined);
  return lines.length || joined ? { lines, joined } : undefined;
}

/** Rows are counted from the first one of the table. Those above it have no place there any more. */
export const shifted = (hidden, count) => hidden && { ...hidden, rows: hidden.rows.map((id) => id - count).filter((id) => id >= 0) };
