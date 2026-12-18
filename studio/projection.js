import { needsFormulaGuard } from '../dist/format.js';

export function cellValue(row, id, column, edits) {
  return edits?.get(id)?.get(column) ?? row[column];
}

// Search, risk reporting, the table and CSV output all use this projection.
// A masked column is never passed to formatting or to the search index as-is.
export function projectRow(row, id, { columns, masked, hasHeaders }, edits) {
  const header = hasHeaders && id === 0;
  const changes = edits?.get(id);
  return columns.map((j) => {
    const value = changes?.get(j) ?? row[j];
    return !header && masked.has(j) && value ? '[GİZLİ]' : value;
  });
}

// A complete projection is materialized for at most one read window at a time.
// For large inputs the caller supplies the exact duplicate mask for this window.
export function project(rows, options, { first = 0, edits, skip } = {}) {
  const seen = options.unique && !skip ? new Set() : null;
  const data = [];
  const indices = [];
  const protectedRows = new Set();
  let protectedCount = 0;
  for (let i = 0; i < rows.length; i++) {
    if (skip?.(i)) continue;
    const id = i + first;
    const row = projectRow(rows[i], id, options, edits);
    if (seen && !(options.hasHeaders && !id)) {
      const key = JSON.stringify(row);
      if (seen.has(key)) continue;
      seen.add(key);
    }
    for (const value of row) {
      if (needsFormulaGuard(value)) {
        protectedRows.add(data.length);
        protectedCount++;
      }
    }
    indices.push(id);
    data.push(row);
  }
  return { data, indices, protectedRows, protectedCount };
}
