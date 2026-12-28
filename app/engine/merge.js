// Presents several files as one continuous table without copying them.
import { readBlock, readTable } from './csv.js';
import { inferType, isOrdered, measured } from './infer.js';
import { NOTATIONS } from './values.js';

export function joinFiles(items, addSource = false) {
  if (items.length < 2) throw new Error('Birleştirmek için en az iki dosya seçin.');
  const files = items.map(({ file }) => file);
  let size = 0;
  const sources = items.map(({ file, delimiter, known, above }) => {
    const start = size;
    size += file.size;
    if (!Number.isSafeInteger(size)) throw new Error('Dosyaların toplam boyutu adreslenemiyor.');
    return { start, end: size, name: file.name, delimiter: delimiter || 'auto', known, above };
  });
  return {
    file: {
      size,
      slice(from, to) {
        let low = 0;
        let high = sources.length;
        while (low < high) {
          const middle = Math.floor((low + high) / 2);
          if (sources[middle].end <= from) low = middle + 1;
          else high = middle;
        }
        const source = sources[low];
        if (!source || from < source.start || to > source.end)
          throw new RangeError('Okuma aralığı dosya sınırının dışında.');
        return files[low].slice(from - source.start, to - source.start);
      },
    },
    sources,
    addSource,
  };
}

function headerKeys(row) {
  const keys = row.map((label) => label.trim().normalize('NFC'));
  if (keys.includes('')) throw new Error('Boş sütun başlığı var. Her sütuna bir ad verin.');
  if (new Set(keys).size !== keys.length) throw new Error('Yinelenen başlık var. Sütun adlarını ayrıştırın.');
  return keys;
}

/** Column order of a later file relative to the first one; null when they already agree. */
export function alignHeaders(expected, found) {
  const places = new Map(found.map((key, i) => [key, i]));
  const order = expected.map((key) => places.get(key));
  const missing = order.indexOf(undefined);
  if (missing !== -1) throw new Error('“' + expected[missing].slice(0, 60) + '” sütunu eksik.');
  if (found.length > expected.length)
    throw new Error('İlk dosyada bulunmayan ' + (found.length - expected.length) + ' sütun var.');
  return order.every((place, i) => place === i) ? null : order;
}

export async function probeHeader(file, delimiter, { signal, above } = {}) {
  for await (const { rows, start, delimiter: found } of readTable(file, delimiter, { size: 8192, signal, above }))
    return { keys: headerKeys(rows[0]), delimiter: found, ...(start ? { declared: true } : {}) };
}

const part = (file, source) => ({
  size: source.end - source.start,
  slice: (from, to) => file.slice(source.start + from, source.start + to),
});

function adapt(rows, source, dropHeader, first) {
  if (dropHeader) rows = rows.slice(1);
  if (!source.order && !source.trace && !source.rewrite) return rows;
  return rows.map((row, i) => {
    const out = source.order ? source.order.map((place) => row[place]) : row;
    if (source.rewrite && first + i) for (const [column, to] of source.rewrite) out[column] = NOTATIONS[to](out[column]);
    if (source.trace) out.push(first + i ? source.name : source.trace);
    return out;
  });
}

/** At most `limit` values, taken evenly. */
const thin = (values, limit) =>
  values.length <= limit ? values : Array.from({ length: limit }, (_, i) => values[Math.floor((i * values.length) / limit)]);

/**
 * Gives every column one notation. Files of one merge may differ: 1.250,75 in one, 1,250.75 in the other. Then all of
 * them are shown the Turkish way, and `rewrite` tells which columns of a source are changed while it is read.
 * Returns `{ types, habits, converted, followed }`; `converted` lists what was changed and `followed` what a file left
 * open and the others decided, for the person to know.
 */
