import { formatCsv, needsFormulaGuard } from '../dist/format.js';
import { fileBlocks, READ_SIZE, readBlock } from './import.js';
import { cellValue, project, projectRow } from './projection.js';

import { bits, has, set, findDuplicates } from './duplicates.js';

const cache = new WeakMap();
async function loadRows(table, block) {
  if (table.memory) return table.memory;
  const previous = cache.get(table);
  if (previous?.block === block) return previous.rows;
  const rows = await readBlock(table.file, block, table.delimiter, table.width);
  cache.set(table, { block, rows });
  return rows;
}

export async function originalCell(table, id, column) {
  const block = table.blocks.find((b) => b.first + b.length > id);
  const row = (await loadRows(table, block))[id - block.first];
  return cellValue(row, id, column, table.edits);
}

function describe(table, range, rows, dropped) {
  const { options, edits } = table;
  const { first } = range;
  if (!first) {
    const labels = rows[0].map((_, j) => cellValue(rows[0], 0, j, edits).slice(0, 500));
    table.labels = structuredClone(labels);
  }
  const { data, indices, protectedRows, protectedCount } = project(rows, options, {
    first,
    edits,
    skip: dropped ? (i) => has(dropped, i) : null,
  });
  const kept = data.length === rows.length ? null : bits(rows.length);
  const guarded = protectedCount ? bits(rows.length) : null;
  // One bit per nonnumeric column keeps block metadata small on very wide files.
  const textColumns = bits(options.columns.length);
  const report = [];
  for (let i = 0; i < data.length; i++) {
    const id = indices[i];
    if (kept) set(kept, id - first);
    if (!options.hasHeaders || id > 0) {
      for (let j = 0; j < options.columns.length; j++) {
        const value = data[i][j];
        if (value && !has(textColumns, j) && !/^%?\d[\d.,]*%?$/.test(value)) set(textColumns, j);
      }
    }
    if (!protectedRows.has(i)) continue;
    set(guarded, id - first);
    if (report.length >= 5) continue;
    for (let j = 0; j < data[i].length && report.length < 5; j++) {
      const value = data[i][j];
      if (needsFormulaGuard(value)) {
        report.push({
          id,
          column: options.columns[j],
          value: value.slice(0, 90) + (value.length > 90 ? '…' : ''),
        });
      }
    }
  }
  return {
    ...range,
    length: rows.length,
    count: data.length,
    kept,
    guarded,
    textColumns,
    protectedCount,
    guardRows: protectedRows.size,
    // A short slice can keep the entire decoded source block alive in V8.
    // Detach the few samples retained for incremental report updates.
    report: report.length ? structuredClone(report) : report,
  };
}

function finish(table) {
  const { blocks, options } = table;
  table.length = blocks.reduce((total, block) => total + block.length, 0);
  table.count = blocks.reduce((total, block) => total + block.count, 0);
  table.protectedCount = blocks.reduce((total, block) => total + block.protectedCount, 0);
  table.numeric = options.columns.map((_, j) => blocks.every((block) => !has(block.textColumns, j)));
  table.report = [];
  table.map = Array(Math.min(48, table.count)).fill(false);
  let offset = 0;
  for (const block of blocks) {
    if (table.report.length < 5) table.report.push(...block.report.slice(0, 5 - table.report.length));
    if (block.guarded) {
      let position = offset;
      for (let i = 0; i < block.length; i++) {
        if (block.kept && !has(block.kept, i)) continue;
        if (has(block.guarded, i)) table.map[Math.floor((position * table.map.length) / table.count)] = true;
        position++;
      }
    }
    offset += block.count;
  }
  return table;
}

export async function openTable({ file, delimiter = 'auto', data }, context = {}) {
  const table = { file, delimiter, edits: new Map(), blocks: [] };
  const input = data
    ? [{ rows: data, start: 0, end: 0, first: 0, delimiter: ',' }]
    : fileBlocks(file, delimiter, context);
  for await (const { rows, start, end, first, delimiter: detected } of input) {
    if (!first) {
      table.delimiter = detected;
      table.width = rows[0].length;
      table.options = {
        columns: rows[0].map((_, j) => j),
        masked: new Set(),
        unique: false,
        hasHeaders: rows.length > 1 || end < (file?.size ?? 0),
      };
      if (data || (file.size <= READ_SIZE && file.size === end)) table.memory = rows;
    }
    table.blocks.push(describe(table, { start, end, first }, rows));
  }
  return finish(table);
}

// Compute the new view separately so cancellation leaves the last valid view
// unchanged. A normal edit only revisits the block that contains the cell.
export async function reviseTable({ table: previous, options, change }, context = {}) {
  const table = { ...previous, blocks: [], options: options ?? previous.options };
  if (change) {
    const { id, column, value } = change;
    const row = new Map(table.edits.get(id));
    if (value === undefined) row.delete(column);
    else row.set(column, value);
    const edits = new Map(table.edits);
    if (row.size) edits.set(id, row);
    else edits.delete(id);
    table.edits = edits;
  }
  const duplicates =
    table.options.unique && !table.memory
      ? await findDuplicates(
          { ...table, blocks: previous.blocks },
          (block) => loadRows(previous, block),
          context,
        )
      : null;
  for (const [k, block] of previous.blocks.entries()) {
    context.signal?.throwIfAborted();
    const { first, start, end } = block;
    if (
      change &&
      !options &&
      !table.options.unique &&
      (change.id < first || change.id >= first + block.length)
    ) {
      table.blocks.push(block);
      continue;
    }
    const rows = await loadRows(previous, block);
    table.blocks.push(describe(table, { first, start, end }, rows, duplicates?.[k]));
    if (duplicates)
      context.progress?.(
        (2 * previous.length + first + rows.length) / 3,
        previous.length,
        'Tablo güncelleniyor',
      );
    else context.progress?.(end, table.file?.size);
  }
  return finish(table);
}

