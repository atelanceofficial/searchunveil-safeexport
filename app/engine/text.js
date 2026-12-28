// Turkish-aware text matching and the per-column value changes.
import { CLOCK, hasTime, isoDate, plainNumber, readDate, turkishDate } from './values.js';

/** Text reduced to plain lower-case words, as for comparing headings: "Doğum Tarihi" is "dogum tarihi". */
export const plain = (text) =>
  text
    .toLocaleLowerCase('tr')
    .replaceAll('ı', 'i')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Lower case of the plain alphabet, for addresses: INFO@FİRMA.COM is info@firma.com. */
export const lower = (text) => text.toLowerCase().normalize('NFC').replaceAll('i\u0307', 'i');

const HAS_ADDRESS = /@|:\/\/|www\./i;
const ADDRESS = /[^\s\0<>@,;]{1,320}@[^\s\0<>@,;]+|(?:https?:\/\/|www\.)[^\s\0]+/giu;
/** Turkish letters in the words, plain ones in mail and web addresses: ILKER@X.COM must not become ılker@x.com. */
function recase(text, words, address) {
  if (!HAS_ADDRESS.test(text)) return words(text);
  let out = '';
  let at = 0;
  for (const { 0: match, index } of text.matchAll(ADDRESS)) {
    out += words(text.slice(at, index)) + address(match);
    at = index + match.length;
  }
  return out + words(text.slice(at));
}
const small = (text) => text.toLocaleLowerCase('tr');
const large = (text) => text.toLocaleUpperCase('tr');

export const fold = (text) => recase(text.normalize('NFC'), small, lower);

// A "-" stays as it is: with the flag "u" an escaped one is a mistake.
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
/** Case-insensitive in Turkish: i matches İ, ı matches I. In an address all four are one letter. */
export function pattern(find, { whole = false, exactCase = false } = {}) {
  const address = HAS_ADDRESS.test(find);
  let body = '';
  for (const char of find.normalize('NFC')) {
    if (exactCase) body += escape(char);
    else if (address && 'iİıI'.includes(char)) body += '[iİıI]';
    else if ('iİ'.includes(char)) body += '[iİ]';
    else if ('ıI'.includes(char)) body += '[ıI]';
    else {
      const lower = char.toLocaleLowerCase('tr');
      const upper = char.toLocaleUpperCase('tr');
      body += lower === upper || lower.length > 1 || upper.length > 1 ? escape(char) : `[${escape(lower)}${escape(upper)}]`;
    }
  }
  return new RegExp(whole ? `^\\s*${body}\\s*$` : body, 'gu');
}

const titleCase = (text) =>
  small(text)
    .replace(/(^|[\s\-/("'’.]|(?<=\s)\p{P})(\p{L})/gu, (_, before, letter) => before + letter.toLocaleUpperCase('tr'))
    .replace(/(['’])(\p{L})/gu, (_, mark, letter) => mark + letter.toLocaleLowerCase('tr'));

// Works on the digits themselves, so that long numbers are never rounded. Codes with leading zeros stay as they are.
function onNumber(write) {
  return (text, type) => {
    const plain = plainNumber(text, type?.style);
    return plain === null || /^-?0\d/.test(plain) ? text : write(plain, text);
  };
}
const turkishNumber = (plain, text) => {
  const [whole, decimals] = plain.replace('-', '').split('.');
  const digits = whole.replace(/\B(?=(?:\d{3})+$)/g, '.') + (decimals ? ',' + decimals : '');
  // The sign and the unit around the digits stay where they were.
  return text.trim().replace(/\d(?:.*\d)?/s, digits);
};
function onDate(write) {
  return (text, type) => {
    const body = text.trim();
    const value = readDate(body, type?.order);
    if (Number.isNaN(value)) return text;
    // The clock is written as it stands in the cell; a zone is carried along, never converted.
    const [clock, , , fraction, zone = ''] = CLOCK.exec(body) ?? [];
    return write(value, !!clock || hasTime(body)) + (fraction ? '.' + fraction : '') + zone;
  };
}

export const TRANSFORMS = {
  upper: { title: 'BÜYÜK HARF', apply: (text) => recase(text, large, (address) => address.toUpperCase()) },
  lower: { title: 'küçük harf', apply: (text) => recase(text, small, lower) },
  title: { title: 'Baş Harfler Büyük', apply: (text) => recase(text, titleCase, lower) },
  spaces: { title: 'Fazla boşlukları at', apply: (text) => text.trim().replace(/\s+/g, ' ') },
  digits: { title: 'Rakam dışındaki her şeyi sil', apply: (text) => text.replace(/\D/g, '') },
  'number-plain': { title: 'Sayıyı 1234.56 gibi yaz', apply: onNumber((plain) => plain) },
  'number-tr': { title: 'Sayıyı 1.234,56 gibi yaz', apply: onNumber(turkishNumber) },
  'date-iso': { title: 'Tarihi 2025-11-03 gibi yaz', apply: onDate(isoDate) },
  'date-tr': { title: 'Tarihi 03.11.2025 gibi yaz', apply: onDate(turkishDate) },
};

/** How the values of a column are written once a step has run over them. */
export function typeAfter(step, type) {
  if (type?.loose) return { ...type, loose: typeAfter(step, type.loose) };
  if (type?.kind === 'number') {
    if (step === 'number-plain') return { ...type, style: 'en' };
    if (step === 'number-tr') return { ...type, style: 'tr', plain: false };
    if (step === 'digits') return { kind: 'number', style: type.style, plain: true };
  }
  if (type?.kind === 'date') {
    if (step === 'date-iso' || step === 'date-tr') return { ...type, order: 'dmy' };
    if (step === 'digits') return { kind: 'text' };
  }
  return type;
}

/** The replacements that touch a column, each with its place in the list. */
export const rulesFor = (replace, column) =>
  replace.flatMap((rule, index) => {
    if (rule.column != null && rule.column !== column) return [];
    const find = pattern(rule.find, rule);
    return [{ index, apply: (text) => text.replace(find, () => rule.to) }];
  });

/** Builds the change for one column, or returns null when nothing applies. `type` is what the replacements leave. */
export function compileSteps({ replace = [], transforms }, column, type) {
  const steps = rulesFor(replace, column).map(({ apply }) => apply);
  for (const name of transforms?.get(column) ?? []) {
    const { apply } = TRANSFORMS[name] ?? {};
    if (!apply) continue;
    const own = type?.loose ?? type;
    steps.push((text) => apply(text, own));
    type = typeAfter(name, type);
  }
  if (!steps.length) return null;
  return steps.length === 1 ? steps[0] : (text) => steps.reduce((value, step) => step(value), text);
}
