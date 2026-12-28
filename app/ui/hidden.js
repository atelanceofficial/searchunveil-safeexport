// Rows and columns that are hidden in the workbook a table comes from. They are opened too, and can be left out again.
import { listed, num } from './format.js';

/** What is still in the table: `{ rows, columns }`, or null. The heading always stays, and so does one column. */
export function hiddenIn(file, options) {
  if (!file?.hidden) return null;
  const rows = file.hidden.rows.filter((id) => (id || !options.hasHeaders) && !options.removed.has(id));
  const columns = file.hidden.columns.filter((column) => options.columns.includes(column));
  if (columns.length === options.columns.length) columns.length = 0;
  return rows.length || columns.length ? { rows, columns } : null;
}

export const hiddenText = ({ rows, columns }) =>
  listed([rows.length && `${num(rows.length)} satır`, columns.length && `${num(columns.length)} sütun`].filter(Boolean));

/** Leaves them out in one step. */
export const withoutHidden = ({ rows, columns }) => ({
  patch: (options) => ({
    ...options,
    removed: new Set([...options.removed, ...rows]),
    columns: options.columns.filter((column) => !columns.includes(column)),
  }),
  label: `Dosyada gizli olan ${hiddenText({ rows, columns })} çıkarıldı`,
});

/** The same for joined files: where the rows of each file have gone. A column counts when it is hidden in all of them. */
export function hiddenInJoined(sources, each) {
  const rows = [];
  let before = 0;
  sources.forEach(({ count }, i) => {
    for (const id of each[i]?.rows ?? []) if (id) rows.push(before + id);
    before += count;
  });
  const columns = (each[0]?.columns ?? []).filter((column) =>
    each.every((hidden, i) => hidden?.columns.includes(sources[i].order?.[column] ?? column)),
  );
  return rows.length || columns.length ? { rows, columns } : undefined;
}
