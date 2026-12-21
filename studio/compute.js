import { READ_SIZE } from './import.js';
import { openTable, reviseTable, searchTable, csvChunks } from './table.js';

export async function run(action, args, context) {
  switch (action) {
    case 'open':
      return openTable(args, context);
    case 'revise':
      return reviseTable(args, context);
    case 'search':
      return searchTable(args, context);
    case 'export':
      for await (const chunk of csvChunks(args.table, args.options, context)) await context.consume(chunk);
      return;
    default:
      throw new Error('Bilinmeyen işlem.');
  }
}

// One worker per scan. The original File stays in its own browsing context.
// In particular, a worker with an opaque origin cannot always read a local
// file URL in WebKit. Only transfer the current byte range, in either direction.
export async function compute(action, args, context = {}) {
  const { signal, progress, consume } = context;
  signal?.throwIfAborted();
  const file = args.file ?? args.table?.file;
  const local = () => run(action, args, context);
  if (!file || file.size <= READ_SIZE || !globalThis.Worker) return local();
  let url, worker;
  try {
    if (typeof OFFLINE !== 'undefined' && OFFLINE) {
      url = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' }));
      worker = new Worker(url);
    } else {
      worker = new Worker(new URL('./worker.js', document.baseURI), { type: 'module' });
    }
  } catch {
    if (url) URL.revokeObjectURL(url);
    return local();
  }
  let abort;
  try {
    const payload = args.table ? { ...args, table: { ...args.table, file: null } } : { ...args, file: null };
    return await new Promise((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal?.addEventListener('abort', abort, { once: true });
      let started = false;
      worker.onmessage = async ({ data }) => {
        started = true;
        try {
          signal?.throwIfAborted();
          if (data.read) {
            const bytes = await file.slice(...data.read).arrayBuffer();
            signal?.throwIfAborted();
            worker.postMessage(bytes, [bytes]);
          } else if (data.chunk) {
            await consume(data.chunk);
            worker.postMessage(null);
          } else if (data.progress) {
            progress?.(...data.progress);
          } else if (data.preview) {
            context.preview?.(data.preview);
          } else if (data.error) {
            reject(Object.assign(new Error(data.error), { name: data.name || 'Error' }));
          } else {
            if (data.result?.blocks) data.result.file = file;
            resolve(data.result);
          }
        } catch (error) {
          reject(error);
        }
      };
      worker.onmessageerror = () => reject(new Error('Dosya parçası aktarılamadı.'));
      worker.onerror = (event) => {
        // Some sandboxes forbid workers. Fall back only before the first
        // request so a failed write can never append a duplicate prefix.
        event.preventDefault();
        worker.terminate();
        if (started) reject(new Error('İşlem kesildi. Kullanılabilir belleği kontrol edin.'));
        else resolve(local());
      };
      worker.postMessage({ action, args: payload, size: file.size });
    });
  } finally {
    signal?.removeEventListener('abort', abort);
    worker.terminate();
    if (url) URL.revokeObjectURL(url);
  }
}

// Blob parts can be backed by the browser's storage. Never join the entire
// file into a JS string when creating a regular download.
export async function exportBlob(table, options, context, type = 'text/csv;charset=utf-8') {
  const parts = [];
  await compute(
    'export',
    { table, options },
    { ...context, consume: (chunk) => parts.push(new Blob([chunk])) },
  );
  return new Blob(parts, { type });
}

// FileSystemWritableFileStream holds a temporary file until close(). Respect
// backpressure and discard any unfinished write on error or cancellation.
export async function writeCsv(table, options, stream, context = {}) {
  try {
    await compute('export', { table, options }, { ...context, consume: (chunk) => stream.write(chunk) });
    context.signal?.throwIfAborted();
    context.beforeClose?.();
    await stream.close();
  } catch (error) {
    try {
      await stream.abort();
    } catch {
      /* May already have been closed by a failed write. */
    }
    throw error;
  }
}