function included(block, i) {
  return !block.kept || has(block.kept, i);
}

// Precomputed guard flags make the protected-only filter instantaneous.
export function unsearched(table, onlyProtected = false) {
  let total = 0;
  const parts = table.blocks.map((block) => {
    const header = table.options.hasHeaders && !block.first;
    let count = onlyProtected ? block.guardRows : block.count;
    if (header && (!onlyProtected || has(block.guarded, 0))) count--;
    total += count;
    return { count, mask: onlyProtected ? block.guarded : null };
  });
  return { total, parts };
}

export async function searchTable({ table, query, onlyProtected }, context = {}) {
  const needle = query.toLocaleLowerCase('tr');
  if (!needle) return unsearched(table, onlyProtected);
  const parts = [];
  let total = 0;
  for (const block of table.blocks) {
    context.signal?.throwIfAborted();
    let count = 0,
      mask = null;
    if (block.count && (!onlyProtected || block.guarded)) {
      const rows = await loadRows(table, block);
      for (let i = 0; i < block.length; i++) {
        const id = block.first + i;
        if (
          (!id && table.options.hasHeaders) ||
          !included(block, i) ||
          (onlyProtected && !has(block.guarded, i))
        )
          continue;
        const projected = projectRow(rows[i], id, table.options, table.edits);
        // NUL is rejected in inputs and edits. Fold once per row and keep
        // matches from crossing column boundaries.
        if (!projected.join('\0').toLocaleLowerCase('tr').includes(needle)) continue;
        mask ??= bits(block.length);
        set(mask, i);
        count++;
      }
    }
    total += count;
    parts.push({ count, mask });
    context.progress?.(block.end, table.file?.size);
  }
  return { total, parts };
}

export async function readPage(table, filter, skip, limit) {
  const visible = [];
  for (const [k, part] of filter.parts.entries()) {
    if (skip >= part.count) {
      skip -= part.count;
      continue;
    }
    const block = table.blocks[k];
    const rows = await loadRows(table, block);
    for (let i = 0; i < block.length; i++) {
      const id = block.first + i;
      if ((!id && table.options.hasHeaders) || !included(block, i) || (part.mask && !has(part.mask, i)))
        continue;
      if (skip > 0) {
        skip--;
        continue;
      }
      visible.push({ id, values: projectRow(rows[i], id, table.options, table.edits) });
      if (visible.length === limit) return visible;
    }
  }
  return visible;
}

// The same serializer feeds previews, the clipboard, downloads and file writes.
// An empty range (all duplicate rows) must not contribute even a blank line.
function encodeBlock(table, block, rows, options) {
  if (!block.count) return '';
  const data = [];
  for (let i = 0; i < rows.length; i++) {
    if (included(block, i)) data.push(projectRow(rows[i], block.first + i, table.options, table.edits));
  }
  return formatCsv(data, { ...options, byteOrderMark: !block.first && (options.byteOrderMark ?? true) });
}

export function memoryCsv(table, options) {
  return encodeBlock(table, table.blocks[0], table.memory, options);
}

// Section boundaries are record boundaries, even for quoted multiline fields.
// This only limits the amount laid out in a <pre>, never what gets exported.
export function sections(table) {
  const ranges = [];
  let bytes = 0;
  for (const [i, block] of table.blocks.entries()) {
    if (!block.count) continue;
    if (!ranges.length || bytes >= READ_SIZE * 4) {
      ranges.push({ from: i, to: i + 1 });
      bytes = 0;
    }
    ranges.at(-1).to = i + 1;
    bytes += block.end - block.start;
  }
  return ranges;
}

export async function* csvChunks(
  table,
  options,
  { signal, progress, from = 0, to = table.blocks.length } = {},
) {
  for (let i = from; i < to; i++) {
    signal?.throwIfAborted();
    const block = table.blocks[i];
    if (block.count) {
      const rows = await loadRows(table, block);
      signal?.throwIfAborted();
      yield encodeBlock(table, block, rows, options);
    }
    progress?.(block.end, table.file?.size);
  }
  signal?.throwIfAborted();
}

function headerSize(table, first, options) {
  if (!table.options.hasHeaders) return 0;
  return formatCsv([projectRow(first, 0, table.options, table.edits)], options).length;
}

export async function sectionCsv(table, options, range) {
  const headerLength = range.from
    ? 0
    : headerSize(table, (await loadRows(table, table.blocks[0]))[0], options);
  const chunks = [];
  for await (const chunk of csvChunks(table, options, range)) chunks.push(chunk);
  return { csv: chunks.join(''), headerLength };
}

export function memorySection(table, options) {
  return { csv: memoryCsv(table, options), headerLength: headerSize(table, table.memory[0], options) };
}
