// Hands out the finished rows of a table in small slices, with the header apart and a sample known in advance.
import { outputRows } from '../table.js';

const SAMPLE = 500;
const SLICE = 500;
const CHUNK = 262144;

/** `take(limit)` gives the next few rows, or none at the end. `more()` tells whether any row is left. */
export function createReader(batches, signal) {
  let rows = [];
  let at = 0;
  async function more() {
    while (at === rows.length) {
      const { value, done } = await batches.next();
      if (done) return false;
      rows = value;
      at = 0;
    }
    return true;
  }
  async function take(limit = SLICE) {
    signal?.throwIfAborted();
    if (!(await more())) return [];
    const slice = rows.slice(at, at + Math.min(limit, SLICE));
    at += slice.length;
    return slice;
  }
  return { more, take };
}

async function* chain(held, rest) {
  while (held.length) yield held.shift();
  yield* rest;
}

/** Opens the output of a table: `header` is null without a header row, `sample` holds the first rows. */
export async function openRows(table, { signal, progress } = {}) {
  const batches = outputRows(table, { signal, progress });
  const held = [];
  const sample = [];
  let header = null;
  while (sample.length < SAMPLE) {
    const { value, done } = await batches.next();
    if (done) break;
    if (table.options.hasHeaders && !header) header = value.shift();
    sample.push(...value.slice(0, SAMPLE - sample.length));
    held.push(value);
  }
  return { header, sample, ...createReader(chain(held, batches), signal) };
}

/** Turns up to `limit` rows into text and passes it on in chunks of a steady size. */
export async function* writeRows(source, write, limit = Infinity) {
  let out = '';
  let count = 0;
  while (count < limit) {
    const rows = await source.take(limit - count);
    if (!rows.length) break;
    for (const row of rows) {
      out += write(row, count++);
      if (out.length < CHUNK) continue;
      yield out;
      out = '';
    }
  }
  if (out) yield out;
}
