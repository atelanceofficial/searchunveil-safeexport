// Turkish word endings: recognised on typed words, written correctly after names and numbers.
// Typed text is compared in plain a-z, because people in a hurry leave out dots and cedillas.

const PLAIN_LETTERS = {
  ı: 'i',
  İ: 'i',
  ğ: 'g',
  Ğ: 'g',
  ü: 'u',
  Ü: 'u',
  ş: 's',
  Ş: 's',
  ö: 'o',
  Ö: 'o',
  ç: 'c',
  Ç: 'c',
  â: 'a',
  Â: 'a',
  î: 'i',
  Î: 'i',
  û: 'u',
  Û: 'u',
};
const plainLetter = (char) =>
  PLAIN_LETTERS[char] ?? (/\p{M}/u.test(char) ? '' : char.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase());

/** Lower case without diacritics; every other character stays where it is. */
export function ascii(text) {
  if (/^[a-z0-9 ]*$/.test(text)) return text;
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code > 127) out += plainLetter(text[i]);
    else out += code > 64 && code < 91 ? String.fromCharCode(code + 32) : text[i];
  }
  return out;
}

export const isVowel = (char) => 'aeiou'.includes(char);
const endsInVowel = (stem) => isVowel(stem.at(-1));

// What an ending says about a noun.
export const NOMINATIVE = 1;
export const ACCUSATIVE = 2;
export const DATIVE = 4;
export const LOCATIVE = 8;
export const ABLATIVE = 16;
export const GENITIVE = 32;
export const INSTRUMENTAL = 64;
export const POSSESSIVE = 128;
export const PLURAL = 256;
export const RELATIVE = 512;
export const HAVING = 1024;
export const LACKING = 2048;
// What an ending says about a verb. Participles and verbal nouns carry noun bits as well.
export const ORDER = 1 << 12;
export const NEGATIVE = 1 << 13;
const PASSIVE = 1 << 14;
export const PARTICIPLE = 1 << 15;
export const VERBAL_NOUN = 1 << 16;
/** "olmayan", "geçmeyenler": the opposite of what the verb says. An order such as "olmasın" is no description. */
export const isDenied = (bits) => !!(bits & NEGATIVE) && !!(bits & PARTICIPLE);
/** "silmeyin", "kalmasın", "olmayan", "göstermeden". A bare "silme" may as well mean the deleting. */
export const saysNo = (bits) => !!(bits & NEGATIVE) && !(bits & VERBAL_NOUN);
export const LINK = 1 << 17;
const PAST = 1 << 18;

const CLOSE = ['i', 'u'];
const OPEN = ['e', 'a'];
const COPULAS = ['dir', 'dur', 'tir', 'tur', 'sa', 'se', 'ysa', 'yse'];

function caseEndings(vowel, third) {
  const link = third ? 'n' : vowel ? 'y' : '';
  const stops = third ? ['nd'] : ['d', 't'];
  const out = [['', NOMINATIVE]];
  for (const u of CLOSE) out.push([link + u, ACCUSATIVE], [(vowel ? 'n' : '') + u + 'n', GENITIVE]);
  for (const a of OPEN) {
    out.push([link + a, DATIVE], [(vowel ? 'y' : '') + 'l' + a, INSTRUMENTAL]);
    for (const d of stops) out.push([d + a, LOCATIVE], [d + a + 'n', ABLATIVE]);
  }
  return out;
}

/** `[ending, bits, endsInVowel, isThirdPerson]` */
function ownerEndings(vowel) {
  const out = [['', 0, vowel, false]];
  for (const u of CLOSE) {
    const link = vowel ? '' : u;
    out.push([(vowel ? 's' : '') + u, POSSESSIVE, true, true]);
    for (const person of ['m', 'n'])
      out.push([link + person, 0, false, false], [link + person + u + 'z', 0, false, false]);
  }
  return out;
}

const PLURALS = OPEN.map((a) => 'l' + a + 'r');

/** "kaynaktaki", "kaynaktakiler", "kaynaktakini" */
function relativeEndings() {
  const out = [];
  for (const own of ['ki', 'ku']) {
    for (const [ending, bits] of caseEndings(true, true)) out.push([own + ending, bits]);
    for (const plural of PLURALS)
      for (const [ending, bits] of caseEndings(false, false)) out.push([own + plural + ending, bits | PLURAL]);
  }
  return out;
}

