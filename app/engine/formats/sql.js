// SQL scripts: one CREATE TABLE and INSERTs of many rows each.
//
// A column becomes a number, date or yes/no column only when every filled cell of the whole table fits. Finding out
// takes a first pass over all rows. A single stray word makes the column TEXT, where each cell stands as shown.
import { plain } from '../text.js';
import { dataRows } from '../table.js';
import { isoDate, readBoolean } from '../values.js';
import { columnNames, isBlank, isoText, outputTypes, readDateCell, readNumberCell, uniqueNames } from './cells.js';
import { openRows, writeRows } from './rows.js';

/** `columns` is the most a table may have there. */
export const DIALECTS = {
  standard: { title: 'Standart (SQLite)', quote: '"', text: 'TEXT', columns: 1600 },
  postgres: {
    title: 'PostgreSQL',
    quote: '"',
    text: 'TEXT',
    columns: 1600,
    setup: "SET client_encoding = 'UTF8';\nSET standard_conforming_strings = on;\n",
  },
  // TEXT ends at 64 KB and TIMESTAMP in 2038 there, and a backslash escapes unless this mode is on.
  mysql: {
    title: 'MySQL ve MariaDB',
    quote: '`',
    text: 'LONGTEXT',
    columns: 1017,
    setup: "SET NAMES utf8mb4;\nSET sql_mode = REPLACE(@@sql_mode, 'NO_BACKSLASH_ESCAPES', '');\n",
    ending: ' DEFAULT CHARSET=utf8mb4',
  },
};

const MAX_INTEGER = 2147483647;
// The narrowest limits among the databases: 38 digits in all, 30 of them decimals, six for fractions of a second.
const MAX_DIGITS = 38;
const MAX_DECIMALS = 30;
const MAX_FRACTION = 6;
const FIRST_DATE = Date.UTC(1000, 0, 1);

const orNull = (write) => (text) => (isBlank(text) ? 'NULL' : write(text));

function numberColumn({ style }) {
  let unit = null;
  let digits = 1;
  let decimals = 0;
  let isLong = false;
  return {
    accepts(text) {
      const cell = readNumberCell(text, style);
      if (!cell) return false;
      unit ??= cell.frame.unit;
      digits = Math.max(digits, cell.digits.length);
      decimals = Math.max(decimals, cell.fraction.length);
      isLong ||= Math.abs(cell.value) > MAX_INTEGER;
      return cell.frame.unit === unit && digits + decimals <= MAX_DIGITS && decimals <= MAX_DECIMALS;
    },
    finish: () => ({
      type: decimals ? `NUMERIC(${Math.max(18, digits + decimals)}, ${decimals})` : isLong ? 'BIGINT' : 'INTEGER',
      note: unit,
      write: orNull((text) => {
        const cell = readNumberCell(text, style);
        return (cell.value < 0 ? '-' : '') + cell.digits + (cell.fraction && '.' + cell.fraction);
      }),
    }),
  };
}

function dateColumn({ order }, dialect) {
  const isMysql = dialect === DIALECTS.mysql;
  let hasClock = false;
  let hasZone = null;
  let decimals = 0;
  const shorten = (cell) => ({ ...cell, fraction: cell.fraction.slice(0, MAX_FRACTION) });
  const clockType = () => {
    if (isMysql) return decimals ? `DATETIME(${decimals})` : 'DATETIME';
    return hasZone ? 'TIMESTAMP WITH TIME ZONE' : 'TIMESTAMP';
  };
  return {
    accepts(text) {
      const cell = readDateCell(text, order);
      if (!cell || cell.time < FIRST_DATE || /[1-9]/.test(cell.fraction.slice(MAX_FRACTION))) return false;
      hasZone ??= !!cell.zone;
      hasClock ||= cell.hour > 0;
      decimals = Math.max(decimals, shorten(cell).fraction.length);
      return hasZone === !!cell.zone && !(hasZone && isMysql);
    },
    finish: () => ({
      type: hasClock ? clockType() : 'DATE',
      write: orNull((text) => {
        const cell = readDateCell(text, order);
        return hasClock ? `'${isoText({ ...shorten(cell), hour: 2 }).replace('T', ' ')}'` : `'${isoDate(cell.time)}'`;
      }),
    }),
  };
}

const booleanColumn = () => ({
  accepts: (text) => readBoolean(text) !== undefined,
  finish: () => ({ type: 'BOOLEAN', write: orNull((text) => (readBoolean(text) ? 'TRUE' : 'FALSE')) }),
});

const COLUMNS = { number: numberColumn, date: dateColumn, boolean: booleanColumn };

function textColumn(dialect) {
  // No database takes a NUL inside a text.
  const clean = (text) => text.replaceAll('\0', '\ufffd').replaceAll("'", "''");
  const write = dialect === DIALECTS.mysql ? (text) => clean(text).replaceAll('\\', '\\\\') : clean;
  return { type: dialect.text, write: (text) => `'${write(text)}'` };
}

