import { csvWriter, chunks, serveReader } from './common.js';

function parse(value) {
  // Preserve long integer identifiers and exponent notation on engines with
  // source-aware JSON.parse. Nested data remains JSON in a single cell.
  return JSON.parse(value, (_, v, context) => {
    if (typeof v !== 'number') return v;
    if (context?.source && JSON.rawJSON) return JSON.rawJSON(context.source);
    if (!Number.isFinite(v) || (Number.isInteger(v) && !Number.isSafeInteger(v))) throw new RangeError();
    return v;
  });
}
const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && !JSON.isRawJSON?.(v);
const cell = (v) => (v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

async function* jsonLines(file, encoding, progress) {
  let rest = '';
  for await (const part of chunks(file, encoding, progress)) {
    const lines = (rest + part).split(/\r\n?|\n/);
    rest = lines.pop();
    for (const line of lines) if (line.trim()) yield parse(line);
  }
  if (rest.trim()) yield parse(rest);
}

async function normalize(iterate) {
  const keys = new Set();
  let shape,
    width = 0;
  for await (const item of iterate(0)) {
    const type = Array.isArray(item) ? 'array' : object(item) ? 'object' : 'value';
    shape ??= type;
    if (shape !== type) shape = 'value';
    if (type === 'array') width = Math.max(width, item.length);
    if (type === 'object') for (const key of Object.keys(item)) keys.add(key);
  }
  if (!shape) throw new Error('Boş dosya');
  const writer = csvWriter();
  // Numbers of a JSON file have a decimal point, so 1.125 is a little more than one.
  const known = [];
  const written = (values) =>
    values.map((value, column) => {
      if (typeof value === 'number' || JSON.isRawJSON?.(value)) known[column] ??= { style: 'en' };
      return cell(value);
    });
  const fields = Array.from(keys);
  if (shape === 'object' && fields.length) writer.row(fields);
  else if (shape !== 'array' || !width) {
    shape = 'value';
    writer.row(['Değer']);
  }
  for await (const item of iterate(1)) {
    if (shape === 'array') writer.row(written(Array.from({ length: width }, (_, i) => item[i])));
    else if (shape === 'object') writer.row(written(fields.map((key) => (Object.hasOwn(item, key) ? item[key] : ''))));
    else writer.row(written([item]));
  }
  return { blob: writer.finish(), known };
}

serveReader(async (file, { kind, encoding, choice }, progress) => {
  function lines() {
    // Two bounded passes let later rows add keys without retaining the file.
    return normalize((pass) =>
      jsonLines(file, encoding, (n, total) =>
        progress(n + pass * total, 2 * total, pass ? 'Satırlar okunuyor' : 'Sütunlar bulunuyor'),
      ),
    );
  }
  if (kind === 'jsonl') return lines();
  const text = new TextDecoder(encoding, { fatal: true }).decode(await file.arrayBuffer());
  let root;
  try {
    root = parse(text);
  } catch (error) {
    if (error instanceof SyntaxError && /[\r\n]/.test(text.trim())) return lines();
    throw error;
  }
  progress(1, 2, 'JSON okunuyor');
  const arrays = object(root)
    ? Object.keys(root).filter((k) => Array.isArray(root[k]) && root[k].length)
    : [];
  const choices = [];
  if (arrays.length === 1 && Object.keys(root).length === 1) root = root[arrays[0]];
  else if (arrays.length) {
    choices.push(...arrays, 'Dosyanın tamamı');
    if (choice == null) return { choices };
    if (choice < arrays.length) root = root[arrays[choice]];
  }
  const rows = Array.isArray(root) ? root : [root];
  if (!rows.length) return { issue: 'Bu dosyadaki liste boş.' };
  return { ...(await normalize(() => rows)), choices, choice };
});
