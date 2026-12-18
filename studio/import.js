export const MAX_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 50_001;
const MAX_COLUMNS = 256;
const MAX_CELLS = 250_000;
const separators = [',', ';', '\t'];

export function decodeFile(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('Dosya UTF-8 olarak okunamadı. UTF-8 CSV biçiminde kaydedip tekrar deneyin.');
  }
}

// Parse quoted newlines as part of a field. Slice unquoted text once per cell.
function readRows(text, delimiter, sample = false) {
  const rows = [];
  let row = [],
    index = 0;
  while (index < text.length) {
    if (row.length >= MAX_COLUMNS) throw new Error('En fazla 256 sütun açılabilir.');
    let start = index;
    let value;
    if (text[index] === '"') {
      start = ++index;
      while (true) {
        const end = text.indexOf('"', index);
        if (end === -1) throw new Error(`${rows.length + 1}. satırda kapanmayan tırnak var.`);
        index = end + 1;
        if (text[index] !== '"') {
          value = text.slice(start, end).replaceAll('""', '"');
          break;
        }
        index++;
      }
      if (index < text.length && ![delimiter, '\n', '\r'].includes(text[index])) {
        throw new Error(`${rows.length + 1}. satırda tırnaktan sonra beklenmeyen karakter var.`);
      }
    } else {
      while (
        index < text.length &&
        text[index] !== delimiter &&
        text[index] !== '\r' &&
        text[index] !== '\n'
      ) {
        if (text[index] === '"')
          throw new Error(`${rows.length + 1}. satırdaki çift tırnakları kontrol edin.`);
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
    if (row.length > MAX_COLUMNS) throw new Error('En fazla 256 sütun açılabilir.');
    if (rows.length && row.length !== rows[0].length) {
      throw new Error(
        `${rows.length + 1}. satırda ${row.length} sütun var, ${rows[0].length} bekleniyor. Ayırıcıyı kontrol edin.`,
      );
    }
    if (text[index] === '\r' && text[index + 1] === '\n') index++;
    index++;
    rows.push(row);
    if (sample && rows.length === 20) break;
    if (rows.length > MAX_ROWS || rows.length * row.length > MAX_CELLS) {
      throw new Error(
        'Dosyayı başlık hariç en fazla 50.000 satır ve toplam 250.000 hücre içeren parçalara bölün.',
      );
    }
    row = [];
  }
  return rows;
}

export function parseTable(input, delimiter = 'auto') {
  if (new TextEncoder().encode(input).length > MAX_BYTES) throw new Error('En fazla 5 MB veri açılabilir.');
  const text = input.replace(/^\uFEFF/, '');
  if (!text.trim()) throw new Error('Veri bulunamadı. Dolu bir tablo seçin.');
  if (text.includes('\0')) throw new Error('İkili dosya okunamıyor. UTF-8 CSV veya TSV seçin.');
  if (delimiter === 'auto') {
    const candidates = separators.filter((d) => {
      try {
        return text.includes(d) && readRows(text, d, true)[0].length > 1;
      } catch {
        return false;
      }
    });
    if (candidates.length > 1) throw new Error('Birden fazla ayırıcı algılandı. Kaynak ayırıcıyı seçin.');
    delimiter = candidates[0] ?? separators.find((d) => text.includes(d)) ?? ',';
  }
  if (!separators.includes(delimiter)) throw new Error('Geçersiz ayırıcı.');
  return readRows(text, delimiter);
}
