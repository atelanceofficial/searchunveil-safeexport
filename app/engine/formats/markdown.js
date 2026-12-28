// Tables in GitHub-flavoured Markdown. The cells are padded, so that the source reads as a table too.
import { columnNames, numberColumns, outputTypes } from './cells.js';
import { openRows, writeRows } from './rows.js';

const MAX_PADDING = 40;

const SPECIAL = /[\\`*[\]~|<>&_$\r\n]/;
const IN_WORD = /^[\p{L}\p{N}]$/u;
/** Keeps every character as it is: nothing in a cell may turn into emphasis, a link, a formula, HTML or a new row. */
export function escapeCell(value) {
  const text = value.trim();
  if (!SPECIAL.test(text)) return text;
  // Two dollar signs would enclose a formula, a single one is money.
  const marks = text.indexOf('$') === text.lastIndexOf('$') ? /[\\`*[\]~|]/g : /[\\`*[\]~|$]/g;
  return (
    text
      .replace(marks, '\\$&')
      // Inside a word an underscore means nothing, so snake_case stays readable.
      .replace(/_+/g, (run, at, all) =>
        IN_WORD.test(all[at - 1]) && IN_WORD.test(all[at + run.length]) ? run : run.replaceAll('_', '\\_'),
      )
      .replace(/&(?=#?[a-z\d]+;)/gi, '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replace(/\r\n?|\n/g, '<br>')
  );
}

export async function* markdownChunks(table, options, run) {
  const source = await openRows(table, run);
  const isNumber = numberColumns(outputTypes(table, source.sample), source.sample);
  const names = columnNames(table, source.header).map(escapeCell);
  const widths = names.map((name, i) => {
    const widest = source.sample.reduce((width, row) => Math.max(width, escapeCell(row[i]).length), name.length);
    return Math.min(MAX_PADDING, Math.max(3, widest));
  });
  const line = (cells) =>
    `| ${cells.map((text, i) => (isNumber[i] ? text.padStart(widths[i]) : text.padEnd(widths[i]))).join(' | ')} |\n`;
  yield line(names) + line(widths.map((width, i) => (isNumber[i] ? '-'.repeat(width - 1) + ':' : '-'.repeat(width))));
  yield* writeRows(source, (row) => line(row.map(escapeCell)));
}
