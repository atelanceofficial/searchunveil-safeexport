// Exercise byte offsets beyond the first file and masked search over a
// two-source virtual table. Only the current generated range is allocated.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { READ_SIZE } from '../studio/import.js';
import { mergeInput } from '../studio/merge.js';
import { openTable, reviseTable, pendingReview, matchingTable, searchTable } from '../studio/table.js';
import { writeCsv } from '../studio/compute.js';

const rows = 2 ** 19;
const width = 1024;
const filler = 'x'.repeat(width - Buffer.byteLength(' İzmir \tposta@example.test\t\r\n'));
function source(name, labels, row, delimiter) {
  const lines = new Blob([row.repeat(READ_SIZE / width + 1)]);
  const head = new Blob(['\ufeff', labels, '\r\n']);
  assert.equal(Buffer.byteLength(row), width);
  const file = {
    name,
    size: head.size + rows * width,
    slice(start, end) {
      assert.ok(end - start <= READ_SIZE + width);
      const prefix = start < head.size ? [head.slice(start, end)] : [];
      const offset = Math.max(0, start - head.size) % width;
      const size = end - Math.max(start, head.size);
      return new Blob([...prefix, lines.slice(offset, offset + size)]);
    },
  };
  return { file, delimiter };
}

const input = mergeInput([
  source('a.csv', 'İl;E-posta;Not', ' Ankara ;posta@example.test;' + filler + '\r\n', ';'),
  source('b.tsv', 'Not\tE-posta\tİl', filler + '\tposta@example.test\t İzmir \r\n', '\t'),
]);
const initial = await openTable(input);
assert.equal(initial.length, 1 + rows * 2);
assert.equal(initial.pendingCount, rows * 2);
assert.equal(pendingReview(initial).total, rows * 2);
const table = await reviseTable({ table: initial, options: { ...initial.options, personal: 1, trim: true } });
assert.equal(table.pendingCount, 0);
const selected = await searchTable({ table, query: 'izmir', column: 0, exact: true });
assert.equal(selected.total, rows);
const hash = createHash('sha256');
let bytes = 0;
await writeCsv(
  matchingTable(table, selected),
  {},
  {
    write(chunk) {
      hash.update(chunk);
      bytes += Buffer.byteLength(chunk);
    },
    close() {},
    abort() {
      assert.fail('Subset export failed');
    },
  },
);
const reference = createHash('sha256').update('\ufeffİl,E-posta,Not\r\n');
const group = Buffer.from(('İzmir,[GİZLİ],' + filler + '\r\n').repeat(1024));
for (let i = 0; i < rows; i += 1024) reference.update(group);
assert.equal(hash.digest('hex'), reference.digest('hex'));
console.log('Verified a two-file 1 GiB merge, masking and ' + bytes + ' filtered output bytes with SHA-256.');
