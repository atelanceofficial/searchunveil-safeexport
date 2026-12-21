import { formatCsv, needsFormulaGuard } from '../dist/format.js';
import { fileBlocks, READ_SIZE, readBlock } from './import.js';
import { mergeBlocks, readMergedBlock } from './merge.js';
import { inspection, collectInspection, openingPreview } from './inspection.js';
import { cellValue, visitRows, projectRow } from './projection.js';

import { bits, has, set, findDuplicates } from './duplicates.js';

const cache = new WeakMap();
async function loadRows(table, block) {
  if (table.memory) return table.memory;
  const previous = cache.get(table);
  if (previous?.block === block) return previous.rows;
  const rows = table.sources
    ? await readMergedBlock(table, block)
    : await readBlock(table.file, block, table.delimiter, table.width);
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
  const audit = inspection();
  const kept = options.unique || options.dropEmpty ? bits(rows.length) : null;
  let guarded = null,
    sensitive = null,
    count = 0,
    protectedCount = 0,
    pendingCount = 0,
    guardRows = 0,
    reviewRows = 0;
  const textColumns = bits(options.columns.length);
  const report = [];
  visitRows(
    rows,
    options,
    {
      audit,
      first,
      edits,
      skip: dropped ? (i) => has(dropped, i) : null,
    },
    (row, id, pending) => {
      count++;
      const local = id - first;
      if (kept) set(kept, local);
      if (pending) {
        set((sensitive ??= bits(rows.length)), local);
        reviewRows++;
        pendingCount += pending;
      }
      const numeric = !options.hasHeaders || id > 0;
      let protectedRow = false;
      for (let j = 0; j < row.length; j++) {
        const value = row[j];
        if (!value) continue;
        if (numeric && !has(textColumns, j) && !/^%?\d[\d.,]*%?$/.test(value)) set(textColumns, j);
        if (!needsFormulaGuard(value)) continue;
        protectedCount++;
        protectedRow = true;
        if (report.length < 5)
          report.push({
            id,
            column: options.columns[j],
            value: value.slice(0, 90) + (value.length > 90 ? '…' : ''),
          });
      }
      if (protectedRow) {
        set((guarded ??= bits(rows.length)), local);
        guardRows++;
      }
    },
  );
  return {
    ...range,
    audit,
    length: rows.length,
    count,
    kept: count === rows.length ? null : kept,
    guarded,
    textColumns,
    protectedCount,
    guardRows,
    sensitive,
    pendingCount,
    reviewRows,
    // A short slice can keep the entire decoded source block alive in V8.
    // Detach the few samples retained for incremental report updates.
    report: report.length ? structuredClone(report) : report,
  };
}

