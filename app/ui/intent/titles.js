// The sentences people read before anything happens.
import { DETECTORS } from '../../engine/detect.js';
import {
  capitalize,
  endingFor,
  inflect,
  listOf,
  nameOf,
  numberWith,
  formatNumber,
  quote,
  uncapitalize,
} from './turkish.js';

const POSSESSED = /l[ae]r[ıi]$/;
/** "E-postaları", "Kimlik numaralarını", "E-postalara" */
export const categoryWith = ({ plural }, form) =>
  plural + endingFor(plural, form, { possessive: POSSESSED.test(plural) });

export const categoryNames = (flags, form) =>
  DETECTORS.filter(({ flag }) => flags & flag)
    .map((detector) => (form ? categoryWith(detector, form) : detector.plural))
    .map((name, i) => (i ? uncapitalize(name) : name));
/** "e-postalar, telefonlar ve IBAN’lar" for the middle of a sentence. */
export const categoryList = (flags) => listOf(categoryNames(flags).map(uncapitalize));

const FORMS = { acc: 'nu', dat: 'na', loc: 'nda', abl: 'ndan', gen: 'nun', nom: '' };
const MANY = { acc: 'nı', dat: 'na', loc: 'nda', abl: 'ndan', gen: 'nın', nom: '' };
const BARE = { acc: 'u', dat: 'a', loc: 'da', abl: 'dan', gen: 'un', nom: '' };
/** "Kaynak sütununu", "Kaynak ve Sayfa sütunlarını", and "3. sütunu" for a column without a name. */
export function columnsWith(names, form = 'acc') {
  if (names.length > 3) return `${names.length} sütun${BARE[form]}`;
  const unnamed = names.length === 1 && /^Sütun (\d+)$/.exec(names[0]);
  if (unnamed) return `${unnamed[1]}. sütun${BARE[form]}`;
  const listed = listOf(names.map((name) => nameOf(name)));
  return names.length > 1 ? `${listed} sütunları${MANY[form]}` : `${listed} sütunu${FORMS[form]}`;
}

const MODES = {
  full: ['acc', 'tam maskele'],
  partial: ['acc', 'kısmen göster'],
  alias: ['dat', 'takma ad ver'],
};
/** `subject` writes the thing to mask in a case. Without a mode the title just says "maskele". */
export function maskTitle(subject, mode) {
  const [form, verb] = MODES[mode] ?? ['acc', 'maskele'];
  return `${subject(form)} ${verb}`;
}

const values = (list) =>
  listOf(
    list.slice(0, 4).map((value) => quote(value)),
    'veya',
  ) + (list.length > 4 ? ` ve ${list.length - 4} değer daha` : '');
/** One condition as an attribute: "Kaynak sütunu Google olan". */
export function describe({ op, value, values: many, to, all }, name, type) {
  const inside = columnsWith([name], 'nom');
  const within = columnsWith([name], 'loc');
  const list = many ?? [value];
  const plain = (number) => {
    const text = formatNumber(Number(number));
    // Years and codes are written the way they stand in the table.
    return (type?.unit === '%' ? '%' : '') + (type?.plain ? text.replaceAll('.', '') : text);
  };
  const number = (form) => numberWith(Number(value), form, plain(value));
  switch (op) {
    case 'in':
      return `${inside} ${values(list)} olan`;
    case 'out':
      return `${inside} ${values(list)} olmayan`;
    case 'contains':
      return `${within} ${quoted(list, 'veya')} geçen`;
    case 'excludes':
      return `${within} ${quoted(list, 'veya')} geçmeyen`;
    case 'starts':
      return `${inside} ${quoted(list, 'veya')} ile başlayan`;
    case 'ends':
      return `${inside} ${quoted(list, 'veya')} ile biten`;
    case 'empty':
      return `${inside} boş olan`;
    case 'filled':
      return `${inside} dolu olan`;
    case 'not':
      return describe(all[0], name, type).replace(/olan$/, 'olmayan');
    case 'gt':
      return `${inside} ${number('abl')} büyük olan`;
    case 'gte':
      return `${inside} en az ${plain(value)} olan`;
    case 'lt':
      return `${inside} ${number('abl')} küçük olan`;
    case 'lte':
      return `${inside} en çok ${plain(value)} olan`;
    default:
      return Number(value) === Number(to)
        ? `${inside} ${plain(value)} olan`
        : `${inside} ${plain(value)} ile ${plain(to)} arasında olan`;
  }
}
const PRESENT = { number: 'sayı', date: 'tarih' };
/** "Durum sütunu dolu olup İptal olmayan": rows are deleted for what a cell says, never because it is empty. */
export function describePresent(say, { op, all }, name, type) {
  if (!['out', 'excludes', 'not'].includes(op)) return say;
  if (op === 'excludes') return say.replace(columnsWith([name], 'loc'), (own) => `${own} bir değer olup`);
  const measures = op === 'not' && all.every((own) => own.op !== 'in');
  return say.replace(columnsWith([name], 'nom'), (own) => `${own} ${(measures && PRESENT[type?.kind]) || 'dolu'} olup`);
}
const quoted = (list, link) =>
  listOf(
    list.map((value) => `“${String(value).trim()}”`),
    link,
  );

/** Several attributes in a row share their last word when it is the same: "A dolu ve B boş olan". */
export function joinAttributes(attributes) {
  if (attributes.length > 1 && attributes.every((text) => text.endsWith(' olan')))
    return listOf(attributes.map((text, i) => (i < attributes.length - 1 ? text.slice(0, -5) : text)));
  return listOf(attributes);
}

/** "E-postaları maskele" and "Boş satırları çıkar" as one sentence; column names keep their capitals. */
export function joinTitles(titles, names) {
  const proper = (title) =>
    title.startsWith('Excel') ||
    names.some((name) => [' sütun', ' ve ', ', '].some((next) => title.startsWith(nameOf(name) + next)));
  return listOf(titles.map((title, i) => (i && !proper(title) ? uncapitalize(title) : title)));
}

/** Remarks as one line: "Yıl: 2025, sütun: Tarih". */
export const joinNotes = (notes) =>
  notes.reduce((all, note) => {
    if (!all) return note;
    if (all.endsWith('.')) return `${all} ${note}`;
    return note.endsWith('.') ? `${all}. ${note}` : `${all}, ${uncapitalize(note)}`;
  }, '') || undefined;

export { capitalize, inflect, listOf, nameOf, quote };
