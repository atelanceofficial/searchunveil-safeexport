// Everything the interface asks the engine to do. The same list runs inside the worker and,
// for small files or browsers without workers, directly on the page.
import { exportChunks } from './formats/index.js';
import { Sha256, toHex, utf8 } from './hash.js';
import { answer, profileTable } from './profile.js';
import {
  countBits,
  createProjector,
  findRepeats,
  openTable,
  reviseTable,
  rowsAt,
  rowsById,
  rowsOfBlock,
  searchTable,
  sourceRow,
} from './table.js';

export const actions = {
  open: (args, run) => openTable(args, run),
  revise: (args, run) => reviseTable(args, run),
  search: (args, run) => searchTable(args, run),
  rows: ({ table, view, offset, limit }) => rowsAt(table, view, offset, limit),
  byId: ({ table, ids }) => rowsById(table, ids),
  source: ({ table, id }) => sourceRow(table, id),
  profile: ({ table }, run) => profileTable(table, run),
  answer: ({ table, ask }, run) => answer(table, ask, run),

  /** How many rows would go if repeats were removed, compared as they are now. */
  async repeats({ table }, run) {
    if (table.options.unique || table.options.uniqueBy) return 0;
    if (table.memory) {
      const projector = createProjector(table);
      const seen = new Set();
      let count = 0;
      const [block] = table.blocks;
      for (let i = Number(table.options.hasHeaders); i < block.length; i++) {
        const id = block.first + i;
        const values = projector.clean(table.memory[i], id);
        if (!projector.accepts(table.memory[i], id, values)) continue;
        const key = projector.identity(table.memory[i], id, values);
        if (seen.has(key)) count++;
        else seen.add(key);
      }
      return count;
    }
    const repeats = await findRepeats(table, (block) => rowsOfBlock(table, block), run);
    return repeats.reduce((sum, set) => sum + countBits(set), 0);
  },

  /** Hands the finished bytes to `run.write` and returns their fingerprint. `part` limits a CSV to some of its blocks. */
  async export({ table, format, options, part }, run) {
    const hash = new Sha256();
    let size = 0;
    for await (const chunk of exportChunks(table, format, options, { ...run, ...part })) {
      run.signal?.throwIfAborted();
      const bytes = typeof chunk === 'string' ? utf8(chunk) : chunk;
      if (!bytes.length) continue;
      hash.update(bytes);
      size += bytes.length;
      await run.write(bytes);
    }
    return { size, sha256: toHex(hash.digest()) };
  },
};
