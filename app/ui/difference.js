// Says what separates two states of the table, from real counts: as a prediction, as history, and without any name in it.
import { DETECTORS } from '../engine/detect.js';
import { columnName, countHits, dataRows, movedRows, outputType } from '../engine/table.js';
import { wayTitles } from './conditions.js';
import { listed, lower, num, totalsText } from './format.js';
import { capitalize } from './intent/turkish.js';

const same = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const names = (table, columns) =>
  columns.length > 2 ? `${num(columns.length)} sütun` : listed(columns.map((column) => columnName(table, column)));
const quoted = (text) => `“${text.length > 40 ? text.slice(0, 39).trimEnd() + '…' : text}”`;

function changedColumns(before, after, field) {
  const all = new Set([...before[field].keys(), ...after[field].keys()]);
  return [...all].filter((column) => !equal(before[field].get(column), after[field].get(column)));
}
/** Cells written by hand that differ between the two, and how many of them are headings. */
function countEdits(before, after) {
  if (before.edits === after.edits) return { cells: 0, headings: 0 };
  let cells = 0;
  let headings = 0;
  for (const id of new Set([...before.edits.keys(), ...after.edits.keys()])) {
    const [a, b] = [before.edits.get(id), after.edits.get(id)];
    if (a === b) continue;
    for (const column of new Set([...(a?.keys() ?? []), ...(b?.keys() ?? [])]))
      if (a?.get(column) !== b?.get(column))
        if (!id && after.options.hasHeaders) headings++;
        else cells++;
  }
  return { cells, headings };
}
/** The replacements that are new, each with the number of cells it changes. */
const newRules = (before, after) =>
  after.options.replace.flatMap((rule, i) =>
    before.options.replace.some((own) => equal(own, rule)) ? [] : [{ ...rule, count: after.audit.rules.get(i) ?? 0 }],
  );

/**
 * Rows that a new condition moved, or left where they were, only because nobody can read the cell it asks about:
 * "2 satırda Tutar okunamadı". Without this "9.500 TL + KDV" would be missing among the amounts over 5.000.
 */
function unreadText(before, after, stays, plain) {
  const found = [...after.audit.unread]
    .filter(([key, count]) => key % 2 === Number(stays) && count > (before.audit.unread.get(key) ?? 0))
    .map(([key, count]) => ({ name: columnName(after, key >> 1), count }));
  if (!found.length) return '';
  if (plain) return `${num(found.reduce((sum, { count }) => sum + count, 0))} satırda değer okunamadı`;
  return `${listed(found.map(({ name, count }) => `${num(count)} satırda ${name}`))} okunamadı`;
}

/**
 * `[{ will, done, plain, head, aside }]`, most important first; empty when nothing changes. `plain` is for documents that
 * leave with the copy: it names no column and quotes no value. `head` and `aside` are `will` in two parts, for a heading
 * with a line below it.
 */