function nounEndings(startsAfterVowel) {
  const known = new Map();
  const add = (ending, bits) => known.set(ending, (known.get(ending) ?? 0) | bits);
  const relatives = relativeEndings();
  const numbers = [['', startsAfterVowel, 0], ...PLURALS.map((plural) => [plural, false, PLURAL])];
  for (const [plural, vowel, many] of numbers)
    for (const [owner, own, ownVowel, third] of ownerEndings(vowel))
      for (const [ending, bits] of caseEndings(ownVowel, third)) {
        add(plural + owner + ending, many | own | bits);
        if ((bits & (LOCATIVE | GENITIVE) && (!owner || third)) || !(plural + owner + ending))
          for (const [relative, more] of relatives)
            add(plural + owner + ending + relative, many | own | more | RELATIVE);
      }
  for (const copula of COPULAS) add(copula, NOMINATIVE);
  for (const u of CLOSE)
    for (const [mark, bits] of [
      ['l' + u, HAVING],
      ['s' + u + 'z', LACKING],
    ])
      for (const plural of ['', ...PLURALS])
        for (const [ending, more] of caseEndings(bits === HAVING && !plural, false))
          add(mark + plural + ending, bits | more | (plural ? PLURAL : 0));
  return known;
}
const AFTER_VOWEL = nounEndings(true);
const AFTER_CONSONANT = nounEndings(false);

/** Bits of a noun ending, or 0 when `rest` cannot follow `stem`. */
export const nounEnding = (stem, rest) => (endsInVowel(stem) ? AFTER_VOWEL : AFTER_CONSONANT).get(rest) ?? 0;
/** After an apostrophe people get buffer letters wrong, so either set will do. */
export const looseEnding = (rest) => (AFTER_VOWEL.get(rest) ?? 0) | (AFTER_CONSONANT.get(rest) ?? 0);
/** The ending after an apostrophe: by the rules where possible, loosely otherwise. */
export const markedEnding = (stem, rest) => nounEnding(stem, rest) || looseEnding(rest);
/** Endings typed in a hurry: a doubled letter written once ("maileri") or a vowel left out ("postalrı"). */
export function nearEnding(stem, rest) {
  const exact = nounEnding(stem, rest) || nounEnding(stem, stem.at(-1) + rest);
  if (exact || rest.length < 2 || rest.length > 6) return exact;
  for (let at = 0; at <= rest.length; at++)
    for (const vowel of 'aeiu') {
      const bits = nounEnding(stem, rest.slice(0, at) + vowel + rest.slice(at));
      if (bits) return bits;
    }
  return 0;
}

const VERB_TAILS = [
  [/^$/, ORDER],
  [/^y?[iu]n(?:[iu]z)?$/, ORDER],
  [/^s[iu]n(?:l[ea]r)?$/, ORDER],
  [/^s[ea]n[ea]?$/, ORDER],
  [/^(?:y?[ea]y[iu]m|y?[ea]l[iu]m|m[ea]k|m[ea]l[iu]\w*)$/, ORDER],
  [/^[iea]?c[ea][mz]$/, ORDER],
  // "Atabileceğim" describes something, it does not ask for anything.
  [/^(?:[iuea]?r|y?[ea]bil(?!ece)\w*|[iu]yor\w*|y?[ea]c[ea](?:k|g[iu]m))$/, ORDER],
  [/^(?:y?[iu]p|y?[ea]r[ea]k|y?[iu]nc[ea])$/, LINK],
  [/^[dt][iu](?:m|k|n[iu]z|n|l[ea]r)?$/, PAST],
];
const PARTICIPLES = /^(y?[ea]n|m[iu]s|[dt][iu][kg]|y?[ea]c[ea][kg])(.*)$/;

function positiveTail(rest) {
  // "siliver", "kapatıversene"
  const quick = /^y?[iu]ver(.*)$/.exec(rest);
  if (quick) return positiveTail(quick[1]);
  let bits = 0;
  for (const [pattern, own] of VERB_TAILS) if (pattern.test(rest)) bits |= own;
  const participle = PARTICIPLES.exec(rest);
  const noun = participle && AFTER_CONSONANT.get(participle[2]);
  return noun ? bits | PARTICIPLE | noun : bits;
}

