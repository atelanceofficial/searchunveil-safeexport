// Classification is a routing hint, never a file filter. No input markup
// or executable is mounted as a document, even when its MIME type claims otherwise.
export const extension = (name) => /\.([^./\\]+)$/.exec(name)?.[1].toLowerCase() ?? '';
export const delimiters = [
  ['Otomatik', 'auto'],
  ['Virgül', ','],
  ['Noktalı virgül', ';'],
  ['Sekme', '\t'],
  ['Dikey çizgi', '|'],
  ['Satırlar', 'lines'],
];

// Keep MIME types intact in exports. Use compact, readable names in the picker.
export function fileFormat(file, info) {
  const ext = extension(file.name);
  const mime = info?.mime || file.type;
  if (info?.kind === 'excel' && !['ods', 'numbers', 'dbf'].includes(ext)) return 'Excel';
  if (info?.kind === 'pdf') return 'PDF';
  if (info?.kind === 'gzip') return 'GZIP';
  if (info?.kind === 'jsonl') return 'JSON Lines';
  if (['json', 'xml'].includes(info?.kind)) return info.kind.toUpperCase();
  if (info?.mime) return mime.split('/')[1].toUpperCase();
  if (/^[a-z0-9]{1,8}$/.test(ext)) return ext.toUpperCase();
  return (
    new Map([
      ['text', 'Metin'],
      ['video', 'Video'],
      ['audio', 'Ses'],
      ['image', 'Görsel'],
    ]).get(mime?.split('/')[0]) || 'Dosya'
  );
}

const matches = (data, at, signature) => [...signature].every((ch, i) => data[i + at] === ch.charCodeAt(0));

