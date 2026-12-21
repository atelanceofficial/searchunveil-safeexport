import { needsFormulaGuard } from '../dist/format.js';
import { MASK, recordHit, sensitiveKinds } from './inspection.js';

export function cellValue(row, id, column, edits) {
  return edits?.get(id)?.get(column) ?? row[column];
}

// Search, risk reporting, the table and CSV output all use this projection.
// A masked column is never passed to formatting or to the search index as-is.
export function projectRow(row, id, options, edits, meta) {
  const { columns, masked, hasHeaders, trim, dropEmpty, personal } = options;
  const audit = meta?.audit;
  const header = hasHeaders && id === 0;
  const changes = edits?.get(id);
  let blank = !header;
  const values = new Array(columns.length);
  for (let i = 0; i < columns.length; i++) {
    const j = columns[i];
    const value = changes?.get(j) ?? row[j];
    if (header || !value) {
      values[i] = value;
      continue;
    }
    const clean = audit || trim || dropEmpty ? value.trim() : value;
    if (clean) blank = false;
    if (masked.size && masked.has(j)) {
      values[i] = MASK;
      continue;
    }
    if (audit && clean !== value) audit.spaces++;
    if (audit || personal) {
      const kinds = sensitiveKinds(value);
      if (audit && kinds) recordHit(audit, kinds, j);
      if (personal & kinds) {
        meta?.locked?.add(j);
        values[i] = MASK;
        continue;
      }
      if (audit && kinds) meta.pending++;
    }
    values[i] = trim ? clean : value;
  }
  if (audit && blank) audit.blank++;
  return dropEmpty && blank ? null : values;
}

// Visitors can accumulate block statistics without keeping every projected
// row, an index array and large row sets alive at the same time.
export function visitRows(rows, options, { first = 0, edits, skip, audit }, visit) {
  const seen = options.unique && !skip ? new Set() : null;
  const meta = audit && { audit, pending: 0 };
  for (let i = 0; i < rows.length; i++) {
    const id = i + first;
    // Count candidates before suppression, so a rule can always be turned
    // back off even if it removed or masked all of its own matches.
    if (meta) meta.pending = 0;
    const row = projectRow(rows[i], id, options, edits, meta);
    if (!row || skip?.(i)) continue;
    if (seen && !(options.hasHeaders && !id)) {
      const key = JSON.stringify(row);
      if (seen.has(key)) continue;
      seen.add(key);
    }
    visit(row, id, meta?.pending || 0);
  }
}

export function project(rows, options, config = {}) {
  const data = [];
  const indices = [];
  const protectedRows = new Set();
  const reviewRows = new Set();
  let pendingCount = 0;
  let protectedCount = 0;
  visitRows(rows, options, config, (row, id, pending) => {
    if (pending) {
      reviewRows.add(data.length);
      pendingCount += pending;
    }
    for (const value of row) {
      if (needsFormulaGuard(value)) {
        protectedRows.add(data.length);
        protectedCount++;
      }
    }
    indices.push(id);
    data.push(row);
  });
  return { data, indices, protectedRows, protectedCount, reviewRows, pendingCount };
}
