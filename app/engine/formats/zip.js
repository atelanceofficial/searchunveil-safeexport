// Writes a ZIP archive as a stream. Entries are compressed while they are produced; only their sizes are remembered.

const MAX32 = 0xffffffff;
const MAX16 = 0xffff;
const PIECE = 262144;
const encoder = new TextEncoder();

// Slicing by eight: reads eight bytes per step, over three times faster than the classic byte loop.
const [T0, T1, T2, T3, T4, T5, T6, T7] = (() => {
  const tables = Array.from({ length: 8 }, () => new Int32Array(256));
  for (let byte = 0; byte < 256; byte++) {
    let rest = byte;
    for (let bit = 0; bit < 8; bit++) rest = rest & 1 ? (rest >>> 1) ^ 0xedb88320 : rest >>> 1;
    tables[0][byte] = rest;
  }
  for (let i = 1; i < 8; i++)
    for (let byte = 0; byte < 256; byte++) {
      const before = tables[i - 1][byte];
      tables[i][byte] = (before >>> 8) ^ tables[0][before & 255];
    }
  return tables;
})();

/** Checksum of `bytes`, continuing from the checksum of what came before them. */
export function crc32(bytes, before = 0) {
  let crc = ~before;
  let i = 0;
  for (const end = bytes.length - 7; i < end; i += 8) {
    crc ^= bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24);
    crc =
      T7[crc & 255] ^
      T6[(crc >>> 8) & 255] ^
      T5[(crc >>> 16) & 255] ^
      T4[crc >>> 24] ^
      T3[bytes[i + 4]] ^
      T2[bytes[i + 5]] ^
      T1[bytes[i + 6]] ^
      T0[bytes[i + 7]];
  }
  for (; i < bytes.length; i++) crc = (crc >>> 8) ^ T0[(crc ^ bytes[i]) & 255];
  return ~crc >>> 0;
}

/** Joins `[size, value]` pairs (little-endian, 2, 4 or 8 bytes) and ready bytes. */
function pack(...fields) {
  const lengths = fields.map((field) => (field instanceof Uint8Array ? field.length : field[0]));
  const out = new Uint8Array(lengths.reduce((sum, length) => sum + length, 0));
  const view = new DataView(out.buffer);
  let at = 0;
  for (const field of fields) {
    if (field instanceof Uint8Array) {
      out.set(field, at);
      at += field.length;
      continue;
    }
    const [size, value] = field;
    if (size === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value % 4294967296, true);
    if (size === 8) view.setUint32(at + 4, Math.floor(value / 4294967296), true);
    at += size;
  }
  return out;
}

const VERSION = 20;
const VERSION64 = 45;
// Sizes follow the data, names are UTF-8.
const FLAGS = 0x0808;
const DEFLATE = 8;
// Every entry carries the first date a ZIP can hold: the archive does not tell when it was made.
const NO_DATE = [4, 0x00210000];

/** A streamed entry has to announce wide sizes before they are known, hence the `large` promise of the caller. */
function localHeader({ name, large }) {
  const size = large ? MAX32 : 0;
  return pack(
    [4, 0x04034b50],
    [2, large ? VERSION64 : VERSION],
    [2, FLAGS],
    [2, DEFLATE],
    NO_DATE,
    [4, 0],
    [4, size],
    [4, size],
    [2, name.length],
    [2, large ? 20 : 0],
    name,
    ...(large ? [[2, 1], [2, 16], [8, 0], [8, 0]] : []),
  );
}

function descriptor({ large, crc, size, packed }) {
  const width = large || size > MAX32 || packed > MAX32 ? 8 : 4;
  return pack([4, 0x08074b50], [4, crc], [width, packed], [width, size]);
}

/** The extra field may only hold the values that did not fit; Excel rejects archives that repeat the others. */
function directoryHeader({ name, large, crc, size, packed, offset }, limit) {
  const wide = [size, packed, offset].filter((value) => value >= limit);
  const narrow = (value) => [4, value >= limit ? MAX32 : value];
  return pack(
    [4, 0x02014b50],
    [2, VERSION64],
    [2, large || wide.length ? VERSION64 : VERSION],
    [2, FLAGS],
    [2, DEFLATE],
    NO_DATE,
    [4, crc],
    narrow(packed),
    narrow(size),
    [2, name.length],
    [2, wide.length ? 4 + wide.length * 8 : 0],
    [2, 0],
    [2, 0],
    [2, 0],
    [4, 0],
    narrow(offset),
    name,
    ...(wide.length ? [[2, 1], [2, wide.length * 8], ...wide.map((value) => [8, value])] : []),
  );
}

function directoryEnd(count, start, size, limit) {
  const wide = count >= MAX16 || start >= limit || size >= limit;
  const end = pack(
    [4, 0x06054b50],
    [2, 0],
    [2, 0],
    [2, Math.min(count, MAX16)],
    [2, Math.min(count, MAX16)],
    [4, size >= limit ? MAX32 : size],
    [4, start >= limit ? MAX32 : start],
    [2, 0],
  );
  if (!wide) return end;
  return pack(
    [4, 0x06064b50],
    [8, 44],
    [2, VERSION64],
    [2, VERSION64],
    [4, 0],
    [4, 0],
    [8, count],
    [8, count],
    [8, size],
    [8, start],
    [4, 0x07064b50],
    [4, 0],
    [8, start + size],
    [4, 1],
    end,
  );
}

async function* once(value) {
  yield value;
}

/** Compresses one entry and notes its checksum and sizes in `record`. */
async function* deflate(data, record) {
  const source = typeof data === 'string' || data instanceof Uint8Array ? once(data) : data;
  const plain = new ReadableStream({
    async pull(controller) {
      const { value, done } = await source.next();
      if (done) {
        controller.close();
        return;
      }
      const bytes = typeof value === 'string' ? encoder.encode(value) : value;
      record.crc = crc32(bytes, record.crc);
      record.size += bytes.length;
      controller.enqueue(bytes);
    },
    cancel: () => source.return(),
  });
  const reader = plain.pipeThrough(new CompressionStream('deflate-raw')).getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      record.packed += value.length;
      yield value;
    }
  } finally {
    // Also reached when the reader of the archive stops early, so that the source is closed too.
    await reader.cancel().catch(() => {});
  }
}

async function* archive(entries, limit) {
  const records = [];
  let offset = 0;
  for await (const { name, data, large = false } of entries) {
    const record = { name: encoder.encode(name), large, offset, crc: 0, size: 0, packed: 0 };
    records.push(record);
    const header = localHeader(record);
    yield header;
    yield* deflate(data, record);
    const tail = descriptor(record);
    yield tail;
    offset += header.length + record.packed + tail.length;
  }
  let size = 0;
  for (const record of records) {
    const header = directoryHeader(record, limit);
    size += header.length;
    yield header;
  }
  yield directoryEnd(records.length, offset, size, limit);
}

/**
 * Streams an archive in pieces of a steady size. `entries` yields `{ name, data, large }`: `data` is text, bytes or an
 * async generator of them, `large` must be set when an entry may pass 4 GB. `limit` exists for tests: values from it
 * upwards are written as ZIP64.
 */
export async function* zipChunks(entries, { signal, limit = MAX32 } = {}) {
  let held = [];
  let size = 0;
  for await (const bytes of archive(entries, limit)) {
    signal?.throwIfAborted();
    held.push(bytes);
    size += bytes.length;
    if (size < PIECE) continue;
    yield pack(...held);
    held = [];
    size = 0;
  }
  yield pack(...held);
}