/** Reads the whole table and settles the type of every column. */
async function settleColumns(table, dialect, run) {
  const source = await openRows(table, run);
  const wishes = outputTypes(table, source.sample).map((type) => COLUMNS[type.kind]?.(type, dialect) ?? null);
  for (let rows; wishes.some(Boolean) && (rows = await source.take()).length; )
    for (const row of rows)
      for (let i = 0; i < wishes.length; i++)
        if (wishes[i] && !isBlank(row[i]) && !wishes[i].accepts(row[i])) wishes[i] = null;
  return wishes.map((wish) => wish?.finish() ?? textColumn(dialect));
}

const encoder = new TextEncoder();
const MAX_NAME = 63;
/** PostgreSQL cuts names silently at 63 bytes, MySQL refuses characters outside the basic plane. */
function shortName(text, room = MAX_NAME) {
  let name = text.slice(0, room);
  while (encoder.encode(name).length > room) name = name.slice(0, -1);
  return name.trimEnd();
}
const cleanName = (text) =>
  shortName(text.replace(/[\s\p{Cc}]+/gu, ' ').replace(/[\p{Cs}\u{10000}-\u{10ffff}]/gu, '').trim());

/** The headings of the table as column names. Databases take "Ad" and "AD" for the same column. */
function sqlNames(table, header) {
  const fallback = columnNames(table, null);
  const names = columnNames(table, header).map((name, i) => cleanName(name) || fallback[i]);
  return uniqueNames(names, {
    key: (name) => name.toLocaleLowerCase('tr').replaceAll('ı', 'i'),
    rename: (name, n) => shortName(name, MAX_NAME - 1 - String(n).length) + ' ' + n,
  });
}

/** "Müşteri listesi" becomes musteri_listesi. SQLite keeps names that start with sqlite_ to itself. */
export function tableName(wanted) {
  const name = plain(String(wanted ?? '')).replaceAll(' ', '_') || 'tablo';
  return (/^(?:\d|sqlite_)/.test(name) ? 'tablo_' + name : name).slice(0, MAX_NAME).replace(/_$/, '');
}

const MAX_BATCH = 500;
const MAX_STATEMENT = 250000;
/** Joins rows into INSERT statements that every database accepts in one go. */
function createInserter(start, columns) {
  let rows = 0;
  let size = 0;
  return (row, index) => {
    const values = '(' + columns.map(({ write }, i) => write(row[i])).join(', ') + ')';
    rows++;
    size += values.length;
    if (index && rows <= MAX_BATCH && size <= MAX_STATEMENT) return ',\n' + values;
    rows = 1;
    size = values.length;
    return (index ? ';\n' : '') + start + values;
  };
}

export async function* sqlChunks(table, options, { signal, progress }) {
  const dialect = Object.hasOwn(DIALECTS, options.dialect ?? '') ? DIALECTS[options.dialect] : DIALECTS.standard;
  const width = table.options.columns.length;
  if (width > dialect.columns)
    throw new Error(
      `Veritabanı tabloları en çok ${dialect.columns.toLocaleString('tr')} sütun alır, bu tabloda ` +
        `${width.toLocaleString('tr')} sütun var. Bazı sütunları gizleyin ya da CSV biçimini seçin.`,
    );
  const isTyped = outputTypes(table, []).some(({ kind }) => kind !== 'text');
  const half = (part, note) => (done, total) => progress?.(done + part * (total ?? 0), total && total * 2, note);
  const columns = isTyped
    ? await settleColumns(table, dialect, { signal, progress: half(0, 'Sütun türleri belirleniyor') })
    : table.options.columns.map(() => textColumn(dialect));
  const source = await openRows(table, { signal, progress: isTyped ? half(1) : progress });

  const quote = (name) => dialect.quote + name.replaceAll(dialect.quote, dialect.quote + dialect.quote) + dialect.quote;
  const names = sqlNames(table, source.header).map(quote);
  const name = quote(tableName(options.tableName));
  const lines = columns.map(
    ({ type, note }, i) => `  ${names[i]} ${type}${i < width - 1 ? ',' : ''}${note ? ` -- ${note}` : ''}\n`,
  );
  const create = `CREATE TABLE ${name} (\n${lines.join('')})${dialect.ending ?? ''};\n`;
  // Inside the transaction, a table that already exists stops the script before it could add rows to it. MySQL closes
  // the transaction at CREATE TABLE, so there it starts afterwards.
  const begin = dialect === DIALECTS.mysql ? `${create}START TRANSACTION;\n` : `BEGIN;\n${create}`;
  yield `-- Nihandar: ${dataRows(table).toLocaleString('tr')} kayıt\n${dialect.setup ?? ''}${begin}`;
  const insert = createInserter(`INSERT INTO ${name} (${names.join(', ')}) VALUES\n`, columns);
  let isEmpty = true;
  for await (const chunk of writeRows(source, insert)) {
    isEmpty = false;
    yield chunk;
  }
  yield `${isEmpty ? '' : ';\n'}COMMIT;\n`;
}
