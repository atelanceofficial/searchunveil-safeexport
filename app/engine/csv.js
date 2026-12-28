// RFC 4180 reading and writing. Every function here is pure and runs in a worker as well.

/** Text that a spreadsheet would read as a formula, however it is disguised. Nobody looks behind 4000 blanks: they count as one. */
const FORMULA = /^(?:[\s\p{Cc}\p{Cf}]{0,4000}[=+@＝＋－＠\t\r\n-]|[\s\p{Cc}\p{Cf}]{4000})/u;
/** A plain negative number is not a formula: guarding it would only turn a number into text. */
const NEGATIVE = /^-\s?(?:[₺$€£]\s?)?(?:%\s?)?\d[\d.,]*(?:\s?(?:%|₺|\$|€|£|TL|TRY|USD|EUR|GBP))?$/;

/**
 * A formula behind a separator inside a cell. Excel splits a file at the separator of the computer it runs on, whatever
 * the file was written with, and would start a cell of its own there. Signs count only in front of a call: a dash or a
 * phone number in the middle of a sentence is no danger.
 */
const INNER_SOURCE =
  '([,;\\t])(?=[ "\\r\\n\\p{Cf}]{0,16}(?:[=＝]|[+@＋－＠-](?:[+\\-(]{0,8}[\\p{L}_][\\p{L}\\p{N}._]{0,64}\\(|[^,;\\t|]{0,400}\\|[^,;\\t!]{0,400}!)))';
const INNER = new RegExp(INNER_SOURCE, 'u');
const EVERY_INNER = new RegExp(INNER_SOURCE, 'gu');

export const DELIMITERS = [',', ';', '\t', '|'];
export const EMPTY = 'Veri bulunamadı. Dolu bir tablo seçin.';

const startsFormula = (text) => FORMULA.test(text) && !NEGATIVE.test(text);
export const isRisky = (value) => typeof value === 'string' && (startsFormula(value) || INNER.test(value));

export function formatCell(cell, delimiter) {
  if (cell === null || cell === undefined) return '';
  if (typeof cell === 'number') return Number.isFinite(cell) ? String(cell) : '';
  let text = cell;
  if (INNER.test(text)) text = text.replace(EVERY_INNER, "$1'");
  if (startsFormula(text)) text = `'${text}`;
  return text.includes(delimiter) ||
    text.includes('"') ||
    text.includes('\n') ||
    text.includes('\r') ||
    text !== text.trim()
    ? `"${text.replaceAll('"', '""')}"`
    : text;
}

export function formatCsv(rows, { delimiter = ',', byteOrderMark = true } = {}) {
  if (![',', ';', '\t'].includes(delimiter)) throw new RangeError('Unsupported CSV delimiter');
  let out = byteOrderMark ? '\uFEFF' : '';
  if (!rows.length) return out + '\r\n';
  for (const row of rows) {
    let line = '';
    for (let i = 0; i < row.length; i++) line += (i ? delimiter : '') + formatCell(row[i], delimiter);
    out += line + '\r\n';
  }
  return out;
}

export function decodeUtf8(bytes, stripMark = true) {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: !stripMark }).decode(bytes);
  } catch (error) {
    throw error instanceof RangeError
      ? new Error('Tek bir kayıt bu tarayıcıda işlenemeyecek kadar büyük.')
      : named('EncodingError', 'Metin UTF-8 olarak okunamadı. Başka bir karakter kodlaması seçin.');
  }
}

/** Names survive the worker boundary, so the interface can offer the matching remedy. */
export const named = (name, message) => Object.assign(new Error(message), { name });
const unclosed = (line) =>
  named('QuoteError', `${line}. satırda açılan tırnak kapanmamış. Metindeki tırnağı düzeltin ya da başka bir ayırıcı seçin.`);

/**
 * Brings a row to the expected width. Strict reading refuses uneven rows; repairing pads short rows and folds
 * surplus cells into the last column, so nothing in the source is lost.
 */
function settle(row, width, line, delimiter, repair) {
  if (row.length === width) return 0;
  if (!repair)
    throw named('RaggedError', `${line}. satırda ${row.length} sütun var, ${width} bekleniyor. Ayırıcıyı kontrol edin.`);
  if (row.length < width) while (row.length < width) row.push('');
  else {
    const surplus = row.splice(width);
    while (surplus.length && !surplus.at(-1)) surplus.pop();
    if (surplus.length) row[width - 1] += delimiter + surplus.join(delimiter);
  }
  return 1;
}