export function unify(sources, watchers, labels) {
  const known = sources.map(({ known: own = [], order }) => (order ? order.map((place) => own[place]) : own));
  const habits = watchers.map((watcher, i) => watcher.habits(known[i], { labels, delimiter: sources[i].delimiter }));
  const found = watchers.map((watcher, i) => watcher.notations(known[i], habits[i]));
  const converted = [];
  const followed = [];
  const types = found[0].map((_, column) => {
    const own = found.map((notations) => notations[column]);
    /**
     * What a file leaves open is read like the other files, unless they are of another origin: an American file tells
     * nothing about a Turkish one, and neither do those that a reader has written.
     */
    const agree = (field, uses, turkish) => {
      const proven = own.map(({ proof }, i) => (known[i][column]?.[field] ? null : proof[field]));
      const each = own.map((notation, i) => {
        if (notation.proof[field] !== null || known[i][column]?.[field]) return notation[field];
        const near = proven.filter((proof, j) => proof && !(habits[i].origin && habits[j].origin && habits[i].origin !== habits[j].origin));
        return new Set(near).size === 1 ? near[0] : notation[field];
      });
      const used = new Set(each.filter((_, i) => own[i][uses]));
      const common = used.size > 1 ? turkish : ([...used][0] ?? each[0]);
      const strays = each.flatMap((value, i) => (own[i][uses] && value !== common ? [i] : []));
      const borrowed = own.flatMap((notation, i) =>
        notation[uses] && !strays.includes(i) && (notation[field] !== common || (notation.open[field] && strays.length)) ? [i] : [],
      );
      const alone = !strays.length && !proven.some(Boolean);
      return { common, strays, open: alone && own.some(({ open }) => open[field]), borrowed };
    };
    const style = agree('style', 'numbers', 'tr');
    const order = agree('order', 'dates', 'dmy');
    const values = watchers.flatMap((watcher, i) => {
      const steps = [style, order].filter(({ strays }) => strays.includes(i)).map(({ common }) => NOTATIONS[common]);
      return watcher.values(column).map((value) => steps.reduce((text, step) => step(text), value));
    });
    const type = inferType(thin(values, 800), {
      style: style.common,
      order: order.common,
      torn: own.some(({ torn }) => torn),
      open: { style: style.open, order: order.open },
    });
    const basis = measured(type);
    if (isOrdered(basis)) {
      const { common, strays, borrowed } = basis.kind === 'number' ? style : order;
      for (const i of strays) {
        (sources[i].rewrite ??= []).push([column, common]);
        converted.push({ source: i, column, to: common });
      }
      for (const i of borrowed) followed.push({ source: i, column, to: common });
    }
    return type;
  });
  const only = (field) => {
    const seen = new Set(habits.map((own) => own[field]).filter(Boolean));
    return seen.size === 1 ? [...seen][0] : null;
  };
  return { types, habits: { style: only('style'), order: only('order') }, converted, followed };
}

export async function* readMerged(table, addSource, options) {
  const { file, sources } = table;
  let first = 0;
  let keys;
  let trace;
  for (const [index, source] of sources.entries()) {
    options.signal?.throwIfAborted();
    const progress = (done) =>
      options.progress?.(source.start + done, file.size, `${index + 1} / ${sources.length} dosya`);
    source.count = 0;
    try {
      for await (const block of readTable(part(file, source), source.delimiter, { ...options, progress, above: source.above })) {
        if (!block.first) {
          const found = headerKeys(block.rows[0]);
          if (!index) {
            keys = found;
            if (addSource) {
              const taken = new Set(found);
              trace = 'Kaynak dosya';
              for (let n = 2; taken.has(trace); n++) trace = 'Kaynak dosya ' + n;
            }
          }
          source.trace = trace;
          source.headerStart = block.start;
          source.width = found.length;
          source.delimiter = block.delimiter;
          source.order = alignHeaders(keys, found);
        }
        const rows = adapt(block.rows, source, index > 0 && !block.first, first);
        if (!rows.length) continue;
        source.count += rows.length - Number(!first);
        yield {
          rows,
          source: index,
          first,
          start: source.start + block.start,
          end: source.start + block.end,
          delimiter: source.delimiter,
          repaired: block.repaired,
        };
        first += rows.length;
      }
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      throw Object.assign(new Error(source.name + ' — ' + error.message), { name: error.name });
    }
  }
}

export async function readMergedBlock(table, block) {
  const source = table.sources[block.source];
  const start = block.start - source.start;
  const dropHeader = block.source > 0 && start === source.headerStart;
  const own = { start, end: block.end - source.start, first: 0, length: block.length + Number(dropHeader) };
  const rows = await readBlock(part(table.file, source), own, source.delimiter, source.width, table.repair);
  return adapt(rows, source, dropHeader, block.first);
}