function verbTail(rest) {
  const bits = positiveTail(rest);
  if (bits || rest[0] !== 'm') return bits;
  if (/^m[iu]yor\w*$|^m[ea]z(?:s[iu]n)?$/.test(rest)) return NEGATIVE | ORDER;
  if (/^m[ea](?:d[ea]n|ks[iu]z[iu]n)$/.test(rest)) return NEGATIVE | LINK;
  if (!/^m[ea]/.test(rest)) return 0;
  const after = rest.slice(2);
  // "silme" is both "do not delete" and "deleting"; the sentence decides.
  if (!after) return NEGATIVE | VERBAL_NOUN | NOMINATIVE;
  const denied = positiveTail(after) & ~PAST;
  if (denied) return NEGATIVE | denied;
  const noun = AFTER_VOWEL.get(after);
  return noun ? VERBAL_NOUN | noun : 0;
}

const knownVerbs = new Map();
/** Bits of a verb ending, or 0 when `rest` cannot follow `stem`. */
export function verbEnding(stem, rest) {
  if (!rest) return ORDER;
  const vowel = endsInVowel(stem);
  const key = (vowel ? '1' : '0') + rest;
  let bits = knownVerbs.get(key);
  if (bits === undefined) {
    bits = verbTail(rest);
    const passive = (vowel ? /^n(.+)$/ : /^[iu][ln](.+)$/).exec(rest);
    const tail = passive ? verbTail(passive[1]) : 0;
    if (tail) bits |= tail | PASSIVE;
    if (knownVerbs.size > 4000) knownVerbs.clear();
    knownVerbs.set(key, bits);
  }
  return bits;
}

const DROPPED = {
  sehir: 'sehr',
  isim: 'ism',
  metin: 'metn',
  resim: 'resm',
  kayit: 'kayd',
  vakit: 'vakt',
  nakit: 'nakd',
  fikir: 'fikr',
  sekil: 'sekl',
  kisim: 'kism',
  hacim: 'hacm',
  nesil: 'nesl',
  izin: 'izn',
  omur: 'omr',
  adet: 'aded',
};
const SOFT = { k: 'g', p: 'b' };

/** Shapes a noun stem takes: `soft` ones only appear before a vowel ("kaynak", but "kaynağı"). */
export function stemsOf(word) {
  const stems = [{ text: word, soft: false }];
  if (word.length < 3) return stems;
  const soft = SOFT[word.at(-1)];
  if (soft && (isVowel(word.at(-2)) || word.endsWith('nk'))) stems.push({ text: word.slice(0, -1) + soft, soft: true });
  if (DROPPED[word]) stems.push({ text: DROPPED[word], soft: true });
  return stems;
}

/** Undoes softening: the ways a typed stem may be written in the dictionary form. */
export function unsoftened(stem) {
  const last = stem.at(-1);
  const hard = { g: 'k', b: 'p', d: 't' }[last];
  const out = hard ? [stem, stem.slice(0, -1) + hard] : [stem];
  for (const [word, dropped] of Object.entries(DROPPED)) if (dropped === stem) out.push(word);
  return out;
}

// Writing.

const CLOSE_AFTER = { a: 'ı', ı: 'ı', â: 'ı', e: 'i', i: 'i', î: 'i', o: 'u', u: 'u', û: 'u', ö: 'ü', ü: 'ü' };
const OPEN_AFTER = { a: 'a', ı: 'a', â: 'a', o: 'a', u: 'a', û: 'a', e: 'e', i: 'e', î: 'e', ö: 'e', ü: 'e' };
const lower = (text) => text.toLocaleLowerCase('tr');

function lastVowel(word) {
  for (let i = word.length - 1; i >= 0; i--) if (OPEN_AFTER[word[i]]) return word[i];
  return 'e';
}

