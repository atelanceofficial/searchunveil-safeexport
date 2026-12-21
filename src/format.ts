/** CSV serialization with spreadsheet formula-prefix mitigation. */
export type CsvCell = string | number | null;

export interface CsvFormatOptions {
  readonly delimiter?: ',' | ';' | '\t';
  /** Prefix a UTF-8 byte order mark so that Excel detects the encoding. Defaults to true. */
  readonly byteOrderMark?: boolean;
}

// Check behind whitespace, control and invisible formatting characters without
// trimming the actual value. A leading tab or line break is itself risky.
const FORMULA_PREFIX = /^[\s\p{Cc}\p{Cf}]*[=+@＝＋－＠\t\r\n-]/u;

export function needsFormulaGuard(cell: CsvCell): boolean {
  return typeof cell === 'string' && FORMULA_PREFIX.test(cell);
}

/** Concatenating these chunks produces exactly the same bytes as formatCsv. */
export function* formatCsvLines(
  rows: Iterable<readonly CsvCell[]>,
  options: CsvFormatOptions = {},
): Generator<string> {
  const delimiter = options.delimiter ?? ',';
  if (![',', ';', '\t'].includes(delimiter)) throw new RangeError('Unsupported CSV delimiter');
  let prefix = (options.byteOrderMark ?? true) ? '\uFEFF' : '';
  let empty = true;
  for (const row of rows) {
    yield prefix + row.map((cell) => formatCell(cell, delimiter)).join(delimiter) + '\r\n';
    empty = false;
    prefix = '';
  }
  if (empty) yield prefix + '\r\n';
}

export function formatCsv(rows: readonly (readonly CsvCell[])[], options: CsvFormatOptions = {}): string {
  return Array.from(formatCsvLines(rows, options)).join('');
}

function formatCell(cell: CsvCell, delimiter: string): string {
  if (cell === null) return '';
  if (typeof cell === 'number') return Number.isFinite(cell) ? String(cell) : '';
  const guarded = needsFormulaGuard(cell) ? `'${cell}` : cell;
  const needsQuotes =
    guarded.includes(delimiter) ||
    guarded.includes('"') ||
    guarded.includes('\n') ||
    guarded.includes('\r') ||
    guarded !== guarded.trim();
  return needsQuotes ? `"${guarded.replaceAll('"', '""')}"` : guarded;
}
