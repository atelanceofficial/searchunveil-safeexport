// Every format a table can be exported to.
import { csvChunks } from '../table.js';
import { htmlChunks } from './html.js';
import { jsonChunks, jsonLineChunks } from './json.js';
import { markdownChunks } from './markdown.js';
import { DIALECTS, sqlChunks } from './sql.js';
import { xlsxChunks } from './xlsx.js';

/** `note` says in one line when to pick the format. */
export const FORMATS = [
  {
    key: 'csv',
    title: 'CSV',
    extension: 'csv',
    mime: 'text/csv',
    note: 'Başka bir programa ya da sisteme aktarmak için.',
  },
  {
    key: 'xlsx',
    title: 'Excel',
    extension: 'xlsx',
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    note: 'Excel’de açıp üzerinde çalışmak için.',
  },
  {
    key: 'json',
    title: 'JSON',
    extension: 'json',
    mime: 'application/json',
    note: 'Yazılımlarda ve web servislerinde kullanmak için.',
  },
  {
    key: 'jsonl',
    title: 'JSON Lines',
    extension: 'jsonl',
    mime: 'application/x-ndjson',
    note: 'Büyük tabloları satır satır işlemek için.',
  },
  {
    key: 'sql',
    title: 'SQL',
    extension: 'sql',
    mime: 'application/sql',
    note: 'Satırları bir veritabanına eklemek için.',
  },
  {
    key: 'md',
    title: 'Markdown',
    extension: 'md',
    mime: 'text/markdown',
    note: 'GitHub’a, wikiye ya da notlara koymak için.',
  },
  {
    key: 'html',
    title: 'Web sayfası',
    extension: 'html',
    mime: 'text/html',
    note: 'Tarayıcıda okumak ve yazdırmak için.',
  },
];

/** Values for `options.dialect` of the SQL format. */
export const SQL_DIALECTS = Object.entries(DIALECTS).map(([key, { title }]) => ({ key, title }));

const WRITERS = {
  csv: (table, { delimiter, byteOrderMark }, run) => csvChunks(table, { delimiter, byteOrderMark }, run),
  xlsx: xlsxChunks,
  json: jsonChunks,
  jsonl: jsonLineChunks,
  sql: sqlChunks,
  md: markdownChunks,
  html: htmlChunks,
};

/**
 * Yields the file as text or bytes, in order, without ever holding all of it. `options` may give `delimiter` and
 * `byteOrderMark` (csv), `sheetName` (xlsx), `tableName` and `dialect` (sql) and `title` (html).
 */
export async function* exportChunks(table, format, options, run) {
  if (!Object.hasOwn(WRITERS, format)) throw new Error('Bilinmeyen çıktı biçimi.');
  yield* WRITERS[format](table, options ?? {}, run ?? {});
}
