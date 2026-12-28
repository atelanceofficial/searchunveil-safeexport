// Short names for what the engine tests do all the time.
import { csvChunks, reviseTable, rowsAt, wholeView } from '../../app/engine/table.js';

export async function csv(table, options) {
  let out = '';
  for await (const part of csvChunks(table, options)) out += part;
  return out;
}
export const change = (table, options, run) => reviseTable({ table, options: { ...table.options, ...options } }, run);
export const edit = (table, id, column, value) => reviseTable({ table, changes: [{ id, column, value }] });
export const rows = (table, view = wholeView(table), offset = 0, limit = 50) => rowsAt(table, view, offset, limit);
export const ids = async (...args) => (await rows(...args)).map((row) => row.id);
/** Masks whole columns completely. */
export const hidden = (...columns) => new Map(columns.map((column) => [column, 'full']));
