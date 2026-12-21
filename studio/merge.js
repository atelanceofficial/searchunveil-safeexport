import { fileBlocks, readBlock } from './import.js';

// A merge is a set of byte ranges, not a newly serialized copy. The same
// range reader serves local scans, worker requests, edits and later exports.
export function mergeInput(entries, addSource = false) {
  if (entries.length < 2) throw new Error('Birleştirmek için en az iki dosya seçin.');
  const files = entries.map(({ file }) => file);
  let size = 0;
  const sources = entries.map(({ file, delimiter }) => {
    const start = size;
    size += file.size;
    if (!Number.isSafeInteger(size)) throw new Error('Dosyaların toplam boyutu adreslenemiyor.');
    return { start, end: size, name: file.name, delimiter: delimiter || 'auto' };
  });
  const file = {
    size,
    slice(start, end) {
      // Reads are always confined to one input, including a giant single row.
      let lo = 0,
        hi = sources.length;
      while (lo < hi) {
        const middle = Math.floor((lo + hi) / 2);
        if (sources[middle].end <= start) lo = middle + 1;
        else hi = middle;
      }
      const part = sources[lo];
      if (!part || start < part.start || end > part.end)
        throw new RangeError('Okuma aralığı dosya sınırının dışında.');
      return files[lo].slice(start - part.start, end - part.start);
    },
  };
  return { file, sources, addSource };
}

// Exact, case-sensitive names avoid guessing about identifiers or locale.
// Trimming and Unicode normalization affect matching, never the actual labels.
export function headerKeys(header) {
  const keys = header.map((value) => value.trim().normalize('NFC'));
  if (keys.includes('')) throw new Error('Boş sütun başlığı var. Her sütuna bir ad verin.');
  if (new Set(keys).size !== keys.length) throw new Error('Yinelenen başlık var. Sütun adlarını ayrıştırın.');
  return keys;
}

export function headerOrder(reference, keys) {
  const index = new Map(keys.map((key, i) => [key, i]));
  const order = reference.map((key) => index.get(key));
  const missing = order.indexOf(undefined);
  if (missing !== -1) throw new Error('“' + reference[missing].slice(0, 60) + '” sütunu eksik.');
  if (keys.length > reference.length)
    throw new Error('İlk dosyada bulunmayan ' + (keys.length - reference.length) + ' sütun var.');
  return order.every((j, i) => j === i) ? null : order;
}

export async function probeSource(file, delimiter, signal) {
  // Only preview the first complete window. The merge revalidates every record.
  for await (const { rows, delimiter: detected } of fileBlocks(file, delimiter, { size: 8192, signal })) {
    return { keys: headerKeys(rows[0]), delimiter: detected };
  }
}

function sourceView(file, part) {
  return {
    size: part.end - part.start,
    slice: (start, end) => file.slice(part.start + start, part.start + end),
  };
}

function align(rows, part, skipHeader, first) {
  const offset = Number(skipHeader);
  if (offset) rows = rows.slice(1);
  if (!part.order && !part.trace) return rows;
  return rows.map((row, i) => {
    const values = part.order ? part.order.map((j) => row[j]) : row;
    if (part.trace) values.push(first + i ? part.name : part.trace);
    return values;
  });
}

export async function* mergeBlocks(table, addSource, context) {
  const { file, sources } = table;
  let first = 0,
    reference,
    trace;
  for (const [source, part] of sources.entries()) {
    context.signal?.throwIfAborted();
    const progress = (n) =>
      context.progress?.(part.start + n, file.size, source + 1 + ' / ' + sources.length + ' dosya');
    const input = sourceView(file, part);
    part.count = 0;
    try {
      for await (const block of fileBlocks(input, part.delimiter, { ...context, progress })) {
        if (!block.first) {
          const keys = headerKeys(block.rows[0]);
          if (!source) {
            reference = keys;
            if (addSource) {
              const taken = new Set(keys);
              trace = 'Kaynak dosya';
              for (let suffix = 2; taken.has(trace); suffix++) trace = 'Kaynak dosya ' + suffix;
            }
          }
          part.trace = trace;
          part.width = keys.length;
          part.delimiter = block.delimiter;
          part.order = headerOrder(reference, keys);
        }
        const skip = source > 0 && !block.first;
        const rows = align(block.rows, part, skip, first);
        if (!rows.length) continue;
        part.count += rows.length - Number(!first);
        yield {
          rows,
          source,
          first,
          start: part.start + block.start,
          end: part.start + block.end,
          delimiter: part.delimiter,
        };
        first += rows.length;
      }
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      throw new Error(part.name + ' — ' + error.message);
    }
  }
}

export async function readMergedBlock(table, block) {
  const part = table.sources[block.source];
  const start = block.start - part.start;
  const skip = block.source > 0 && start === 0;
  const range = { start, end: block.end - part.start, first: 0, length: block.length + Number(skip) };
  const rows = await readBlock(sourceView(table.file, part), range, part.delimiter, part.width);
  return align(rows, part, skip, block.first);
}