/** Parses complete records. `first` is the index of the first record, used only in messages. */
export function parseRows(text, delimiter, { sample = false, first = 0, width, repair = false, stats } = {}) {
  const rows = [];
  let repaired = 0;
  if (delimiter === 'lines' || (!sample && !text.includes('"'))) {
    const lines = text.split(text.includes('\r') ? /\r\n?|\n/ : '\n');
    if (lines.at(-1) === '') lines.pop();
    for (const line of lines) {
      const row = delimiter === 'lines' ? [line] : line.split(delimiter);
      width ??= row.length;
      repaired += settle(row, width, first + rows.length + 1, delimiter, repair);
      rows.push(row);
    }
    if (stats) stats.repaired = (stats.repaired || 0) + repaired;
    return rows;
  }
  let row = [];
  let i = 0;
  const at = () => first + rows.length + 1;
  while (i < text.length) {
    let start = i;
    let value;
    if (text[i] === '"') {
      start = ++i;
      for (;;) {
        const quote = text.indexOf('"', i);
        if (quote === -1) throw unclosed(at());
        i = quote + 1;
        if (text[i] !== '"') {
          value = text.slice(start, quote).replaceAll('""', '"');
          break;
        }
        i++;
      }
      if (i < text.length && text[i] !== delimiter && text[i] !== '\n' && text[i] !== '\r') {
        if (!repair) throw named('QuoteError', at() + '. satırda tırnaktan sonra beklenmeyen karakter var.');
        const rest = i;
        while (i < text.length && text[i] !== delimiter && text[i] !== '\r' && text[i] !== '\n') i++;
        value += text.slice(rest, i);
      }
    } else {
      while (i < text.length && text[i] !== delimiter && text[i] !== '\r' && text[i] !== '\n') {
        if (text[i] === '"' && !repair) throw named('QuoteError', at() + '. satırdaki çift tırnakları kontrol edin.');
        i++;
      }
      value = text.slice(start, i);
    }
    row.push(value);
    if (text[i] === delimiter) {
      i++;
      if (i < text.length) continue;
      row.push('');
    }
    width ??= row.length;
    repaired += settle(row, width, at(), delimiter, repair);
    if (text[i] === '\r' && text[i + 1] === '\n') i++;
    i++;
    rows.push(row);
    if (sample && rows.length === 20) break;
    row = [];
  }
  if (stats) stats.repaired = (stats.repaired || 0) + repaired;
  return rows;
}

export function detectDelimiter(text, wanted) {
  if (wanted === 'auto') {
    const fits = DELIMITERS.filter((candidate) => {
      if (!text.includes(candidate)) return false;
      try {
        return parseRows(text, candidate, { sample: true })[0].length > 1;
      } catch {
        return false;
      }
    });
    if (fits.length > 1 && fits.at(-1) === '|') fits.pop();
    if (fits.length > 1) throw named('DelimiterError', 'Sütunları ayıran işaret anlaşılamadı. Listeden seçin.');
    wanted = fits[0] ?? DELIMITERS.find((candidate) => text.includes(candidate)) ?? ',';
  }
  if (wanted !== 'lines' && !DELIMITERS.includes(wanted)) throw new Error('Geçersiz ayırıcı.');
  return wanted;
}

function rejectBinary(text) {
  if (text.includes('\0')) throw new Error('Bu dosya düz metin değil. Başka bir kodlama ya da “Ham baytlar” seçeneğini deneyin.');
}

/** Excel writes an optional first line such as `sep=;`. */
export function declaredDelimiter(text, wanted, more = false) {
  if (wanted !== 'auto') return undefined;
  const match = /^(?:sep=([,;\t|])|"sep=([,;\t|])")(?:\r\n?|\n)/i.exec(text);
  if (match && (more || text.length > match[0].length))
    return { delimiter: match[1] ?? match[2], length: match[0].length };
}

const changedSource = () =>
  new DOMException('Kaynak dosya eksik okundu veya değişti. Dosyayı yeniden açın.', 'NotReadableError');