function finish(table) {
  const { blocks, options } = table;
  table.length = blocks.reduce((total, block) => total + block.length, 0);
  table.count = blocks.reduce((total, block) => total + block.count, 0);
  if (!table.count)
    throw new Error('Bu seçimle tabloda hiç kayıt kalmıyor. Temizleme ayarlarını kontrol edin.');
  table.firstOutput = blocks.find((block) => block.count).first;
  table.audit = collectInspection(blocks);
  table.pendingCount = blocks.reduce((total, block) => total + block.pendingCount, 0);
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

export async function openTable({ file, delimiter = 'auto', data, sources, addSource }, context = {}) {
  const table = { file, delimiter, edits: new Map(), blocks: [] };
  if (sources) table.sources = sources.map((part) => ({ ...part }));
  const input = sources
    ? mergeBlocks(table, addSource, context)
    : data
      ? [{ rows: data, start: 0, end: 0, first: 0, delimiter: ',' }]
      : fileBlocks(file, delimiter, context);
  for await (const { rows, start, end, first, source, delimiter: detected } of input) {
    if (!first) {
      table.delimiter = detected;
      table.width = rows[0].length;
      table.options = {
        columns: rows[0].map((_, j) => j),
        masked: new Set(),
        unique: false,
        personal: 0,
        trim: false,
        dropEmpty: false,
        hasHeaders: !!sources || (detected !== 'lines' && (rows.length > 1 || end < (file?.size ?? 0))),
      };
      if (data || (!sources && file.size <= READ_SIZE && file.size === end)) table.memory = rows;
      if (file && end < file.size) context.preview?.(openingPreview(rows));
    }
    table.blocks.push(describe(table, { start, end, first, source }, rows));
  }
  context.signal?.throwIfAborted();
  return finish(table);
}

// Compute the new view separately so cancellation leaves the last valid view
// unchanged. A normal edit only revisits the block that contains the cell.
export async function reviseTable({ table: previous, options, change }, context = {}) {
  const table = { ...previous, blocks: [], options: options ?? previous.options };
  if (table.sources && !table.options.hasHeaders)
    throw new Error('Birleştirilmiş dosyalarda başlık satırı gereklidir.');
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
    const { first, start, end, source } = block;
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
    table.blocks.push(describe(table, { first, start, end, source }, rows, duplicates?.[k]));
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

// Review uses output membership. Dropped duplicates, whole-column masks and
// cells already redacted by another matching rule must not resurface here.
export function pendingReview(table) {
  const parts = table.blocks.map((block) => ({ count: block.reviewRows, mask: block.sensitive }));
  return { parts, total: parts.reduce((sum, part) => sum + part.count, 0) };
}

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

export async function searchTable(
  { table, query, onlyProtected, onlySensitive, column = null, exact = false },
  context = {},
) {
  const needle = query.toLocaleLowerCase('tr');
  const selection = onlySensitive ? pendingReview(table) : unsearched(table, onlyProtected);
  if (!needle) return selection;
  const field = column === null ? -1 : table.options.columns.indexOf(column);
  if (column !== null && field === -1) throw new Error('Aranan sütun artık seçili değil.');
  const matches = (value) => {
    const folded = value.toLocaleLowerCase('tr');
    return exact ? folded === needle : folded.includes(needle);
  };
  const parts = [];
  let total = 0;
  for (const [k, block] of table.blocks.entries()) {
    context.signal?.throwIfAborted();
    let count = 0,
      mask = null;
    const part = selection.parts[k];
    if (part.count) {
      const rows = await loadRows(table, block);
      for (let i = 0; i < block.length; i++) {
        const id = block.first + i;
        if ((!id && table.options.hasHeaders) || !included(block, i) || (part.mask && !has(part.mask, i)))
          continue;
        const projected = projectRow(rows[i], id, table.options, table.edits);
        // NUL is rejected in inputs and edits. Fold once per row and keep
        // matches from crossing column boundaries.
        if (
          field >= 0
            ? !matches(projected[field])
            : exact
              ? !projected.some(matches)
              : !matches(projected.join('\0'))
        )
          continue;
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

// An explicit export of the current search. Keep the header exactly once,
// including when all matching rows occur in later blocks. A stale or empty
// selection must never fall back to exporting all data.
export function matchingTable(table, filter) {
  if (!filter?.total || filter.parts.length !== table.blocks.length)
    throw new Error('İndirilecek arama sonucu yok.');
  const blocks = [];
  for (const [k, part] of filter.parts.entries()) {
    const block = table.blocks[k];
    const header = !block.first && table.options.hasHeaders;
    const count = part.count + Number(header);
    if (!count) continue;
    if (part.count && !part.mask) throw new Error('Sonuçları indirmek için önce filtre uygulayın.');
    let kept = part.mask;
    if (header) {
      kept = part.count ? part.mask.slice() : bits(block.length);
      set(kept, 0);
    }
    blocks.push({ ...block, kept, count });
  }
  return {
    ...table,
    blocks,
    firstOutput: blocks[0].first,
    count: filter.total + Number(table.options.hasHeaders),
  };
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
      const meta = table.options.personal ? { locked: new Set() } : undefined;
      const item = { id, values: projectRow(rows[i], id, table.options, table.edits, meta) };
      const locked = meta?.locked;
      if (locked?.size) item.locked = locked;
      visible.push(item);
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
  return formatCsv(data, {
    ...options,
    byteOrderMark: block.first === table.firstOutput && (options.byteOrderMark ?? true),
  });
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
