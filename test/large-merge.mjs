// Two files of 512 MiB each, joined, masked, trimmed and searched with a small heap.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { actions } from '../app/engine/actions.js';
import { CHUNK } from '../app/engine/csv.js';
import { EMAIL } from '../app/engine/detect.js';
import { joinFiles } from '../app/engine/merge.js';
import { openTable, reviseTable, searchTable, subsetTable, wholeView } from '../app/engine/table.js';

const rows = 2 ** 19;
const width = 1024;
const filler = 'x'.repeat(width - Buffer.byteLength(' İzmir \tposta@example.test\t\r\n'));
function source(name, labels, row, delimiter) {
  const lines = new Blob([row.repeat(CHUNK / width + 1)]);
  const head = new Blob(['\ufeff', labels, '\r\n']);
  assert.equal(Buffer.byteLength(row), width);
  const file = {
    name,
    size: head.size + rows * width,
    slice(start, end) {
      assert.ok(end - start <= CHUNK + width);
      const front = start < head.size ? [head.slice(start, end)] : [];
      const offset = Math.max(0, start - head.size) % width;
      const size = end - Math.max(start, head.size);
      return new Blob([...front, lines.slice(offset, offset + size)]);
    },
  };
  return { file, delimiter };
}

const initial = await openTable(
  joinFiles([
    source('a.csv', 'İl;E-posta;Not', ' Ankara ;posta@example.test;' + filler + '\r\n', ';'),
    source('b.tsv', 'Not\tE-posta\tİl', filler + '\tposta@example.test\t İzmir \r\n', '\t'),
  ]),
);
assert.equal(initial.length, 1 + rows * 2);
assert.equal(initial.pendingCount, rows * 2);
assert.equal(wholeView(initial, { onlyOpen: true }).total, rows * 2);
const table = await reviseTable({ table: initial, options: { ...initial.options, personal: EMAIL, trim: true } });
assert.equal(table.pendingCount, 0);
const view = await searchTable({ table, query: 'izmir', column: 0, exact: true });
assert.equal(view.total, rows);
const hash = createHash('sha256');
const { size } = await actions.export(
  { table: subsetTable(table, view), format: 'csv', options: {} },
  { write: (part) => void hash.update(part) },
);
const reference = createHash('sha256').update('\ufeffİl,E-posta,Not\r\n');
const group = Buffer.from(('İzmir,[GİZLİ],' + filler + '\r\n').repeat(1024));
for (let i = 0; i < rows; i += 1024) reference.update(group);
assert.equal(hash.digest('hex'), reference.digest('hex'));
console.log('Checked a merge of two files with 1 GiB in total and ' + size + ' output bytes with SHA-256.');
