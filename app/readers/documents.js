// Documents, web pages, XML and ZIP. Nothing here is ever attached to the page as markup.
import { Reader, ZipReader, Uint8ArrayWriter } from '@zip.js/zip.js/lib/zip-core-native.js';
import { decodeMarkup } from '../engine/letters.js';
import { sizeOf } from '../engine/size.js';
import { chunks, csvWriter, serveReader } from './common.js';
import { readOffice, xml } from './office.js';
import { mergedNotes } from './merged.js';
import { choicesOf, count, difRows, likely, stacked, tablesOf } from './web.js';

/** Each direct child of the document element is a record. Attributes get an @, nested values get a path. */
async function xmlRecords(file, encoding, progress, visit) {
  const parser = xml();
  const path = [];
  const nodes = [];
  let row;
  function put(key, value) {
    if (row.has(key)) row.set(key, row.get(key) + '\n' + value);
    else row.set(key, value);
  }
  parser.on('opentag', ({ name, attributes }) => {
    path.push(name);
    const space = attributes['xml:space'];
    nodes.push({ text: '', preserve: space === 'preserve' || (space !== 'default' && !!nodes.at(-1)?.preserve) });
    if (path.length === 2) row = new Map([['#öğe', name]]);
    if (row) for (const [key, value] of Object.entries(attributes)) put([...path.slice(2), '@' + key].join('/'), value);
  });
  parser.on('text', (value) => {
    if (row) nodes.at(-1).text += value;
  });
  parser.on('cdata', (value) => {
    if (!row) return;
    const node = nodes.at(-1);
    node.text += value;
    node.cdata = true;
  });
  parser.on('closetag', () => {
    const { text, preserve, cdata } = nodes.pop();
    if (row && text && (preserve || cdata || text.trim())) put(path.slice(2).join('/') || '#metin', text);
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
  const fields = new Set();
  const names = new Set();
  await xmlRecords(
    file,
    encoding,
    (done, total) => progress(done, 2 * total),
    (row) => {
      names.add(row.get('#öğe'));
      for (const key of row.keys()) fields.add(key);
    },
  );
  if (!fields.size) return { issue: 'Bu XML dosyasında tabloya dönüşecek veri yok.' };
  if (names.size === 1 && fields.size > 1) fields.delete('#öğe');
  const keys = Array.from(fields);
  const result = csvWriter();
  result.row(keys);
  await xmlRecords(
    file,
    encoding,
    (done, total) => progress(done + total, 2 * total),
    (row) => result.row(keys.map((key) => row.get(key))),
  );
  return { blob: result.finish() };
}

const LIMIT = 2e8;
/** The tables of a web page that calls itself a workbook. More than one is a question, like the sheets of a workbook. */
async function readWeb(file, progress, choice) {
  const html = decodeMarkup(new Uint8Array(await file.arrayBuffer()));
  const about = {};
  const tables = tablesOf(html, (done, total) => progress(done, total, 'Tablo okunuyor'), about);
  if (!tables.length) return { issue: 'Bu dosyanın içi bir web sayfası ve sayfada tablo yok. Excel’de açılıyorsa orada .xlsx olarak kaydedip yeniden açın.' };
  const choices = choicesOf(tables);
  if (tables.length > 1 && choice == null) return { choices, choice: likely(tables) };
  const index = choice ?? 0;
  const { rows, width, hidden, cut, again, isHidden, spread } = tables[index] ?? stacked(tables);
  if (rows.length * width > LIMIT) return { choices, choice: index, issue: 'Bu tablo tarayıcıda açılamayacak kadar geniş. Excel’de gereken bölümü ayrı bir dosyaya kaydedip onu açın.' };
  const out = csvWriter();
  for (const row of rows) out.row(Array.from({ length: width }, (_, i) => row[i]));
  const notes = mergedNotes(spread);
  if (cut) notes.push({ note: `Sayfanın göstermediği metinler alınmadı (${count(cut)} hücre).`, done: `sayfanın göstermediği metinler alınmadı (${count(cut)} hücre)` });
  if (isHidden && tables.length === 1) notes.push({ note: 'Sayfa bu tabloyu göstermiyor. Yine de açıldı.', done: 'sayfanın göstermediği tablo açıldı' });
  if (again) notes.push({ done: `${again === 1 ? 'yinelenen başlık satırı' : `yinelenen ${count(again)} başlık satırı`} alınmadı` });
  if (about.isMore) notes.push({ done: 'tablonun dışındaki yazılar alınmadı' });
  return { blob: out.finish(), choices, choice: index, hidden: hidden.rows.length || hidden.columns.length ? hidden : undefined, notes };
}

async function readDif(file) {
  const rows = difRows(decodeMarkup(new Uint8Array(await file.arrayBuffer())));
  const width = rows.reduce((most, row) => Math.max(most, row.length), 0);
  const out = csvWriter();
  for (const row of rows) out.row(Array.from({ length: width }, (_, i) => row[i]));
  return { blob: out.finish() };
}

/** Reads only the ranges the ZIP reader asks for. No name inside an archive is ever used as a path on disk. */
class FileRange extends Reader {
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

async function archive(file, progress, choice) {
  const zip = new ZipReader(new FileRange(file), { useWebWorkers: false });
  try {
    const entries = await zip.getEntries();
    const byPath = new Map(entries.map((entry) => [entry.filename, entry]));
    const mime = byPath.get('mimetype');
    let type = '';
    if (mime && !mime.encrypted && mime.uncompressedSize <= 256 && mime.compressedSize <= 1024)
      type = new TextDecoder().decode(await mime.getData(new Uint8ArrayWriter()));
    if (
      byPath.has('xl/workbook.xml') ||
      byPath.has('xl/workbook.bin') ||
      byPath.has('Index/Document.iwa') ||
      type.includes('opendocument.spreadsheet')
    )
      return { next: 'excel' };
    const office = await readOffice(entries, byPath, type, progress, choice);
    if (office) return office;
    const members = entries.filter(
      (entry) =>
        !entry.directory &&
        !entry.encrypted &&
        entry.uncompressedSize &&
        !entry.filename.startsWith('__MACOSX/') &&
        /\.(csv|tsv|psv|txt|log|jsonl?|ndjson|xml)$/i.test(entry.filename),
    );
    const choices = members.length ? ['Dosya listesi', ...members.map((entry) => entry.filename)] : [];
    const meta = { choices, archive: true, choice };
    if (choices.length && choice == null) return meta;
    if (choice > 0) {
      const entry = members[choice - 1];
      // Keeps the byte chunks, never one decoded string. A stream also avoids a Blob URL that WebKit workers refuse.
      const parts = [];
      let size = 0;
      await entry.getData(
        new WritableStream({
          write(chunk) {
            size += chunk.byteLength;
            if (size > entry.uncompressedSize) throw new Error('Geçersiz arşiv boyutu.');
            parts.push(new Blob([chunk]));
            progress(size, entry.uncompressedSize, 'Dosya açılıyor');
          },
        }),
        { checkSignature: true },
      );
      if (size !== entry.uncompressedSize) throw new Error('Dosya eksik okundu.');
      return { ...meta, member: new Blob(parts), name: entry.filename };
    }
    const writer = csvWriter();
    writer.row(['Dosya adı', 'Boyut', 'Sıkıştırılmış boyut', 'Parolalı']);
    for (const entry of entries)
      writer.row([
        entry.filename,
        sizeOf(entry.uncompressedSize),
        sizeOf(entry.compressedSize),
        entry.encrypted ? 'Evet' : 'Hayır',
      ]);
    return { ...meta, blob: writer.finish() };
  } finally {
    await zip.close();
  }
}

const READERS = {
  xml: (file, { encoding }, progress) => readXml(file, encoding, progress),
  web: (file, { choice }, progress) => readWeb(file, progress, choice),
  dif: readDif,
  zip: (file, { choice }, progress) => archive(file, progress, choice),
};
serveReader((file, config, progress) => READERS[config.kind](file, config, progress));