export function difference(before, after) {
  const out = [];
  const say = (will, done, plain = done, { head = will, aside = '' } = {}) => out.push({ will, done, plain, head, aside });
  const from = before.options;
  const to = after.options;

  const masked = after.maskedCount - before.maskedCount;
  const rules = from.personal !== to.personal || from.mode !== to.mode || changedColumns(from, to, 'masks').length > 0;
  if (rules && masked > 0) {
    const added = to.personal & ~from.personal;
    const kinds = DETECTORS.filter(({ flag }) => flag & added);
    const what = kinds.length === 1 && countHits(after.audit, added) === masked ? lower(kinds[0].title) : 'hücre';
    say(`${num(masked)} ${what} maskelenecek`, `${num(masked)} ${what} maskelendi`);
  } else if (rules && masked < 0) say(`${num(-masked)} hücrenin maskesi kalkacak`, `${num(-masked)} hücrenin maskesi kaldırıldı`);
  else if (rules && after.maskedCount) say('Maske biçimi değişecek', 'Maske biçimi değiştirildi');

  if (from.hasHeaders === to.hasHeaders) {
    const { gone, back, goneTotals, backTotals } = movedRows(before, after);
    const rows = (count, totals) =>
      count ? `${num(count)} satır${totals ? ` ve ${totalsText(totals)}` : ''}` : totals ? `${num(totals)} toplam satırı` : '';
    const lost = rows(gone, goneTotals);
    const found = rows(back, backTotals);
    const inBrackets = (text) => text && ` (${text})`;
    const unread = (stays, plain) => inBrackets(unreadText(before, after, stays, plain));
    const will = (note) =>
      lost
        ? `${lost} çıkarılacak${note(false)}, ${found && `${found} geri gelecek, `}${num(dataRows(after))} satır kalacak${note(true)}`
        : `${found} geri gelecek${note(false)}`;
    const done = (plain) =>
      lost
        ? `${lost} çıkarıldı${unread(false, plain)}${found && `, ${found} geri geldi`}${unread(true, plain) && `, ${num(dataRows(after))} satır kaldı${unread(true, plain)}`}`
        : `${found} geri geldi${unread(false, plain)}`;
    if (lost || found)
      say(will(unread), done(false), done(true), {
        head: will(() => ''),
        aside: [false, true].map((stays) => unreadText(before, after, stays)).filter(Boolean).join(', '),
      });
  }

  const hidden = from.columns.filter((column) => !to.columns.includes(column));
  const added = to.columns.filter((column) => !from.columns.includes(column));
  if (hidden.length) say(`${names(before, hidden)} gizlenecek`, `${names(before, hidden)} gizlendi`, `${num(hidden.length)} sütun gizlendi`);
  if (added.length) say(`${names(after, added)} geri gelecek`, `${names(after, added)} geri geldi`, `${num(added.length)} sütun geri geldi`);
  if (!hidden.length && !added.length && !same(from.columns, to.columns)) say('Sütunların sırası değişecek', 'Sütunların sırası değişti');

  if (!equal(from.sort, to.sort)) {
    if (to.sort) {
      const { column, descending } = to.sort;
      const way = wayTitles(outputType(after, column))[Number(!!descending)];
      const own = after.totalRows;
      say(`${num(dataRows(after) - own)} satır sıralanacak${own ? `, ${totalsText(own)} altta kalacak` : ''}`, `${columnName(after, column)}, ${way[1] === '’' ? way : lower(way)} sıralandı`, 'Satırlar sıralandı');
    } else say('Satırlar dosyadaki sırasına dönecek', 'Sıralama kaldırıldı');
  }

  if (from.trim && !to.trim) say('Kenar boşlukları geri gelecek', 'Kenar boşlukları geri geldi');
  else if (!from.trim && to.trim && before.audit.spaces)
    say(`${num(before.audit.spaces)} hücrenin kenar boşluğu kırpılacak`, `${num(before.audit.spaces)} hücrenin kenar boşluğu kırpıldı`);

  const reshaped = changedColumns(from, to, 'transforms');
  if (reshaped.length)
    say(`${names(after, reshaped)} yeni yazımıyla görünecek`, `${names(after, reshaped)} yeni yazımına çevrildi`, `${num(reshaped.length)} sütunun yazımı değiştirildi`);
  const reread = changedColumns(from, to, 'readings');
  if (reread.length)
    say(`${names(after, reread)} farklı okunacak`, `${names(after, reread)} farklı okundu`, `${num(reread.length)} sütun farklı okundu`);
  if (!equal(from.replace, to.replace)) {
    const fresh = newRules(before, after);
    const count = fresh.reduce((sum, own) => sum + own.count, 0);
    if (count) say(`${num(count)} hücrede ${fresh.length > 1 ? 'metin' : quoted(fresh[0].find)} değiştirilecek`, `${num(count)} hücrede metin değiştirildi`);
    else if (!fresh.length) say('Metin değişikliği geri alınacak', 'Metin değişikliği geri alındı');
  }
  if (from.hasHeaders !== to.hasHeaders)
    say(to.hasHeaders ? 'İlk satır başlık olacak' : 'İlk satır veri sayılacak', to.hasHeaders ? 'İlk satır başlık yapıldı' : 'İlk satır veri yapıldı');

  const { cells, headings } = countEdits(before, after);
  if (headings) say(`${num(headings)} sütunun adı değişecek`, `${num(headings)} sütunun adı değiştirildi`);
  if (cells) say(`${num(cells)} hücre değişecek`, `${num(cells)} hücre elle değiştirildi`);

  if (!out.length && (from.allowed !== to.allowed || from.allowedColumns !== to.allowedColumns)) {
    const open = before.pendingCount - after.pendingCount;
    if (open > 0) say(`${num(open)} hücre açık bırakılacak`, `${num(open)} hücre açık bırakıldı`);
    else if (open < 0) say(`${num(-open)} hücre için yeniden uyarılacak`, `${num(-open)} hücre için yeniden uyarılıyor`);
  }
  return out;
}

/** Why a change leaves everything as it is. */
export function whyNothing(before, after) {
  const from = before.options;
  const to = after.options;
  const [missing] = newRules(before, after);
  const reason =
    (missing && `${quoted(missing.find)} tabloda geçmiyor`) ||
    (to.trim && !from.trim && 'Kenar boşluğu yok') ||
    (to.dropEmpty && !from.dropEmpty && 'Boş satır yok') ||
    ((to.unique || to.uniqueBy) && !(from.unique || from.uniqueBy) && 'Tekrar eden satır yok') ||
    (to.filters.length > from.filters.length && (['not', 'out', 'excludes'].includes(to.filters.at(-1).op) ? 'Çıkarılacak satır yok' : 'Bütün satırlar bu koşula uyuyor')) ||
    ((to.personal & ~from.personal || to.masks.size > from.masks.size) && 'Maskelenecek hücre yok');
  const unread = unreadText(before, after, true);
  if (reason) return `${reason}${unread && ` (${unread})`}, bir şey değişmez`;
  return unread ? `${unread}, bir şey değişmez` : 'Tablo zaten böyle, bir şey değişmez';
}

/** "5 e-posta maskelenecek ve 2 değişiklik daha" for places with little room. */
export const briefly = (found, field) =>
  found.length > 1
    ? `${found[0][field]} ve ${num(found.length - 1)} değişiklik daha${field === 'done' ? ' yapıldı' : ''}`
    : (found[0]?.[field] ?? '');
/** Every change, one after the other. */
export const fully = (found, field) => found.map((own) => own[field]).join(', ');
export const inWords = (found) => found.map(({ plain }) => capitalize(plain));

export const rowNumber = (table, id) => id + 1 - Number(table.options.hasHeaders);
