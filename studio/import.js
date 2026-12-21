const separators = [',', ';', '\t', '|'];

// This is an I/O window, never an admission limit. A record can span any
// number of windows. Only complete records are passed to the CSV parser.
export const READ_SIZE = 192 * 1024;

export function decodeFile(bytes, first = true) {
  try {
    // Strip a UTF-8 signature only at file offset zero. A later U+FEFF is data.
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: !first }).decode(bytes);
  } catch (error) {
    if (error instanceof RangeError)
      throw new Error('Tek bir kayıt bu tarayıcıda işlenemeyecek kadar büyük.');
    throw new Error('Metin UTF-8 olarak okunamadı. Başka bir karakter kodlaması seçin.');
  }
}

function checkWidth(row, width, number) {
  if (row.length !== width) {
    throw new Error(
      number + '. satırda ' + row.length + ' sütun var, ' + width + ' bekleniyor. Ayırıcıyı kontrol edin.',
    );
  }
}

function readRows(text, delimiter, { sample = false, first = 0, width } = {}) {
  const rows = [];
  // Without quotes, native string splitting can skip long fields. Keep the
  // bounded delimiter probe and all CSV quoting on the stateful path below.
  if (delimiter === 'lines' || (!sample && !text.includes('"'))) {
    const lines = text.split(text.includes('\r') ? /\r\n?|\n/ : '\n');
    if (lines.at(-1) === '') lines.pop();
    for (const line of lines) {
      const fields = delimiter === 'lines' ? [line] : line.split(delimiter);
      width ??= fields.length;
      checkWidth(fields, width, first + rows.length + 1);
      rows.push(fields);
    }
    return rows;
  }
  let row = [],
    index = 0;
  while (index < text.length) {
    let start = index;
    let value;
    if (text[index] === '"') {
      start = ++index;
      while (true) {
        const end = text.indexOf('"', index);
        if (end === -1) throw new Error(first + rows.length + 1 + '. satırda kapanmayan tırnak var.');
        index = end + 1;
        if (text[index] !== '"') {
          value = text.slice(start, end).replaceAll('""', '"');
          break;
        }
        index++;
      }
      if (index < text.length && ![delimiter, '\n', '\r'].includes(text[index])) {
        throw new Error(first + rows.length + 1 + '. satırda tırnaktan sonra beklenmeyen karakter var.');
      }
    } else {
      while (
        index < text.length &&
        text[index] !== delimiter &&
        text[index] !== '\r' &&
        text[index] !== '\n'
      ) {
        if (text[index] === '"')
          throw new Error(first + rows.length + 1 + '. satırdaki çift tırnakları kontrol edin.');
        index++;
      }
      value = text.slice(start, index);
    }
    row.push(value);
    if (text[index] === delimiter) {
      index++;
      if (index < text.length) continue;
      row.push('');
    }
    width ??= row.length;
    checkWidth(row, width, first + rows.length + 1);
    if (text[index] === '\r' && text[index + 1] === '\n') index++;
    index++;
    rows.push(row);
    if (sample && rows.length === 20) break;
    row = [];
  }
  return rows;
}

function chooseDelimiter(text, delimiter) {
  if (delimiter === 'auto') {
    const candidates = separators.filter((d) => {
      if (!text.includes(d)) return false;
      try {
        return readRows(text, d, { sample: true })[0].length > 1;
      } catch {
        return false;
      }
    });
    // A pipe in an otherwise valid CSV cell must not make that CSV ambiguous.
    if (candidates.length > 1 && candidates.at(-1) === '|') candidates.pop();
    if (candidates.length > 1) throw new Error('Birden fazla ayırıcı algılandı. Kaynak ayırıcıyı seçin.');
    delimiter = candidates[0] ?? separators.find((d) => text.includes(d)) ?? ',';
  }
  if (delimiter !== 'lines' && !separators.includes(delimiter)) throw new Error('Geçersiz ayırıcı.');
  return delimiter;
}

function checkText(text) {
  if (text.includes('\0'))
    throw new Error('İkili veri algılandı. Başka bir kodlama veya bayt görünümü seçin.');
}

const empty = 'Veri bulunamadı. Dolu bir tablo seçin.';

export function parseTable(input, delimiter = 'auto') {
  const text = input.replace(/^\uFEFF/, '');
  if (!text.trim()) throw new Error(empty);
  checkText(text);
  return readRows(text, chooseDelimiter(text, delimiter));
}

