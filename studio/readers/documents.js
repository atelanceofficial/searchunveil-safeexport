import { Reader, ZipReader, Uint8ArrayWriter } from '@zip.js/zip.js/lib/zip-core-native.js';
import { SaxesParser } from 'saxes';
import { chunks, csvWriter, serveReader } from './common.js';

function xml() {
  const parser = new SaxesParser();
  parser.on('doctype', () => {
    throw new Error('DTD');
  });
  return parser;
}

// Each direct child of the document element is a record. Attributes use @,
// nested values use paths. No markup is attached to the browser document.
async function xmlRecords(file, encoding, progress, visit) {
  const parser = xml();
  const path = [];
  let row;
  function put(key, value) {
    if (row.has(key)) row.set(key, row.get(key) + '\n' + value);
    else row.set(key, value);
  }
  parser.on('opentag', ({ name, attributes }) => {
    path.push(name);
    if (path.length === 2) row = new Map([['#öğe', name]]);
    if (row)
      for (const [key, value] of Object.entries(attributes))
        put([...path.slice(2), '@' + key].join('/'), value);
  });
  function text(value) {
    if (row && value.trim()) put(path.slice(2).join('/') || '#metin', value);
  }
  parser.on('text', text);
  parser.on('cdata', text);
  parser.on('closetag', () => {
    if (path.length === 2) {
      visit(row);
      row = null;
    }
    path.pop();
  });
  for await (const text of chunks(file, encoding, progress)) parser.write(text);
  parser.close();
}

async function readXml(file, encoding, progress) {
  const fields = new Set(),
    names = new Set();
  await xmlRecords(
    file,
    encoding,
    (n, total) => progress(n, 2 * total),
    (row) => {
      names.add(row.get('#öğe'));
      for (const key of row.keys()) fields.add(key);
    },
  );
  if (!fields.size) return { issue: 'XML içinde alt kayıt bulunamadı.' };
  if (names.size === 1 && fields.size > 1) fields.delete('#öğe');
  const keys = Array.from(fields);
  const result = csvWriter();
  result.row(keys);
  await xmlRecords(
    file,
    encoding,
    (n, total) => progress(n + total, 2 * total),
    (row) => result.row(keys.map((k) => row.get(k))),
  );
  return { blob: result.finish() };
}

// Read just the ZIP central directory, then stream only the relevant document
// parts. For ordinary archives the user chooses a specific text member or
// just the directory. No filename is ever treated as a filesystem path.
class FileReaderRange extends Reader {
  constructor(file) {
    super();
    this.file = file;
    this.size = file.size;
  }
  async readUint8Array(offset, length) {
    const bytes = await this.file.slice(offset, Math.min(this.size, offset + length)).arrayBuffer();
    return new Uint8Array(bytes);
  }
}
async function paragraphs(entry, odf, visit) {
  const parser = xml();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let paragraph,
    textDepth = 0;
  parser.on('opentag', ({ name }) => {
    const tag = name.split(':').at(-1);
    if (tag === 'p' || (odf && tag === 'h')) paragraph = '';
    if (paragraph == null) return;
    if (tag === 't') textDepth++;
    if (tag === 'tab') paragraph += '\t';
    if (tag === 'br' || tag === 'line-break') paragraph += '\n';
    if (odf && tag === 's') paragraph += ' ';
  });
  const capture = (v) => {
    if (paragraph != null && (odf || textDepth)) paragraph += v;
  };
  parser.on('text', capture);
  parser.on('cdata', capture);
  parser.on('closetag', ({ name }) => {
    const tag = name.split(':').at(-1);
    if (tag === 't' && textDepth) textDepth--;
    if (tag === 'p' || (odf && tag === 'h')) {
      if (paragraph?.trim()) visit(paragraph);
      paragraph = null;
    }
  });
  if (entry.encrypted) throw new Error('Şifreli belge');
  await entry.getData(
    new WritableStream({
      write(bytes) {
        parser.write(decoder.decode(bytes, { stream: true }));
      },
    }),
    { checkSignature: true },
  );
  parser.write(decoder.decode()).close();
}

async function archive(file, progress, choice) {
  const zip = new ZipReader(new FileReaderRange(file), { useWebWorkers: false });
  try {
    const entries = await zip.getEntries();
    const byPath = new Map(entries.map((e) => [e.filename, e]));
    const mime = byPath.get('mimetype');
    let type = '';
    if (mime && !mime.encrypted && mime.uncompressedSize <= 256 && mime.compressedSize <= 1024) {
      type = new TextDecoder().decode(await mime.getData(new Uint8ArrayWriter()));
    }
    if (
      byPath.has('xl/workbook.xml') ||
      byPath.has('xl/workbook.bin') ||
      byPath.has('Index/Document.iwa') ||
      type.includes('opendocument.spreadsheet')
    )
      return { next: 'excel' };
    const writer = csvWriter();
    const odf = type.includes('opendocument.text') || type.includes('opendocument.presentation');
    const pages = entries
      .filter((e) => /^ppt\/slides\/slide\d+\.xml$/.test(e.filename))
      .sort((a, b) => a.filename.localeCompare(b.filename, 'en', { numeric: true }));
    const doc = byPath.get(odf ? 'content.xml' : 'word/document.xml');
    if (doc || pages.length) {
      const sources = doc ? [doc] : pages;
      writer.row([doc ? 'Paragraf' : 'Slayt', 'Metin']);
      let n = 0;
      for (const [i, part] of sources.entries()) {
        await paragraphs(part, odf, (text) => {
          n++;
          writer.row([doc ? n : i + 1, text]);
        });
        progress(i + 1, sources.length);
      }
      return n ? { blob: writer.finish() } : { issue: 'Belgede okunabilir metin bulunamadı.' };
    }
    const options = entries.filter(
      (e) =>
        !e.directory &&
        !e.encrypted &&
        e.uncompressedSize &&
        !e.filename.startsWith('__MACOSX/') &&
        /\.(csv|tsv|psv|txt|log|jsonl?|ndjson|xml)$/i.test(e.filename),
    );
    const choices = options.length ? ['Dosya listesi', ...options.map((e) => e.filename)] : [];
    const meta = { choices, archive: true, choice };
    if (choices.length && choice == null) return meta;
    if (choice > 0) {
      const entry = options[choice - 1];
      // A native stream avoids an opaque-origin Blob URL probe inside
      // WebKit workers. Preserve the byte chunks, never a decoded string.
      const chunks = [];
      let size = 0;
      await entry.getData(
        new WritableStream({
          write(chunk) {
            size += chunk.byteLength;
            if (size > entry.uncompressedSize) throw new Error('Geçersiz arşiv boyutu.');
            chunks.push(new Blob([chunk]));
            progress(size, entry.uncompressedSize, 'Dosya açılıyor');
          },
        }),
        { checkSignature: true },
      );
      if (size !== entry.uncompressedSize) throw new Error('Dosya eksik okundu.');
      return { ...meta, member: new Blob(chunks), name: entry.filename };
    }
    writer.row(['Arşiv yolu', 'Boyut (bayt)', 'Sıkıştırılmış (bayt)', 'Şifreli']);
    for (const entry of entries) {
      writer.row([
        entry.filename,
        entry.uncompressedSize,
        entry.compressedSize,
        entry.encrypted ? 'Evet' : 'Hayır',
      ]);
    }
    return { ...meta, blob: writer.finish() };
  } finally {
    await zip.close();
  }
}

serveReader(async (file, { kind, encoding, choice }, progress) =>
  kind === 'xml' ? readXml(file, encoding, progress) : archive(file, progress, choice),
);
