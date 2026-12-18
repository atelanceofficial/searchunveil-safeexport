import { needsFormulaGuard } from '../dist/format.js';

// Keep the source intact. Search, risk reporting and serialization all see the
// same projection, so hidden values cannot reappear in a secondary view.
export function project(rows, { columns, masked, hasHeaders, unique }) {
  const data = [];
  const indices = [];
  const protectedRows = new Set();
  const seen = new Set();
  let protectedCount = 0;
  for (let i = 0; i < rows.length; i++) {
    const header = hasHeaders && i === 0;
    const row = columns.map((j) => (!header && masked.has(j) && rows[i][j] ? '[GİZLİ]' : rows[i][j]));
    if (unique && !header) {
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
    indices.push(i);
    data.push(row);
  }
  return { data, indices, protectedRows, protectedCount };
}