function media(bytes) {
  const has = (s, at = 0) => matches(bytes, at, s);
  if (has('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (has('\xff\xd8\xff')) return 'image/jpeg';
  if (has('GIF87a') || has('GIF89a')) return 'image/gif';
  if (has('RIFF') && has('WEBP', 8)) return 'image/webp';
  if (has('RIFF') && has('WAVE', 8)) return 'audio/wav';
  if (has('OggS')) return has('OpusHead', 28) || has('\x01vorbis', 28) ? 'audio/ogg' : 'video/ogg';
  if (has('fLaC')) return 'audio/flac';
  if (has('ID3') || (bytes[0] === 255 && (bytes[1] & 0xfe) === 250)) return 'audio/mpeg';
  if (has('ftyp', 4)) {
    if (has('avif', 8) || has('avis', 8)) return 'image/avif';
    if (has('heic', 8) || has('mif1', 8)) return 'image/heic';
    if (has('M4A ', 8)) return 'audio/mp4';
    return has('qt  ', 8) ? 'video/quicktime' : 'video/mp4';
  }
  if (has('\x1aE\xdf\xa3')) return 'video/webm';
}

export async function inspectFile(file, signal) {
  signal?.throwIfAborted();
  const bytes = new Uint8Array(await file.slice(0, 8192).arrayBuffer());
  signal?.throwIfAborted();
  if (bytes.length !== Math.min(file.size, 8192)) throw new Error('Dosya eksik okundu.');
  const ext = extension(file.name);
  const has = (s) => matches(bytes, 0, s);
  const binary = { kind: 'binary' };
  if (!file.size) return binary;
  const mime = media(bytes);
  if (mime) return { kind: 'media', mime };
  if (has('%PDF-')) return { kind: 'pdf' };
  if (has('\x1f\x8b\x08')) return { kind: 'gzip' };
  if (has('PK\x03\x04') || has('PK\x05\x06')) {
    // A workbook signature plus a familiar extension saves a second reader
    // download. Unlabelled packages are identified by their ZIP directory.
    if (['xlsx', 'xlsb', 'xlsm', 'xltx', 'xltm', 'ods', 'numbers'].includes(ext)) return { kind: 'excel' };
    // Standard Office packages are ZIP files. Confirm their actual contents
    // from the directory before selecting a spreadsheet or document reader.
    return { kind: 'zip', format: 'ZIP' };
  }
  if (has('\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1')) {
    return ['doc', 'ppt', 'msg'].includes(ext) ? binary : { kind: 'excel' };
  }
  if (['xls', 'dbf', 'dif', 'sylk', 'slk', 'numbers', 'wk1', 'wk3', 'wks', 'qpro'].includes(ext))
    return { kind: 'excel' };
  if (has('\x7fELF') || has('\x1f\x8b') || has('Rar!\x1a\x07') || has('7z\xbc\xaf\x27\x1c')) return binary;
  const encoding = has('\xff\xfe') ? 'utf-16le' : has('\xfe\xff') ? 'utf-16be' : 'utf-8';
  let text;
  try {
    text = new TextDecoder(encoding, { fatal: true }).decode(bytes, { stream: bytes.length < file.size });
  } catch {
    return binary;
  }
  if (/[\x00-\x07\x0b\x0e-\x1a\x1c-\x1f]/.test(text)) return binary;
  const start = text.trimStart();
  if (!start && bytes.length === file.size) return { ...binary, encoding };
  const plain = [
    'html',
    'htm',
    'md',
    'js',
    'mjs',
    'py',
    'sql',
    'sh',
    'css',
    'tsx',
    'jsx',
    'rtf',
    'log',
  ].includes(ext);
  if (['ndjson', 'jsonl', 'jsonlines'].includes(ext)) return { kind: 'jsonl', encoding };
  if (ext === 'json' || (!plain && /^(?:\[|\{)/.test(start) && !['csv', 'tsv', 'psv'].includes(ext))) {
    return { kind: 'json', encoding };
  }
  if (
    /^<(\?xml|[\w:-]+[\s/>])/.test(start) &&
    (/^<\?xml/i.test(start) || ['xml', 'rss', 'atom', 'gpx', 'kml', 'svg', 'xhtml'].includes(ext))
  ) {
    return { kind: 'xml', encoding };
  }
  // Scripts and HTML stay inert text with their original line boundaries.
  const first = start.split(/[\r\n]/, 1)[0];
  const delimiter = ext === 'tsv' ? '\t' : ext === 'psv' ? '|' : 'auto';
  if (plain || (delimiter === 'auto' && ext !== 'csv' && !/[,;|\t]/.test(first))) {
    return { kind: 'lines', delimiter: 'lines', encoding, bom: has('\xef\xbb\xbf') };
  }
  return { kind: 'table', delimiter, encoding };
}

export function inventory(files) {
  return [
    ['Dosya adı', 'Uzantı', 'Tür', 'Boyut (bayt)', 'Değiştirilme (UTC)'],
    ...files.map((file) => {
      const time = new Date(file.lastModified);
      return [
        file.name,
        extension(file.name),
        file.type || 'application/octet-stream',
        String(file.size),
        Number.isFinite(+time) ? time.toISOString() : '',
      ];
    }),
  ];
}

const hexDigits = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0').toUpperCase());
export function hex(bytes) {
  let str = '';
  for (const byte of bytes) str += hexDigits[byte];
  return str;
}

// A seekable virtual CSV. Only encode requested ranges, including on re-reads
// for pagination and export. Offsets refer to the original, untouched bytes.
export function hexSource(file) {
  const header = 'Offset,Hex\r\n';
  const stride = 128;
  const width = String(file.size).length;
  const rowSize = width + 5 + 2 * stride;
  const size = header.length + 2 * file.size + (width + 5) * Math.ceil(file.size / stride);
  if (!Number.isSafeInteger(size)) throw new Error('Tüm baytlar bu cihazda adreslenemiyor.');
  return {
    name: file.name,
    size,
    slice(start, end) {
      return {
        async arrayBuffer() {
          const a = Math.max(0, start - header.length);
          const b = Math.max(0, end - header.length);
          const offset = Math.floor(a / rowSize) * stride;
          const stop = Math.min(file.size, Math.ceil(b / rowSize) * stride);
          const data = new Uint8Array(await file.slice(offset, stop).arrayBuffer());
          if (data.length !== stop - offset) throw new Error('Dosya eksik okundu.');
          let result = header.slice(start, end);
          let body = '';
          for (let i = 0; i < data.length; i += stride) {
            body +=
              String(i + offset).padStart(width, '0') + ',0x' + hex(data.subarray(i, i + stride)) + '\r\n';
          }
          result += body.slice(a % rowSize, (a % rowSize) + b - a);
          return new TextEncoder().encode(result).buffer;
        },
      };
    },
  };
}
