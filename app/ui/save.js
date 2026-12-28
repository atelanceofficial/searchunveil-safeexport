// Gets finished bytes out of the page: into a download or into the clipboard. It never writes to a file on the disk by
// itself. The save dialog of a browser would empty the original at once if somebody chose it there.
import { FORMATS } from '../engine/formats/index.js';
import { seal } from '../engine/vault.js';
import { safeName } from './format.js';

export const formatOf = (key) => FORMATS.find((own) => own.key === key);
/** What happens to a cell that a spreadsheet could take for a formula. */
const GUARDS = {
  csv: 'CSV’de başlarına kesme işareti eklenir. Bu, formül olarak çalışma riskini azaltır ama tümüyle kaldırmaz.',
  xlsx: 'Excel dosyasına metin olarak yazılırlar ve formül olarak çalışmazlar.',
  html: 'Web sayfasında metin olarak işaretlenirler. Bu, sayfa Excel’de açılırsa formül olarak çalışma riskini azaltır ama tümüyle kaldırmaz.',
};
export const isCalculated = (format) => format in GUARDS;
export const guardText = (format) =>
  GUARDS[format] ?? `${formatOf(format).title} çıktısında oldukları gibi kalırlar. Dosya sonradan bir hesap tablosuna aktarılırsa formül olarak çalışabilirler.`;

/** The copy goes out the way the file came in. A document with a table in it goes on in a spreadsheet. */
const SUITABLE = { excel: 'xlsx', web: 'xlsx', dif: 'xlsx', pdf: 'xlsx', zip: 'xlsx', json: 'json', jsonl: 'jsonl' };
/** `info` is what `sniff` has found, if anything. */
export function suitable(info, delimiter) {
  const format = info?.isBook ? 'xlsx' : SUITABLE[info?.kind];
  return format ? { format, delimiter: ',' } : { format: 'csv', delimiter };
}

const LARGE = 196608;
const LOCK_LIMIT = 512 * 1024 * 1024;

/** Addresses of files that were handed over; each keeps its file in memory until it is taken back. */
const given = new Set();
function takeBack(url) {
  URL.revokeObjectURL(url);
  given.delete(url);
}
export const letGo = () => given.forEach(takeBack);

/** Returns the size of the file. */
export function hand(parts, name, type) {
  const blob = new Blob(parts, { type });
  const url = URL.createObjectURL(blob);
  given.add(url);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // Safari may ask first whether this page may download anything.
  setTimeout(takeBack, 120000, url);
  return blob.size;
}

/** Only tables read from a file on disk take long enough to need a progress screen. */
export const isLarge = (table) => !table.memory && (table.file?.size ?? 0) > LARGE;

/** Runs the export and keeps the result as a list of blobs, so that large files do not fill the memory. */
export async function collect(host, table, { format, options }, run = {}) {
  const parts = [];
  let held = [];
  let size = 0;
  const flush = () => {
    if (held.length) parts.push(new Blob(held));
    held = [];
    size = 0;
  };
  const result = await host.run(
    'export',
    { table, format, options },
    {
      ...run,
      write(bytes) {
        held.push(bytes);
        size += bytes.length;
        if (size > 8 * 1024 * 1024) flush();
      },
    },
  );
  flush();
  // A browser without room for them says nothing and drops the download; reading the last byte tells in time.
  await new Blob(parts)
    .slice(-1)
    .arrayBuffer()
    .catch(() => {
      throw new Error('Tarayıcıda bu büyüklükte bir kopyaya yer yok. Diskte yer açın, gizli penceredeyseniz normal pencerede deneyin.');
    });
  return { ...result, parts };
}

/** Encrypts a finished export; `about` travels inside the encrypted part. */
export async function lock({ parts, size, sha256 }, { password, about }, run) {
  if (size > LOCK_LIMIT) throw new Error('Parolayla kilitlenen dosya en çok 512 MB olabilir.');
  async function* chunks() {
    for (const part of parts) {
      const reader = part.stream().getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        yield value;
      }
    }
  }
  return seal({
    chunks: chunks(),
    meta: { ...about, size, sha256 },
    password,
    signal: run.signal,
    progress: (done) => run.progress?.(done, size, 'Şifreleniyor'),
  });
}

export const NO_CLIPBOARD = 'Tarayıcı panoya izin vermedi. Metni seçip elle kopyalayın.';
/** Resolves false when the browser refuses; the text can still be selected by hand then. */
export async function copyText(text) {
  const { clipboard } = navigator;
  if (!clipboard) return false;
  try {
    if (typeof text !== 'string' && clipboard.write && globalThis.ClipboardItem) {
      // Safari only accepts a promise that was handed over during the click.
      const own = text.then((content) => new Blob([content], { type: 'text/plain' }));
      // The clipboard looks at it late; until then a failure would pass for one that nobody expects.
      own.catch(() => {});
      await clipboard.write([new ClipboardItem({ 'text/plain': own })]);
    } else await clipboard.writeText(await text);
    return true;
  } catch (error) {
    // A failure of the text itself is not a refusal of the clipboard.
    if (typeof text !== 'string') await text;
    if (error?.name === 'AbortError') throw error;
    return false;
  }
}

export const cleanName = (name, extension) => {
  const bare = name.trim().replace(new RegExp(`\\.(${extension}|csv|xlsx|json|jsonl|sql|md|html)$`, 'i'), '');
  return safeName(bare);
};
/** The fonts of this page, for the documents it writes. */
export const fontCss = () =>
  [...document.styleSheets]
    .flatMap((sheet) => [...sheet.cssRules])
    .filter((rule) => rule instanceof CSSFontFaceRule)
    .map((rule) => rule.cssText)
    .join('\n');
