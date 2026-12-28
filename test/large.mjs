// A 1 GiB file with a small heap: reading, the guard report, reading at the far end, and writing without holding the file.
// One block is repeated instead of storing such a file.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { actions } from '../app/engine/actions.js';
import { CHUNK } from '../app/engine/csv.js';
import { openTable, rowsAt, wholeView } from '../app/engine/table.js';

const prefix = '=FORMULA_PREFIX_TEST,İzmir,';
const line = prefix + 'x'.repeat(1024 - Buffer.byteLength(prefix) - 2) + '\r\n';
const size = 1024 ** 3;
const block = new Blob([line.repeat(Math.ceil(CHUNK / 1024) + 1)]);
const file = {
  size,
  slice(start, end) {
    const offset = start % 1024;
    const amount = Math.min(end, size) - start;
    assert.ok(amount > 0 && offset + amount <= block.size);
    return block.slice(offset, offset + amount);
  },
};

const table = await openTable({ file });
assert.equal(table.length, size / 1024);
assert.equal(table.protectedCount, table.length);
const guarded = wholeView(table, { onlyGuarded: true });
const [last] = await rowsAt(table, guarded, guarded.total - 1, 1);
assert.equal(last.id, table.length - 1);
assert.equal(last.values[0], '=FORMULA_PREFIX_TEST');

const checksum = createHash('sha256');
let bytes = 0;
const result = await actions.export(
  { table, format: 'csv', options: {} },
  {
    write(part) {
      bytes += part.length;
      checksum.update(part);
    },
  },
);
const expected = createHash('sha256').update('\ufeff');
const group = Buffer.from(("'" + line).repeat(1024));
for (let i = 0; i < table.length; i += 1024) expected.update(group);
const digest = expected.digest('hex');
assert.equal(bytes, size + 3 + table.length);
assert.equal(checksum.digest('hex'), digest);
assert.deepEqual(result, { size: bytes, sha256: digest }, 'the fingerprint shown to the person is the real one');
console.log('Checked a 1 GiB input and ' + bytes + ' output bytes with SHA-256.');
