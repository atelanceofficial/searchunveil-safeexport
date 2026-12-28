// Turns a table into what the body shows: how much light each stream carries and what state it is in.
import { BLANK, GUARDED, MASKED, OPEN, bodyOf, createProjector, dataRows, hasBit, outputType } from '../../engine/table.js';
import { readOrdered } from '../../engine/filter.js';

const RINGS = 48;
const SECTORS = 16;

/** Thin streams for small values, wide ones for large values; never so wide that neighbours touch. */
const EVEN = 0.24;
const stream = (share) => 0.05 + 0.37 * Math.min(1, Math.max(0, share));

function weights(table) {
  const { columns } = table.options;
  const projector = createProjector(table);
  const [block] = table.blocks;
  const rows = [];
  const states = [];
  const ids = [];
  const note = () => ({ states: new Uint8Array(columns.length), pending: 0, guards: 0, masked: 0 });
  const add = (i) => {
    const own = note();
    const id = block.first + i;
    const plain = projector.clean(table.memory[i], id);
    projector.row(table.memory[i], id, own);
    rows.push(plain);
    states.push(own.states);
    ids.push(id);
  };
  if (table.order) for (const id of table.order) add(id - block.first);
  else
    for (let i = Number(table.options.hasHeaders); i < block.length; i++) if (!block.kept || hasBit(block.kept, i)) add(i);
  const shares = columns.map((column, place) => {
    const type = outputType(table, column);
    if (type.kind === 'number' || type.kind === 'date') {
      const own = rows.map((row) => readOrdered(row[place] ?? '', type));
      let low = type.kind === 'date' ? Infinity : 0;
      let high = -Infinity;
      for (const value of own) {
        if (value < low) low = value;
        if (value > high) high = value;
      }
      const span = high - low || 1;
      return own.map((value) => (Number.isNaN(value) ? 0 : Math.sqrt((value - low) / span)));
    }
    const counts = new Map();
    let longest = 1;
    for (const row of rows) {
      const value = row[place];
      counts.set(value, (counts.get(value) ?? 0) + 1);
      if (value.length > longest) longest = Math.min(80, value.length);
    }
    let common = 1;
    for (const count of counts.values()) if (count > common) common = count;
    return counts.size <= rows.length / 2 && common > 1
      ? rows.map((row) => (row[place] ? counts.get(row[place]) / common : 0))
      : rows.map((row) => Math.min(80, row[place].length) / longest);
  });
  return { rows: rows.length, states, shares, ids };
}

const URGENCY = [0, 1, 2, 3, 4];

/** `{ rows, cols, width, state, ids, total, sectorOf }`; arrays are column by column, as the shader reads them. */
export function modelOf(table, limit = RINGS) {
  const { columns } = table.options;
  const total = dataRows(table);
  const cols = Math.min(SECTORS, columns.length);
  const sectorOf = (place) => Math.min(cols - 1, Math.floor((place * cols) / columns.length));
  if (total <= 0) return { rows: 0, cols, width: new Float32Array(0), state: new Uint8Array(0), ids: [], total: 0, sectorOf };
  const small = table.memory ? weights(table) : null;
  const body = small ? null : bodyOf(table, limit);
  const count = small ? small.rows : body.rings;
  const rows = Math.min(limit, count);
  const width = new Float32Array(rows * cols);
  const state = new Uint8Array(rows * cols);
  const parts = new Uint16Array(rows * cols);
  for (let i = 0; i < count; i++) {
    const ring = Math.min(rows - 1, Math.floor((i * rows) / count));
    for (let place = 0; place < columns.length; place++) {
      const at = sectorOf(place) * rows + ring;
      const own = small ? small.states[i][place] : body.states[i * columns.length + place];
      if (URGENCY[own] > URGENCY[state[at]]) state[at] = own;
      // A hidden value says nothing about its size either.
      width[at] += own === BLANK ? 0 : small && own !== MASKED ? stream(small.shares[place][i]) : EVEN;
      parts[at]++;
    }
  }
  for (let at = 0; at < width.length; at++) width[at] = parts[at] ? width[at] / parts[at] : 0;
  return { rows, cols, width, state, ids: small && rows === count ? small.ids : null, total, sectorOf };
}

export const isOpen = (state) => state === OPEN;
export const isSettled = (state) => state === MASKED || state === GUARDED;
