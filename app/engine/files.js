// Recognises a file by its content first and its extension second.
import { CHUNK } from './csv.js';
import { decoderOf, encodingOf } from './letters.js';
import { sizeOf, sizeText } from './size.js';

export { sizeText };

export const extensionOf = (name) => /\.([^./\\]+)$/.exec(name)?.[1].toLowerCase() ?? '';

const matches = (bytes, at, text) => [...text].every((char, i) => bytes[at + i] === char.charCodeAt(0));

function mediaType(bytes) {
  const is = (text, at = 0) => matches(bytes, at, text);
  if (is('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (is('\xff\xd8\xff')) return 'image/jpeg';
  if (is('GIF87a') || is('GIF89a')) return 'image/gif';
  if (is('RIFF') && is('WEBP', 8)) return 'image/webp';
  if (is('RIFF') && is('WAVE', 8)) return 'audio/wav';
  if (is('OggS')) return is('OpusHead', 28) || is('\x01vorbis', 28) ? 'audio/ogg' : 'video/ogg';
  if (is('fLaC')) return 'audio/flac';
  if (is('ID3') || (bytes[0] === 255 && (bytes[1] & 254) === 250)) return 'audio/mpeg';
  if (is('ftyp', 4)) {
    if (is('avif', 8) || is('avis', 8)) return 'image/avif';
    if (is('heic', 8) || is('mif1', 8)) return 'image/heic';
    if (is('M4A ', 8)) return 'audio/mp4';
    return is('qt  ', 8) ? 'video/quicktime' : 'video/mp4';
  }
  if (is('\x1aE\xdf\xa3')) return 'video/webm';
}

const SHEETS = ['xlsx', 'xlsb', 'xlsm', 'xltx', 'xltm', 'ods', 'numbers'];
const OLD_SHEETS = ['xls', 'dbf', 'dif', 'sylk', 'slk', 'numbers', 'wk1', 'wk3', 'wks', 'qpro'];
const PROSE = ['html', 'htm', 'md', 'js', 'mjs', 'py', 'sql', 'sh', 'css', 'tsx', 'jsx', 'rtf', 'log'];
const MARKUP = ['xml', 'rss', 'atom', 'gpx', 'kml', 'svg', 'xhtml'];
const CONTROL = /[\x00-\x07\x0b\x0e-\x1a\x1c-\x1f]/;

/** Whole workbooks that Excel 2003 and LibreOffice (.fods) write as one page of XML. */
const again = (program, ending) => `Bu eski biçim buradan okunamıyor. Dosyayı ${program} açıp ${ending} olarak kaydedin, sonra yeniden açın.`;
const OLD_OFFICE = { doc: again('Word’de', '.docx'), ppt: again('PowerPoint’te', '.pptx') };
const XML_BOOK = /<\?mso-application\s+progid="Excel\.Sheet"|<(?:\w+:)?Workbook\s[^>]*"urn:schemas-microsoft-com:office:spreadsheet"|<office:document\s[^>]*opendocument\.spreadsheet"/;
const WEB_PAGE = /<(?:!doctype\s+html|html|head|meta|style|body|div|center|font|table)[\s>]/i;
/** What a text is that calls itself a workbook. Many programs give a web page or a plain list that name. */
function textBook(start) {
  const table = start.slice(start.search(/<table[\s>]|$/i));
  if (/<tr[\s>]/i.test(table) && /<t[dh][\s>]/i.test(table)) return { kind: 'web' };
  if (start.startsWith('<')) return (start.startsWith('<?xml') ? /<html[\s>]/i : WEB_PAGE).test(start) ? { kind: 'web' } : null;
  if (/^TABLE\r?\n0,1\r?\n/.test(start)) return { kind: 'dif' };
  // SYLK, where every cell tells its place, and RTF.
  if ((start.startsWith('ID;P') && /^[CF];(?:[^;\r\n]*;)*[XY]\d/m.test(start)) || start.startsWith('{\\rtf')) return { kind: 'excel' };
  return { kind: 'table', delimiter: 'auto', isBook: true };
}

const FAR = 64 * 1024 * 1024;
/** A list can go on for pages in plain ASCII before its first ş. Only then is more of the file looked at. */
async function laterEncoding(file, signal) {
  for (let at = 8192; at < Math.min(file.size, FAR); at += CHUNK) {
    const bytes = new Uint8Array(await file.slice(at, at + CHUNK).arrayBuffer());
    signal?.throwIfAborted();
    let i = 0;
    while (i < bytes.length && bytes[i] < 128) i++;
    if (i === bytes.length) continue;
    const part = new Uint8Array(await file.slice(at + i, at + i + 8192).arrayBuffer());
    return encodingOf(part, at + i + 8192 >= file.size) ?? 'utf-8';
  }
  return 'utf-8';
}

export async function sniff(file, signal) {
  signal?.throwIfAborted();
  const bytes = new Uint8Array(await file.slice(0, 8192).arrayBuffer());
  signal?.throwIfAborted();
  if (bytes.length !== Math.min(file.size, 8192)) throw new Error('Dosya eksik okundu.');
  const extension = extensionOf(file.name);
  const is = (text) => matches(bytes, 0, text);
  const binary = { kind: 'binary' };
  if (!file.size) return binary;
  const mime = mediaType(bytes);
  if (mime) return { kind: 'media', mime };
  if (is('%PDF-')) return { kind: 'pdf' };
  if (is('\x1f\x8b\b')) return { kind: 'gzip' };
  if (is('PK\x03\x04') || is('PK\x05\x06'))
    return SHEETS.includes(extension) ? { kind: 'excel' } : { kind: 'zip', format: 'ZIP' };
  if (is('\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1'))
    return OLD_OFFICE[extension] ? { ...binary, issue: OLD_OFFICE[extension] } : extension === 'msg' ? binary : { kind: 'excel' };
  if (is('\x7fELF') || is('\x1f\x8b') || is('Rar!\x1a\x07') || is("7z\xbc\xaf'\x1c")) return binary;
  const isWhole = bytes.length === file.size;
  let encoding = encodingOf(bytes, isWhole);
  let text;
  try {
    text = decoderOf(encoding ?? 'windows-1252', { fatal: true }).decode(bytes, { stream: !isWhole });
  } catch {
    return binary;
  }
  // Old workbooks are full of control characters. A text has none.
  if (CONTROL.test(text)) return OLD_SHEETS.includes(extension) ? { kind: 'excel' } : binary;
  const start = text.trimStart();
  const isBook = SHEETS.includes(extension) || OLD_SHEETS.includes(extension);
  // A web page may name an encoding of its own.
  if (!encoding) return isBook && WEB_PAGE.test(start) ? { kind: 'web' } : binary;
  if (!start && isWhole) return { ...binary, encoding };
  if (start.startsWith('<') && XML_BOOK.test(start)) return { kind: 'excel' };
  if (/^MIME-Version:/i.test(start) && (isBook || ['mht', 'mhtml'].includes(extension)))
    return { ...binary, encoding, issue: 'Bu dosya bir web arşivi. Excel’de açıp .xlsx olarak kaydedin, sonra yeniden açın.' };
  if (!isWhole && bytes.every((byte) => byte < 128)) encoding = await laterEncoding(file, signal);
  const book = isBook && textBook(start);
  if (book) return book.kind === 'table' ? { ...book, encoding } : book;
  const prose = PROSE.includes(extension);
  if (['ndjson', 'jsonl', 'jsonlines'].includes(extension)) return { kind: 'jsonl', encoding };
  if (extension === 'json' || (!prose && /^(?:\[|\{)/.test(start) && !['csv', 'tsv', 'psv'].includes(extension)))
    return { kind: 'json', encoding };
  if (/^<\?xml(?:\s|\?>)/i.test(start) || (start.startsWith('<') && MARKUP.includes(extension)))
    return { kind: 'xml', encoding };
  const line = start.split(/[\r\n]/, 1)[0];
  const delimiter = extension === 'tsv' ? '\t' : extension === 'psv' ? '|' : 'auto';
  return prose || (delimiter === 'auto' && extension !== 'csv' && !/[,;|\t]/.test(line))
    ? { kind: 'lines', delimiter: 'lines', encoding, mark: is('\xef\xbb\xbf'), isUnsure: !prose }
    : { kind: 'table', delimiter, encoding };
}

/** Kinds that need no separate reader. */
export const isDirect = ({ kind }) => ['table', 'lines', 'binary', 'media'].includes(kind);

export function typeName(file, info) {
  const extension = extensionOf(file.name);
  const mime = info?.mime || file.type;
  if (info?.kind === 'excel' && !['ods', 'numbers', 'dbf'].includes(extension)) return 'Excel';
  if (info?.kind === 'pdf') return 'PDF';
  if (info?.kind === 'gzip') return 'GZIP';
  if (info?.kind === 'jsonl') return 'JSON Lines';
  if (['json', 'xml'].includes(info?.kind)) return info.kind.toUpperCase();
  if (info?.mime) return mime.split('/')[1].toUpperCase();
  if (/^[a-z0-9]{1,8}$/.test(extension)) return extension.toUpperCase();
  return { text: 'Metin', video: 'Video', audio: 'Ses', image: 'Görsel' }[mime?.split('/')[0]] || 'Dosya';
}

/** File details as a table: what is left when the content itself cannot be read. */
export function inventory(files) {
  return [
    ['Dosya adı', 'Uzantı', 'Tür', 'Boyut', 'Değiştirilme (UTC)'],
    ...files.map((file) => {
      const changed = new Date(file.lastModified);
      return [
        file.name,
        extensionOf(file.name),
        file.type || 'application/octet-stream',
        sizeOf(file.size),
        Number.isFinite(+changed) ? changed.toISOString() : '',
      ];
    }),
  ];
}

const HEX = Array.from({ length: 256 }, (_, byte) => byte.toString(16).padStart(2, '0').toUpperCase());
export const hexOf = (bytes) => {
  let out = '';
  for (const byte of bytes) out += HEX[byte];
  return out;
};

/** A CSV of the raw bytes that is computed on demand, so even huge files need no copy. */
export function hexFile(file) {
  const header = 'Konum,Baytlar (HEX)\r\n';
  const digits = String(file.size).length;
  const line = digits + 5 + 256;
  const size = header.length + 2 * file.size + (digits + 5) * Math.ceil(file.size / 128);
  if (!Number.isSafeInteger(size)) throw new Error('Tüm baytlar bu cihazda adreslenemiyor.');
  return {
    name: file.name,
    size,
    slice: (start, end) => ({
      async arrayBuffer() {
        const from = Math.max(0, start - header.length);
        const to = Math.max(0, end - header.length);
        const first = Math.floor(from / line) * 128;
        const last = Math.min(file.size, Math.ceil(to / line) * 128);
        const bytes = new Uint8Array(await file.slice(first, last).arrayBuffer());
        if (bytes.length !== last - first) throw new Error('Dosya eksik okundu.');
        let body = '';
        for (let at = 0; at < bytes.length; at += 128)
          body += String(at + first).padStart(digits, '0') + ',0x' + hexOf(bytes.subarray(at, at + 128)) + '\r\n';
        const text = header.slice(start, end) + body.slice(from % line, (from % line) + to - from);
        return new TextEncoder().encode(text).buffer;
      },
    }),
  };
}

export async function toUtf8(file, encoding, { signal, progress } = {}) {
  if (!encoding || encoding === 'utf-8') return file;
  const parts = [];
  const decoder = decoderOf(encoding, { fatal: true });
  for (let at = 0; at < file.size; at += CHUNK) {
    signal?.throwIfAborted();
    const end = Math.min(file.size, at + CHUNK);
    const buffer = await file.slice(at, end).arrayBuffer();
    if (buffer.byteLength !== end - at) throw new Error('Dosya eksik okundu.');
    let text;
    try {
      text = decoder.decode(buffer, { stream: end < file.size });
    } catch {
      throw new Error('Metin bu karakter kodlamasıyla okunamadı. Başka bir kodlama seçin.');
    }
    parts.push(new Blob([text]));
    progress?.(end, file.size);
  }
  return new File(parts, file.name, { type: 'text/plain', lastModified: file.lastModified });
}
