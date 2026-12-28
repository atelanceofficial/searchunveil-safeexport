// The next sensible step for the open table, worked out from what the engine has counted.
import { ALL, DETECTORS } from '../engine/detect.js';
import { FULL } from '../engine/mask.js';
import { columnName } from '../engine/table.js';
import { listed, num } from './format.js';

/** The cells that are still open: `column * 4096 + flag` → how many. Headings are among them. */
export function openPlaces(table) {
  const open = new Map();
  if (!table?.pendingCount) return open;
  const { audit, options } = table;
  const settled = options.personal | options.allowed;
  for (const [key, count] of audit.places) {
    const column = Math.floor(key / 4096);
    if (!(settled & key % 4096) && !options.masks.has(column) && !options.allowedColumns.has(column)) open.set(key, count);
  }
  return open;
}
/** Categories that still have open cells, most frequent first. */
export function openKinds(table) {
  const counts = new Map();
  for (const [key, count] of openPlaces(table)) counts.set(key % 4096, (counts.get(key % 4096) ?? 0) + count);
  return DETECTORS.filter(({ flag }) => counts.has(flag))
    .map((kind) => ({ ...kind, count: counts.get(kind.flag) }))
    .sort((a, b) => b.count - a.count);
}

/** No list knows every name, so somebody has to read the running text: the columns where people are likely to be named, or else all of them. */
export function toRead({ prose, options }) {
  const own = prose.filter(({ column }) => !options.allowedColumns.has(column));
  const likely = own.filter((one) => one.likely);
  return likely.length ? likely : own;
}
export const likelyNamed = (table) => toRead(table).filter(({ likely }) => likely).map(({ column }) => column);
/** "“Not” sütununu", or their number when there are more of them. `brief` is for a line that must not be cut. */
export function textColumns(table, columns, brief = false) {
  if (columns.length > (brief ? 1 : 2)) return `${num(columns.length)} metin sütununu`;
  const most = brief ? 14 : 40;
  const names = columns.map((column) => columnName(table, column)).map((name) => `“${name.length > most ? name.slice(0, most - 1).trimEnd() + '…' : name}”`);
  return `${listed(names)} ${columns.length > 1 ? 'sütunlarını' : 'sütununu'}`;
}
export const readingText = (table, columns, brief) => (columns.length ? `${textColumns(table, columns, brief)} ${brief ? '' : 'bir de siz '}okuyun` : '');

/** Masks kinds wherever they are, and in full the columns that no list could check. */
export const maskFlags = (flags, columns = []) => (options) => ({
  ...options,
  personal: options.personal | flags,
  allowed: options.allowed & ~flags,
  ...(columns.length && { masks: new Map([...options.masks, ...columns.map((column) => [column, FULL])]) }),
});

/** The change after which nothing is open any more. */
export const maskAll = (table, columns) => ({ patch: maskFlags(openKinds(table).reduce((sum, { flag }) => sum | flag, 0) || ALL, columns) });

/** One suggestion or null, most important first. Open personal data is not among them: the status asks for it already. */
export function adviseOn({ table, repeats }) {
  if (!table || table.pendingCount) return null;
  const { audit, options } = table;
  if (repeats) return { id: 'advice-unique', kind: 'change', title: `Tekrar eden ${num(repeats)} satırı çıkar`, patch: (own) => ({ ...own, unique: true }) };
  if (audit.blank && !options.dropEmpty)
    return { id: 'advice-blank', kind: 'change', title: `${num(audit.blank)} boş satırı çıkar`, patch: (own) => ({ ...own, dropEmpty: true }) };
  if (audit.spaces && !options.trim)
    return { id: 'advice-trim', kind: 'change', title: `${num(audit.spaces)} hücrenin kenar boşluğunu kırp`, patch: (own) => ({ ...own, trim: true }) };
  return null;
}
