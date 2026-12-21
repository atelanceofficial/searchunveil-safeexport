// A bounded-heap regression check for the scanner, the protection report,
// random access and the streaming writer. Repeating a single block in memory
// avoids allocating a giant fixture in the repository or on the test machine.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { READ_SIZE } from '../studio/import.js';
import { openTable, readPage, unsearched } from '../studio/table.js';
import { writeCsv } from '../studio/compute.js';

const prefix = '=FORMULA_PREFIX_TEST,İzmir,';
const line = prefix + 'x'.repeat(1024 - Buffer.byteLength(prefix) - 2) + '\r\n';
const size = 1024 ** 3;
const block = new Blob([line.repeat(Math.ceil(READ_SIZE / 1024) + 1)]);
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
const guard = unsearched(table, true);
const [last] = await readPage(table, guard, guard.total - 1, 1);
assert.equal(last.id, table.length - 1);
assert.equal(last.values[0], '=FORMULA_PREFIX_TEST');

const checksum = createHash('sha256');
let bytes = 0,
  closed = false;
await writeCsv(
  table,
  {},
  {
    write(part) {
      bytes += Buffer.byteLength(part);
      checksum.update(part);
    },
    close() {
      closed = true;
    },
    abort() {
      assert.fail('Write aborted');
    },
  },
);
assert.ok(closed);
assert.equal(bytes, size + 3 + table.length);
const expected = createHash('sha256').update('\ufeff');
const group = Buffer.from(("'" + line).repeat(1024));
for (let i = 0; i < table.length; i += 1024) expected.update(group);
assert.equal(checksum.digest('hex'), expected.digest('hex'));
console.log('Verified a 1 GiB input and ' + bytes + ' output bytes with SHA-256.');