// Missing bytes could otherwise look like a valid final cell, or move edits
// and masking to a different record on a later pass.
function sourceChanged() {
  return new DOMException(
    'Kaynak dosya eksik okundu veya değişti. Dosyayı yeniden açın.',
    'NotReadableError',
  );
}

async function readRange(file, start, end) {
  const bytes = await file.slice(start, end).arrayBuffer();
  if (bytes.byteLength !== end - start) throw sourceChanged();
  return bytes;
}

// Scan structural ASCII bytes before decoding. Even a split multibyte code
// point stays intact. A pair of escaped quotes toggles the state twice,
// including when the second quote is at the start of the next read.
async function* records(file, size, progress, signal, lines) {
  let start = 0,
    quoted = false,
    pendingCR = false;
  let tail;
  for (let pos = 0; pos < file.size; pos += size) {
    signal?.throwIfAborted();
    const bytes = new Uint8Array(await readRange(file, pos, Math.min(file.size, pos + size)));
    signal?.throwIfAborted();
    const last = pos + bytes.length === file.size;
    let boundary = pendingCR && bytes[0] !== 10 ? 0 : -1;
    pendingCR = false;
    if (lines || (!quoted && !bytes.includes(34))) {
      // Only the final record boundary matters. Leave an ambiguous trailing
      // CR for the next window, where it may be followed by LF.
      pendingCR = bytes.at(-1) === 13;
      for (let i = bytes.length - 1 - Number(pendingCR); i >= 0; i--) {
        if (bytes[i] === 10 || bytes[i] === 13) {
          boundary = i + 1;
          break;
        }
      }
    } else {
      for (let i = 0; i < bytes.length; i++) {
        const b = bytes[i];
        if (b === 34) quoted = !quoted;
        else if (!quoted) {
          if (b === 10) boundary = i + 1;
          else if (b === 13) {
            if (i + 1 === bytes.length) pendingCR = true;
            else if (bytes[i + 1] !== 10) boundary = i + 1;
          }
        }
      }
    }
    // An unterminated record may cover the rest of a multi-gigabyte file.
    // Report it without allocating a buffer as large as that broken record.
    if (last && quoted && boundary === -1 && pos - start > size) {
      yield { unterminated: true };
      return;
    }
    if (last) boundary = bytes.length;
    if (boundary !== -1) {
      const end = pos + boundary;
      let buffer = bytes.subarray(0, boundary);
      if (tail) {
        buffer = new Uint8Array(end - start);
        buffer.set(tail);
        buffer.set(bytes.subarray(0, boundary), tail.length);
      } else if (start !== pos) {
        // Only unusually long records need a second read. This keeps at most
        // one incomplete window while searching for the next record boundary.
        buffer = await readRange(file, start, end);
        signal?.throwIfAborted();
      }
      yield { start, end, text: decodeFile(buffer, start === 0) };
      start = end;
    }
    tail = start >= pos && start < pos + bytes.length ? bytes.subarray(start - pos) : undefined;
    progress?.(pos + bytes.length, file.size);
    signal?.throwIfAborted();
  }
}

export async function* fileBlocks(file, delimiter = 'auto', { size = READ_SIZE, progress, signal } = {}) {
  let first = 0,
    width,
    nonempty = false;
  if (!Number.isSafeInteger(size) || size <= 0) throw new RangeError('Geçersiz okuma boyutu.');
  for await (const { start, end, text, unterminated } of records(
    file,
    size,
    progress,
    signal,
    delimiter === 'lines',
  )) {
    if (unterminated) throw new Error(first + 1 + '. satırda kapanmayan tırnak var.');
    checkText(text);
    if (/\S/u.test(text)) nonempty = true;
    if (!text) continue;
    if (!first) delimiter = chooseDelimiter(text, delimiter);
    const rows = readRows(text, delimiter, { first, width });
    width ??= rows[0].length;
    yield { start, end, first, rows, delimiter };
    first += rows.length;
  }
  if (!nonempty) throw new Error(empty);
}

export async function readBlock(file, block, delimiter, width) {
  const { start, end, first } = block;
  const buffer = await readRange(file, start, end);
  const text = decodeFile(buffer, start === 0);
  checkText(text);
  const rows = readRows(text, delimiter, { first, width });
  if (block.length !== undefined && rows.length !== block.length) throw sourceChanged();
  return rows;
}
