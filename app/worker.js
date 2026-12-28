// The engine, off the main thread. File contents arrive as the byte ranges it asks for, because a page
// opened from disk may not hand its files to a worker directly.
import { actions } from './engine/actions.js';

const jobs = new Map();
const reads = new Map();
const kept = new Map();
const KEEP = 8;
/** Finished chunks that may be under way before the writer has to catch up. */
const AHEAD = 3;
let serial = 0;

/** Tables and views are large; the page refers to those it has already sent or received by id. */
function keep(value) {
  if (!value?.uid) return value;
  kept.delete(value.uid);
  kept.set(value.uid, value);
  if (kept.size > KEEP) kept.delete(kept.keys().next().value);
  return value;
}

/** One edited cell changes one block out of thousands. The page has the others and puts them back. */
const withoutShared = (table, before) => ({
  ...table,
  blocks: table.blocks.map((block, i) => (block === before.blocks[i] ? null : block)),
});

/** Reads are never cancelled: a block that one action asked for may be awaited by another one as well. */
const serve = (id, size) => ({
  size,
  slice: (start, end) => ({
    arrayBuffer: () =>
      new Promise((resolve, reject) => {
        const read = ++serial;
        reads.set(read, { resolve, reject });
        postMessage({ id, read, start, end });
      }),
  }),
});

function createRun(job) {
  const { id } = job;
  let last = 0;
  return {
    signal: job.controller.signal,
    progress(...progress) {
      const now = performance.now();
      if (now - last < 40 && progress[0] < progress[1]) return;
      last = now;
      postMessage({ id, progress });
    },
    preview: (preview) => postMessage({ id, preview }),
    async write(bytes) {
      const whole = bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice();
      postMessage({ id, chunk: whole }, [whole.buffer]);
      // Let a slow disk keep up instead of filling the memory.
      if (++job.unwritten > AHEAD) await new Promise((resolve) => (job.wake = resolve));
    },
  };
}

async function start({ id, action, args, size }) {
  const job = { id, controller: new AbortController(), unwritten: 0, wake: null };
  jobs.set(id, job);
  try {
    for (const name of ['table', 'view']) {
      const value = args[name];
      if (value?.ref && !kept.has(value.ref)) {
        postMessage({ id, missing: true });
        return;
      }
      if (value) args[name] = keep(value.ref ? kept.get(value.ref) : value);
    }
    const file = serve(id, size);
    if (args.table) args.table = { ...args.table, file };
    else args.file = file;
    const result = await actions[action](args, createRun(job));
    if (result?.blocks) result.file = null;
    keep(result);
    postMessage({ id, result: result?.blocks && args.table ? withoutShared(result, args.table) : result });
  } catch (error) {
    postMessage({ id, error: { name: error?.name ?? 'Error', message: String(error?.message ?? error) } });
  } finally {
    jobs.delete(id);
  }
}

self.onmessage = ({ data }) => {
  if (data.action) {
    start(data);
    return;
  }
  if (data.read) {
    const { resolve, reject } = reads.get(data.read);
    reads.delete(data.read);
    if (data.failed) reject(Object.assign(new Error(data.failed.message), { name: data.failed.name }));
    else resolve(data.buffer);
    return;
  }
  const job = jobs.get(data.id);
  if (!job) return;
  if (data.abort) job.controller.abort();
  else job.unwritten--;
  job.wake?.();
};
// The page learns about it through the error event and can start again.
self.onmessageerror = () => {
  throw new Error('Unreadable message');
};
postMessage({ ready: true });
