// JSON and JSON Lines: one object per row, on a line of its own.
import { readBoolean } from '../values.js';
import { columnNames, isBlank, isoText, outputTypes, readDateCell, readNumberCell, uniqueNames } from './cells.js';
import { openRows, writeRows } from './rows.js';

const text = (value) => JSON.stringify(value);
/** An empty cell is `null` where a value belongs and `""` in a column of text. */
const orNull = (write) => (value) => (isBlank(value) ? 'null' : (write(value) ?? text(value)));

/** The unit of a column is not repeated in its numbers, so a cell with another unit has to stay text. */
const WRITERS = {
  text: () => text,
  number: ({ style, unit }) =>
    orNull((value) => {
      const cell = readNumberCell(value, style);
      return cell?.frame.unit === unit ? String(cell.value) : undefined;
    }),
  date: ({ order }) =>
    orNull((value) => {
      const cell = readDateCell(value, order);
      return cell ? text(isoText(cell)) : undefined;
    }),
  boolean: () => orNull((value) => readBoolean(value)?.toString()),
};

async function openObjects(table, run) {
  const source = await openRows(table, run);
  const names = uniqueNames(columnNames(table, source.header)).map((name) => text(name) + ':');
  const writers = outputTypes(table, source.sample).map((type) => WRITERS[type.kind](type));
  const write = (row) => {
    let out = '';
    for (let i = 0; i < names.length; i++) out += (i ? ',' : '{') + names[i] + writers[i](row[i]);
    return out + '}';
  };
  return { source, write };
}

export async function* jsonChunks(table, options, run) {
  const { source, write } = await openObjects(table, run);
  yield '[';
  yield* writeRows(source, (row, i) => (i ? ',\n' : '\n') + write(row));
  yield '\n]\n';
}

export async function* jsonLineChunks(table, options, run) {
  const { source, write } = await openObjects(table, run);
  yield* writeRows(source, (row) => write(row) + '\n');
}
