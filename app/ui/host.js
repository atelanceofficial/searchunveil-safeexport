// Runs engine actions on the page for small tables and in a worker for large ones.
import { actions } from '../engine/actions.js';
import { CHUNK } from '../engine/csv.js';
import { forgetBlocks } from '../engine/table.js';

const FAILED = 'İşlem tamamlanamadı. Cihazın kullanılabilir belleği yetmemiş olabilir.';
const UNREADABLE = 'Kaynak dosya artık okunamıyor. Taşınmış ya da değiştirilmiş olabilir.';
/** How long a stopped action may keep its worker busy before the worker is replaced. */
const PATIENCE = 400;
/** Rejection of actions whose worker never started; they can run on the page instead. */
const NO_WORKER = Symbol('no worker');

const stopped = () => new DOMException('Durduruldu', 'AbortError');
const fileOf = (args) => args.table?.file ?? args.file;

/** Lets the browser paint before work starts on the page itself. */
const breathe = () => new Promise((resolve) => setTimeout(resolve));

async function read(file, start, end) {
  try {
    return await file.slice(start, end).arrayBuffer();
  } catch {
    throw Object.assign(new Error(UNREADABLE), { name: 'NotReadableError' });
  }
}

function createWorker(source) {
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  try {
    return new Worker(url);
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
}

/** One thread. Its jobs stay listed until the worker is done with them, which may be later than their promise. */
function connect(source) {
  const jobs = new Map();
  const known = new Set();
  let worker = null;
  let ready = false;
  let serial = 0;

  function drop() {
    if (!worker) return;
    // Messages already on their way would be taken for those of the next worker.
    worker.onmessage = worker.onmessageerror = worker.onerror = null;
    worker.terminate();
    worker = null;
    known.clear();
  }

  function crash() {
    drop();
    const error = ready ? new Error(FAILED) : NO_WORKER;
    for (const { reject } of jobs.values()) reject(error);
    jobs.clear();
  }

  function thread() {
    if (worker) return worker;
    try {
      worker = createWorker(source);
    } catch {
      throw NO_WORKER;
    }
    worker.onmessage = receive;
    worker.onmessageerror = crash;
    worker.onerror = (event) => {
      event.preventDefault();
      crash();
    };
    return worker;
  }

  function send(job, whole = false) {
    const target = thread();
    const { file: _, ...own } = job.args;
    for (const name of ['table', 'view']) {
      const value = own[name];
      if (!value) continue;
      if (!whole && known.has(value.uid)) own[name] = { ref: value.uid };
      else if (value.file) own[name] = { ...value, file: null };
    }
    target.postMessage({ id: job.id, action: job.action, args: own, size: job.file.size });
    for (const name of ['table', 'view']) if (own[name]?.uid) known.add(own[name].uid);
  }

  async function reply(job, { id, read: number, start, end }) {
    const target = worker;
    try {
      const buffer = await read(job.file, start, end);
      target.postMessage({ id, read: number, buffer }, [buffer]);
    } catch ({ name, message }) {
      target.postMessage({ id, read: number, failed: { name, message } });
    }
  }

  /** Chunks are written one after the other; the worker hears about each so that it cannot run ahead. */
  async function write(job, chunk) {
    const target = worker;
    if (job.over()) return;
    try {
      await job.run.write(chunk);
      target.postMessage({ id: job.id, ack: true });
    } catch (error) {
      job.reject(error);
      target.postMessage({ id: job.id, abort: true });
    }
  }

  function receive({ data }) {
    if (data.ready) {
      ready = true;
      return;
    }
    const job = jobs.get(data.id);
    if (!job) return;
    job.heard = true;
    if (data.read) reply(job, data);
    else if (data.progress) job.run.progress?.(...data.progress);
    else if (data.preview) job.run.preview?.(data.preview);
    else if (data.chunk) job.writes = job.writes.then(() => write(job, data.chunk));
    else if (data.missing) {
      known.clear();
      if (job.over()) jobs.delete(job.id);
      else send(job, true);
    } else {
      jobs.delete(job.id);
      if (data.error) job.reject(Object.assign(new Error(data.error.message), { name: data.error.name }));
      else job.writes.then(() => job.resolve(data.result));
    }
  }

  /** Sorting and the like cannot be interrupted. Nobody should have to wait for a result that nobody wants. */
  function replaceIfStuck(id) {
    if (!jobs.has(id)) return;
    const waiting = [...jobs.values()].filter((job) => !job.over());
    if (waiting.some((job) => job.heard)) return;
    drop();
    jobs.clear();
    for (const job of waiting) {
      jobs.set(job.id, job);
      send(job);
    }
  }

  return {
    run(action, args, run) {
      const id = ++serial;
      const file = fileOf(args);
      return new Promise((resolve, reject) => {
        let over = false;
        const settle = (finish) => (value) => {
          over = true;
          finish(value);
        };
        const job = {
          id,
          action,
          args,
          file,
          run,
          writes: Promise.resolve(),
          heard: false,
          over: () => over,
          resolve: settle((result) => {
            if (result?.uid) known.add(result.uid);
            if (result?.blocks) {
              result.file = file;
              // Null stands for a block that the table had before, see worker.js.
              result.blocks = result.blocks.map((block, i) => block ?? args.table.blocks[i]);
            }
            resolve(result);
          }),
          reject: settle(reject),
        };
        send(job);
        jobs.set(id, job);
        run.signal.addEventListener('abort', () => {
          if (over) return;
          job.reject(run.signal.reason);
          worker?.postMessage({ id, abort: true });
          setTimeout(replaceIfStuck, PATIENCE, id);
        });
      });
    },
    close() {
      drop();
      jobs.clear();
    },
  };
}

/** `source` is the text of the worker script. Without one, or where workers are refused, everything runs here. */
export function createHost(source) {
  const threads = { front: null, back: null };
  const running = new Set();
  let supported = typeof Worker === 'function' && !!source;
  let life = {};

  async function onPage(action, args, run) {
    const own = life;
    const file = fileOf(args);
    if (!file || args.table?.memory) return actions[action](args, run);
    const served = { size: file.size, slice: (start, end) => ({ arrayBuffer: () => read(file, start, end) }) };
    await breathe();
    try {
      const result = await actions[action](
        args.table ? { ...args, table: { ...args.table, file: served } } : { ...args, file: served },
        run,
      );
      if (result?.blocks) result.file = file;
      return result;
    } finally {
      if (own !== life) forgetBlocks();
    }
  }

  async function carryOut(action, args, run) {
    // Long background work gets a thread of its own so that scrolling never waits for it.
    const name = run.background ? 'back' : 'front';
    const large = !args.data && !args.table?.memory && fileOf(args)?.size > CHUNK;
    if (large && supported)
      try {
        return await (threads[name] ??= connect(source)).run(action, args, run);
      } catch (error) {
        if (error !== NO_WORKER) throw error;
        supported = false;
      }
    run.signal.throwIfAborted();
    return onPage(action, args, run);
  }

  return {
    /**
     * `run` may give `signal`, `progress(done, total, note)`, `preview(first cells)`, `write(bytes)` for exports and
     * `background`. A stopped action rejects at once and calls nothing afterwards.
     */
    async run(action, args, { signal, background, ...calls } = {}) {
      signal?.throwIfAborted();
      const controller = new AbortController();
      const own = { signal: controller.signal, background };
      for (const [name, call] of Object.entries(calls))
        if (typeof call === 'function')
          own[name] = (...given) => (controller.signal.aborted ? undefined : call(...given));
      const abort = () => controller.abort(signal.reason);
      signal?.addEventListener('abort', abort);
      running.add(controller);
      try {
        return await new Promise((resolve, reject) => {
          own.signal.addEventListener('abort', () => reject(own.signal.reason));
          carryOut(action, args, own).then(resolve, reject);
        });
      } finally {
        running.delete(controller);
        signal?.removeEventListener('abort', abort);
      }
    },
    /** Stops everything and drops all that the engine still remembers about the data. */
    forget() {
      for (const controller of running) controller.abort(stopped());
      threads.front?.close();
      threads.back?.close();
      threads.front = threads.back = null;
      life = {};
      forgetBlocks();
    },
  };
}
