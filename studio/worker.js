import { run } from './compute.js';

// Each scan issues one I/O operation at a time. The reply supplies the next
// buffer or acknowledges a write, so a slow disk cannot build an output queue.
function request(message, transfer = []) {
  return new Promise((resolve) => {
    self.onmessage = (event) => resolve(event.data);
    self.postMessage(message, transfer);
  });
}

self.onmessage = async ({ data: { action, args, size } }) => {
  const file = {
    size,
    slice: (start, end) => ({ arrayBuffer: () => request({ read: [start, end] }) }),
  };
  if (args.table) args.table.file = file;
  else args.file = file;
  const encoder = new TextEncoder();
  function consume(value) {
    const chunk = encoder.encode(value);
    return request({ chunk }, [chunk.buffer]);
  }
  let last = -1;
  function progress(done, total, label) {
    const percent = Math.floor((100 * done) / total);
    if (last === percent) return;
    last = percent;
    self.postMessage({ progress: [done, total, label] });
  }
  try {
    const preview = (preview) => self.postMessage({ preview });
    const result = await run(action, args, { progress, consume, preview });
    if (result?.blocks) result.file = null;
    self.postMessage({ result });
  } catch (error) {
    self.postMessage({ error: error.message || 'Veri işlenemedi.', name: error.name });
  }
};
