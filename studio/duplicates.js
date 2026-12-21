import { projectRow } from './projection.js';

// These bit offsets only address rows in a block or buckets in the filter.
// Source file positions and global record numbers are never narrowed to 32 bits.
export function bits(length) {
  return new Uint8Array(Math.ceil(length / 8));
}
export function set(bits, i) {
  bits[i >> 3] |= 1 << (i & 7);
}
export function has(bits, i) {
  return !!(bits && bits[i >> 3] & (1 << (i & 7)));
}

// A counting Bloom filter rules out one-off rows. No hash match ever removes
// a row. Collisions only lead to more exact comparisons in the second pass.
function candidates(length) {
  const size = 2 ** Math.ceil(Math.log2(Math.max(32, Math.min(length * 16, 2 ** 26))));
  const once = bits(size),
    twice = bits(size);
  return function probe(key, record) {
    let hash = 2166136261;
    for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
    const step = (hash >>> 16) | (hash << 16) | 1;
    for (let n = 0; n < 4; n++) {
      const slot = (hash + n * step) & (size - 1);
      if (record) set(has(once, slot) ? twice : once, slot);
      else if (!has(twice, slot)) return false;
    }
    return true;
  };
}

// Exact comparisons use bounded batches. After the key budget fills, keep
// checking the rest of the file against that batch and mark later occurrences.
// Resume at the first unprocessed key. This trades passes for memory when very
// many distinct rows each occur at least twice. No temporary database is used.
export async function findDuplicates(table, read, context = {}, budget = 16 * 1024 ** 2) {
  const { blocks, options, edits, length } = table;
  const possible = candidates(length);
  const dropped = blocks.map((block) => bits(block.length));
  const key = (row, id) => {
    const values = projectRow(row, id, options, edits);
    return values && JSON.stringify(values);
  };
  for (const block of blocks) {
    context.signal?.throwIfAborted();
    const rows = await read(block);
    for (let i = 0; i < rows.length; i++) {
      const id = block.first + i;
      if (!id && options.hasHeaders) continue;
      const value = key(rows[i], id);
      if (value) possible(value, true);
    }
    context.progress?.((block.first + block.length) / 3, length, 'Tekrarlar taranıyor');
  }
  let start = Number(options.hasHeaders);
  while (start < length) {
    const seen = new Set();
    let next = length,
      room = budget;
    for (const [k, block] of blocks.entries()) {
      context.signal?.throwIfAborted();
      if (block.first + block.length <= start) continue;
      const rows = await read(block);
      for (let i = Math.max(0, start - block.first); i < rows.length; i++) {
        if (has(dropped[k], i)) continue;
        const value = key(rows[i], block.first + i);
        if (!value || !possible(value, false)) continue;
        if (seen.has(value)) set(dropped[k], i);
        else if (room > 0) {
          seen.add(value);
          room -= value.length * 2 + 64;
          if (room <= 0) next = block.first + i + 1;
        }
      }
      const confirmed = Math.min(block.first + block.length, next);
      context.progress?.((length + confirmed) / 3, length, 'Tekrarlar karşılaştırılıyor');
    }
    start = next;
  }
  return dropped;
}