/** The ending that `word`, as it is read aloud, takes. `form`: acc, dat, loc, abl, gen, ins or plural. */
export function endingFor(word, form, { possessive = false } = {}) {
  const spoken = lower(word);
  const sound = lastVowel(spoken);
  const [u, a] = [CLOSE_AFTER[sound], OPEN_AFTER[sound]];
  const vowel = !!OPEN_AFTER[spoken.at(-1)];
  const link = vowel ? (possessive ? 'n' : 'y') : '';
  const stop = possessive ? 'nd' : /[fstkçşhpx]$/.test(spoken) ? 't' : 'd';
  if (form === 'acc') return link + u;
  if (form === 'dat') return link + a;
  if (form === 'loc') return stop + a;
  if (form === 'abl') return stop + a + 'n';
  if (form === 'gen') return (vowel ? 'n' : '') + u + 'n';
  if (form === 'ins') return (vowel ? 'y' : '') + 'l' + a;
  return 'l' + a + 'r';
}

const IRREGULAR = {
  şehir: 'şehr',
  isim: 'ism',
  metin: 'metn',
  resim: 'resm',
  kayıt: 'kayd',
  adet: 'aded',
  vakit: 'vakt',
  renk: 'reng',
  grup: 'grub',
  cep: 'ceb',
};
const HARD_ENDINGS = { k: 'ğ', p: 'b', ç: 'c' };

/** A common noun with its ending: "kaynak" becomes "kaynağa", "şehir" becomes "şehre". */
export function inflect(noun, form, { possessive = false } = {}) {
  const ending = endingFor(noun, form, { possessive });
  if (!OPEN_AFTER[ending[0]]) return noun + ending;
  const start = noun.lastIndexOf(' ') + 1;
  const word = noun.slice(start);
  const irregular = IRREGULAR[lower(word)];
  if (irregular) return noun.slice(0, start) + word[0] + irregular.slice(1) + ending;
  const soft = HARD_ENDINGS[word.at(-1)];
  const syllables = [...lower(word)].filter((char) => OPEN_AFTER[char]).length;
  return (soft && syllables > 1 && OPEN_AFTER[word.at(-2)] ? noun.slice(0, -1) + soft : noun) + ending;
}

const UNITS = ['sıfır', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz'];
const TENS = ['', 'on', 'yirmi', 'otuz', 'kırk', 'elli', 'altmış', 'yetmiş', 'seksen', 'doksan'];

/** The word a number ends with when it is read aloud. */
function lastWordOf(value) {
  const [whole, fraction] = String(Math.abs(value)).split('.');
  const digits = fraction ?? whole;
  const n = Number(digits.slice(-12));
  if (n % 10) return UNITS[n % 10];
  if (n % 100) return TENS[(n % 100) / 10];
  if (n % 1000) return 'yüz';
  if (n % 1e6) return 'bin';
  if (n % 1e9) return 'milyon';
  return n || digits.length > 12 ? 'milyar' : 'sıfır';
}

/** 12480.5 as "12.480,5" */
export function formatNumber(value) {
  const [whole, fraction] = String(Number(Math.abs(value).toFixed(10))).split('.');
  return (value < 0 ? '-' : '') + whole.replace(/\B(?=(?:\d{3})+$)/g, '.') + (fraction ? ',' + fraction : '');
}
/** "1.000’den", "5’ten", "6’dan" */
export const numberWith = (value, form, text = formatNumber(value)) => `${text}’${endingFor(lastWordOf(value), form)}`;

export function listOf(items, link = 've') {
  return items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} ${link} ${items.at(-1)}`;
}

export const capitalize = (text) => text.replace(/^\p{Ll}/u, (letter) => letter.toLocaleUpperCase('tr'));
/** For the middle of a sentence; abbreviations keep their capitals. */
export const uncapitalize = (text) =>
  /^\p{Lu}{2}/u.test(text) ? text : text.replace(/^\p{Lu}/u, (letter) => letter.toLocaleLowerCase('tr'));

const clip = (text, limit) => (text.length > limit ? text.slice(0, limit - 1).trimEnd() + '…' : text);
/** Single capitalised words stand on their own; anything else is set apart by quotes. */
export function quote(value, limit = 40) {
  const text = clip(String(value).trim().replace(/\s+/g, ' '), limit);
  return /^\p{Lu}[\p{L}\p{N}]*$/u.test(text) ? text : `“${text}”`;
}
export const nameOf = (name, limit = 40) => (/^\p{L}/u.test(name) ? clip(name, limit) : `“${clip(name, limit)}”`);