async function readBytes(file, start, end) {
  const buffer = await file.slice(start, end).arrayBuffer();
  if (buffer.byteLength !== end - start) throw changedSource();
  return buffer;
}

export const CHUNK = 196608;

/** Splits a file of any size into text blocks that end on a record boundary. */
async function* textBlocks(file, size, progress, signal, linesOnly) {
  let start = 0;
  let quoted = false;
  let returned = false;
  let pending;
  for (let at = 0; at < file.size; at += size) {
    signal?.throwIfAborted();
    const bytes = new Uint8Array(await readBytes(file, at, Math.min(file.size, at + size)));
    signal?.throwIfAborted();
    const last = at + bytes.length === file.size;
    let cut = returned && bytes[0] !== 10 ? 0 : -1;
    returned = false;
    if (linesOnly || (!quoted && !bytes.includes(34))) {
      returned = bytes.at(-1) === 13;
      for (let i = bytes.length - 1 - Number(returned); i >= 0; i--)
        if (bytes[i] === 10 || bytes[i] === 13) {
          cut = i + 1;
          break;
        }
    } else
      for (let i = 0; i < bytes.length; i++) {
        const byte = bytes[i];
        if (byte === 34) quoted = !quoted;
        else if (!quoted) {
          if (byte === 10) cut = i + 1;
          else if (byte === 13) {
            if (i + 1 === bytes.length) returned = true;
            else if (bytes[i + 1] !== 10) cut = i + 1;
          }
        }
      }
    if (last && quoted && cut === -1 && at - start > size) {
      yield { unterminated: true };
      return;
    }
    if (last) cut = bytes.length;
    if (cut !== -1) {
      const end = at + cut;
      let whole = bytes.subarray(0, cut);
      if (pending) {
        whole = new Uint8Array(end - start);
        whole.set(pending);
        whole.set(bytes.subarray(0, cut), pending.length);
      } else if (start !== at) {
        whole = new Uint8Array(await readBytes(file, start, end));
        signal?.throwIfAborted();
      }
      const mark = !start && whole[0] === 239 && whole[1] === 187 && whole[2] === 191 ? 3 : 0;
      yield { start, end, text: decodeUtf8(whole, start === 0), mark };
      start = end;
    }
    pending = start >= at && start < at + bytes.length ? bytes.subarray(start - at) : undefined;
    progress?.(at + bytes.length, file.size);
    signal?.throwIfAborted();
  }
}

/**
 * Streams parsed blocks: `{ start, end, first, rows, delimiter, repaired }`. `above` is the number of rows that were left
 * out before: messages count the rows of the whole file.
 */
export async function* readTable(file, delimiter = 'auto', { size = CHUNK, progress, signal, repair = false, above = 0 } = {}) {
  if (!Number.isSafeInteger(size) || size <= 0) throw new RangeError('Geçersiz okuma boyutu.');
  let first = 0;
  let width;
  let filled = false;
  for await (const block of textBlocks(file, size, progress, signal, delimiter === 'lines')) {
    if (block.unterminated) throw unclosed(above + first + 1);
    let { start, text } = block;
    const declared = start === 0 && declaredDelimiter(text, delimiter, block.end < file.size);
    if (declared) {
      delimiter = declared.delimiter;
      text = text.slice(declared.length);
      start += block.mark + declared.length;
    }
    rejectBinary(text);
    if (/\S/u.test(text)) filled = true;
    if (!text) continue;
    if (!first) delimiter = detectDelimiter(text, delimiter);
    const stats = { repaired: 0 };
    const rows = parseRows(text, delimiter, { first: above + first, width, repair, stats });
    width ??= rows[0].length;
    yield { start, end: block.end, first, rows, delimiter, repaired: stats.repaired };
    first += rows.length;
  }
  if (!filled) throw new Error(EMPTY);
}

/** Reads one previously indexed block again. */
export async function readBlock(file, block, delimiter, width, repair = false) {
  const { start, end, first, length } = block;
  const text = decodeUtf8(await readBytes(file, start, end), start === 0);
  rejectBinary(text);
  const rows = parseRows(text, delimiter, { first, width, repair });
  if (length !== undefined && rows.length !== length) throw changedSource();
  return rows;
}
