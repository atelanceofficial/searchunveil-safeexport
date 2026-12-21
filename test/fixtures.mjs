// Synthetic documents, generated locally. Keep real user files out of tests.
import xlsx from 'xlsx';
import { ZipWriter, Uint8ArrayWriter, TextReader } from '@zip.js/zip.js/lib/zip-core-native.js';

export function workbook(type = 'xlsx', multi = false) {
  const book = xlsx.utils.book_new();
  for (const name of multi ? ['Ocak', 'Şubat'] : ['İller']) {
    const sheet = xlsx.utils.aoa_to_sheet([
      ['İl', 'Kod', 'Not'],
      [name === 'Ocak' ? 'Bursa' : 'İzmir', '001', '=3+4'],
      ['Ankara', '002', 'arda@example.test'],
    ]);
    xlsx.utils.book_append_sheet(book, sheet, name);
  }
  return xlsx.write(book, { bookType: type, type: 'buffer', compression: true });
}

export async function zip(files) {
  const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
  for (const [name, text] of Object.entries(files))
    await writer.add(name, new TextReader(text), { level: name === 'mimetype' ? 0 : 6 });
  return Buffer.from(await writer.close());
}

export function pdf(text = 'Hello Atelance') {
  const stream = 'BT /F1 12 Tf 50 120 Td (' + text + ') Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 500 300] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let data = '%PDF-1.4\n';
  let table = 'xref\n0 6\n0000000000 65535 f \n';
  for (const [i, value] of objects.entries()) {
    table += String(data.length).padStart(10, '0') + ' 00000 n \n';
    data += i + 1 + ' 0 obj\n' + value + '\nendobj\n';
  }
  return Buffer.from(
    data + table + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + data.length + '\n%%EOF\n',
  );
}

export const docx = () =>
  zip({
    'word/document.xml':
      '<w:document xmlns:w="urn:word"><w:body><w:p><w:r><w:t>Merhaba </w:t></w:r><w:r><w:t>Çağrı &amp; İpek</w:t></w:r></w:p><w:p><w:r><w:t>=12</w:t></w:r></w:p></w:body></w:document>',
  });
export const image = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
  'base64',
);
export const xml =
  '<items><item id="001"><Ad>İpek</Ad><Not>selam</Not></item><item id="002"><Ad>Öykü</Ad><Not>=2</Not></item></items>';
export const dataFile = (name, data, mimeType = 'application/octet-stream') => ({
  name,
  mimeType,
  buffer: Buffer.from(data),
});
