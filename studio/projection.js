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
  const values = columns.map((j) => {
    const value = changes?.get(j) ?? row[j];
    if (header || !value) return value;
    const clean = audit || trim || dropEmpty ? value.trim() : value;
    if (clean) blank = false;
    if (masked.has(j)) return MASK;
    if (audit && clean !== value) audit.spaces++;
    if (audit || personal) {
      const kinds = sensitiveKinds(value);
      if (audit && kinds) recordHit(audit, kinds, j);
      if (personal & kinds) {
        meta?.locked?.add(j);
        return MASK;
      }
      if (audit && kinds) meta.pending++;
    }
    return trim ? clean : value;
  });
  if (audit && blank) audit.blank++;
  return dropEmpty && blank ? null : values;
}

// A complete projection is materialized for at most one read window at a time.
// For large inputs the caller supplies the exact duplicate mask for this window.
export function project(rows, options, { first = 0, edits, skip, audit } = {}) {
  const seen = options.unique && !skip ? new Set() : null;
  const data = [];
  const indices = [];
  const protectedRows = new Set();
  const reviewRows = new Set();
  const meta = audit && { audit, pending: 0 };
  let pendingCount = 0;
  let protectedCount = 0;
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
    if (meta?.pending) {
      reviewRows.add(data.length);
      pendingCount += meta.pending;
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
  return { data, indices, protectedRows, protectedCount, reviewRows, pendingCount };
}
