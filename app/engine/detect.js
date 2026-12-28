// Finds personal and secret data. Every match is a possibility, never a verdict: the interface says so too.
import { namesInHeadings } from './headnames.js';
import { FREELY, IN_SENTENCES, STRICTLY, areNames, isSumLabel, namesIn, namesSomebody, sumTail } from './people.js';
import { plain } from './text.js';
import { readDate } from './values.js';

export const EMAIL = 1;
export const PHONE = 2;
export const IBAN = 4;
export const IDENTITY = 8;
export const CARD = 16;
export const IP = 32;
export const PLATE = 64;
export const SECRET = 128;
export const ADDRESS = 256;
export const NAME = 512;
export const BIRTH = 1024;

/** `code` prefixes aliases, so it must survive any encoding. `object` is the plural as the object of a sentence. */
export const DETECTORS = [
  { flag: EMAIL, key: 'email', title: 'E-posta', plural: 'E-postalar', object: 'e-postaları', icon: 'mail', code: 'eposta' },
  { flag: PHONE, key: 'phone', title: 'Telefon', plural: 'Telefonlar', object: 'telefonları', icon: 'phone', code: 'tel' },
  { flag: IDENTITY, key: 'identity', title: 'Kimlik numarası', plural: 'Kimlik numaraları', object: 'kimlik numaralarını', icon: 'id-card', code: 'kimlik' },
  { flag: IBAN, key: 'iban', title: 'IBAN', plural: 'IBAN’lar', object: 'IBAN’ları', icon: 'landmark', code: 'iban' },
  { flag: CARD, key: 'card', title: 'Kart numarası', plural: 'Kart numaraları', object: 'kart numaralarını', icon: 'credit-card', code: 'kart' },
  { flag: NAME, key: 'name', title: 'Kişi adı', plural: 'Kişi adları', object: 'kişi adlarını', icon: 'user-round', code: 'kisi' },
  { flag: ADDRESS, key: 'address', title: 'Açık adres', plural: 'Açık adresler', object: 'açık adresleri', icon: 'map-pin', code: 'adres' },
  { flag: BIRTH, key: 'birth', title: 'Doğum tarihi', plural: 'Doğum tarihleri', object: 'doğum tarihlerini', icon: 'cake', code: 'dogum' },
  { flag: PLATE, key: 'plate', title: 'Araç plakası', plural: 'Araç plakaları', object: 'araç plakalarını', icon: 'car', code: 'plaka' },
  { flag: IP, key: 'ip', title: 'IP adresi', plural: 'IP adresleri', object: 'IP adreslerini', icon: 'network', code: 'ip' },
  { flag: SECRET, key: 'secret', title: 'Gizli anahtar', plural: 'Gizli anahtarlar', object: 'gizli anahtarları', icon: 'key-round', code: 'anahtar' },
];
export const ALL = DETECTORS.reduce((flags, { flag }) => flags | flag, 0);
/** What stands for itself wherever it appears, even in a heading. */
const CLEAR = EMAIL | PHONE | IBAN | IDENTITY | CARD | IP | SECRET;
/** Categories that hide a value as a whole; the strictest comes first. */
export const WHOLE = [SECRET, BIRTH, ADDRESS, NAME, PLATE];
/** Not categories, but what a heading speaks of. In a column of products, "Selin" is a dress and no person. */
export const THINGS = 2048;
/** In a column of places, "Fevzi Çakmak" is a street. */
export const PLACES = 4096;
/** Pages, books, search terms: nobody is looked for in them. */
export const WORKS = THINGS | PLACES;
/** "Cari", "Ünvan", "Firma": companies as well as people, so somebody should read the column. */
export const PARTIES = 8192;

/**
 * Digits, dashes and spaces in their plainest form: "٠٥٣٢–١٢٣" reads "0532-123". Every character keeps its place, so
 * what is found in the plain text lies at the same place in the original.
 */
const UNUSUAL =
  '[\\u00a0\\u00ad\\u0660-\\u0669\\u06f0-\\u06f9\\u2000-\\u2015\\u2028-\\u202f\\u205f-\\u206f\\u2212\\u3000\\ufe58\\ufe63\\ufeff\\uff0d\\uff10-\\uff19]';
const UNUSUAL_TEST = new RegExp(UNUSUAL);
const UNUSUAL_FIND = new RegExp(UNUSUAL, 'g');
const DASH = /[\u00ad\u2010-\u2015\u2212\ufe58\ufe63\uff0d]/;
const ZEROS = [0x660, 0x6f0, 0xff10];
function plainer(char) {
  const code = char.charCodeAt(0);
  const zero = ZEROS.find((own) => code >= own && code < own + 10);
  return zero ? String(code - zero) : DASH.test(char) ? '-' : ' ';
}
export const simplify = (value) => (UNUSUAL_TEST.test(value) ? value.replace(UNUSUAL_FIND, plainer) : value);

const DOMAIN = String.raw`(?:[\p{L}\p{N}-]{1,63}\.)+`;
const EMAIL_TEST = new RegExp(String.raw`[^\s<>@,;•]@${DOMAIN}\p{L}{2}`, 'u');
/** "ali@ gmail.com" is a slip of the hand; only a well-known ending tells it from other uses of the sign. */
const EMAIL_SLIP = new RegExp(String.raw`[^\s<>@,;:](?: @ ?|@ )${DOMAIN}(?:com|net|org|edu|gov|info|tr)(?![\p{L}\p{N}])`, 'iu');
const EMAIL_HOST = new RegExp(String.raw`${DOMAIN}\p{L}{2,}`, 'uy');
const EMAIL_LIMIT = /[\s<>@,;:"'()[\]•]/;
/** The apostrophe of a name such as O'Brien. */
const INSIDE = /^[\p{L}\p{N}]'[\p{L}\p{N}]$/u;

const GAP = '[ .()-]{0,3}';
const TURKEY = String.raw`(?:\(?(?:\+?90|0090)${GAP})?`;
const AREA = String.raw`\(?[2345]\d{2}[ ./()-]{0,3}`;
/** Two decimals after a comma make an amount of it. */
const END = String.raw`(?!\d|,\d{1,2}(?!\d))`;
const PHONE_SOURCE = [
  String.raw`(?<!\d)(?!\d+\.\d{2}(?![\d ./()-]))${TURKEY}(?:\(?0${GAP})?${AREA}\d{3}${GAP}\d{2}${GAP}\d{2}${END}`,
  // With a zero in front, the rest may be grouped in any way.
  String.raw`(?<!\d)${TURKEY}\(?0${GAP}${AREA}\d(?:${GAP}\d){6}${END}`,
  String.raw`(?<![\d+])\+(?!\d+[.,]\d{1,7}(?![\d ./()-]))[1-9](?:${GAP}\d){7,14}${END}`,
  String.raw`(?<!\d)00[1-9]\d{0,2}[ ./()-]{1,3}\d(?:${GAP}\d){6,11}${END}`,
].join('|');
const PHONE_TEST = new RegExp(PHONE_SOURCE);
const PHONE_FIND = new RegExp(PHONE_SOURCE, 'g');

const ID_TEST = /(?<!\d)[1-9]\d{10}(?!\d)/;
/** In groups, eleven digits are taken for an identity number only when its checksum is right. */
const ID_GROUPS = /(?<!\d)[1-9]\d{2}([ .-])\d{3}\1\d{3}\1\d{2}(?!\d)/;
const ID_FIND = new RegExp(String.raw`${ID_TEST.source}|${ID_GROUPS.source}`, 'g');

const IBAN_START = /(?<![a-z0-9])[a-z]{2}[ .-]{0,2}\d[ .-]{0,2}\d(?=[ .-]{0,2}[a-z0-9])/i;
const IBAN_STARTS = new RegExp(IBAN_START, 'gi');
/** An account number without its country: forms often have the "TR" printed already. */
const IBAN_DIGITS = /(?<!\d)\d(?:[ .-]{0,2}\d){23}(?![ .-]{0,2}\d)/g;
/** How long the account numbers of each country are. */
const IBAN_LENGTHS = new Map(
  (
    'NO15 BE16 DK18 FI18 FO18 GL18 NL18 MK19 SI19 AT20 BA20 EE20 KZ20 LT20 LU20 XK20 CH21 HR21 LI21 LV21 BG22 BH22 CR22 ' +
    'DE22 GB22 GE22 IE22 ME22 RS22 VA22 AE23 GI23 IL23 IQ23 OM23 SO23 TL23 AD24 CZ24 ES24 MD24 PK24 RO24 SA24 SE24 SK24 ' +
    'TN24 VG24 LY25 PT25 ST25 IS26 TR26 BI27 DJ27 FR27 GR27 IT27 MC27 MR27 SM27 AL28 AZ28 BY28 CY28 DO28 GT28 HU28 LB28 ' +
    'NI28 PL28 SV28 BR29 EG29 PS29 QA29 SD29 UA29 JO30 KW30 MU30 YE30 MT31 SC31 LC32 RU33'
  )
    .split(' ')
    .map((own) => [own.slice(0, 2), Number(own.slice(2))]),
);

const CARD_TEST = /(?<!\d)\d(?:[ .-]{0,2}\d){12}/;
const CARD_START = /^(?:4|5[1-5]|2[2-7]|3[47]|3(?:0[0-5]|[68])|6011|65|9792)/;
/** How the digits of a card are grouped. What stands beside them may be its expiry date or its code. */
const CARD_GROUPS = /^(?:4,4,4,4|4,4,8|4,8,4|8,4,4|8,8|4,12|12,4|4,6,[45])$/;

const OCTET = '(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
const IP_SOURCE =
  `(?<![\\d.])(?:${OCTET}\\.){3}${OCTET}(?![\\d.]*\\d)` +
  '|(?<![\\w:])(?:[a-f0-9]{1,4}:){7}[a-f0-9]{1,4}(?![\\w:])' +
  '|(?<![\\w:])(?:[a-f0-9]{1,4}:){1,6}(?::[a-f0-9]{1,4}){1,6}(?![\\w:])';
const IP_TEST = new RegExp(IP_SOURCE, 'i');
const IP_FIND = new RegExp(IP_SOURCE, 'gi');
const PLATE_SOURCE = String.raw`(?:0[1-9]|[1-7]\d|8[01])[ -]?(?:[A-Z][ -]?\d{4,5}|[A-Z]{2}[ -]?\d{3,4}|[A-Z]{3}[ -]?\d{2,3})`;
const PLATE_TEST = new RegExp(String.raw`^\s*${PLATE_SOURCE}\s*$`);
/** In small letters or inside a sentence, somebody has to say that it is one. */
const PLATE_NAMED = new RegExp(String.raw`(?<![\p{L}\p{N}])${PLATE_SOURCE}(?![\p{L}\p{N}])`, 'iu');
const SECRET_SOURCE = [
  '(?:sk|pk|rk|whsec)_(?:live|test)?_?[A-Za-z0-9]{16,}',
  '(?:AKIA|ASIA)[0-9A-Z]{16}',
  'gh[pousr]_[A-Za-z0-9]{30,}',
  'github_pat_[A-Za-z0-9_]{20,}',
  'glpat-[A-Za-z0-9_-]{16,}',
  'npm_[A-Za-z0-9]{30,}',
  'xox[abprs]-[A-Za-z0-9-]{10,}',
  'AIza[0-9A-Za-z_-]{30,}',
  'sk-[A-Za-z0-9_-]{20,}',
  'eyJ[A-Za-z0-9_-]{8,1024}\\.[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{5}',
  'SG\\.[A-Za-z0-9_-]{16,64}\\.[A-Za-z0-9_-]{16}',
].join('|');
const SECRET_TEST = new RegExp(`(?<![A-Za-z0-9])(?:${SECRET_SOURCE})|-----BEGIN [A-Z ]*PRIVATE KEY-----`);
/** A key whose first characters only name the service that it belongs to. */
export const isToken = (value) => SECRET_TEST.test(value);
/** "Şifre: Kedi123" in a note, and the password inside a link. */
const PASSWORD = /(?<!\p{L})(?:[şs][iİı]fre\p{L}{0,4}|parola\p{L}{0,4}|password|passwd|pwd)\s?[:=]\s?\S{3}|:\/\/[^\s/:@]{1,80}:[^\s/@]{1,80}@/iu;

/** What a street is called by. Written out, or short with its dot; in capitals the dot is often left out. */
const STREET_WORDS = [
  /(?<!\p{L})(?:mahalle\p{L}{0,8}|mah|mh)(?!\p{L})/iu,
  /(?<!\p{L})(?:cadde\p{L}{0,8}(?!\p{L})|ca?d\.|(?<=\p{L}{3} )cad(?= (?:no|sok|sk|d)(?!\p{L})))/iu,
  /(?<!\p{L})(?:soka[kğ]\p{L}{0,6}(?!\p{L})|so?k\.|(?<=\p{L}{3} )so?k(?= (?:no|d|\d)))/iu,
  /(?<!\p{L})(?:bulvar\p{L}{0,6}(?!\p{L})|blv\.|bul\.)/iu,
  /(?<!\p{L})(?:apartman[ıi]?|apt)(?!\p{L})/iu,
  /(?<!\p{L})(?:s[iİ]tes[iİ]|blo[kğ]u?|köyü|mevk[iİ]{1,2}|küme evler\p{L}?)(?!\p{L})/iu,
];
const HOUSE_NUMBER = /(?<!\p{L})(?:(?:da[iİ]re|kat|no|d|k)\s*[:.]\s*\d|(?:da[iİ]re|no)\s\d)|\d\s?\.\s?kat(?!\p{L})/iu;
/** "Bağdat Caddesi 120", "Lale Sok. 7/3". An amount of something may follow a street, too. */
const STREET_NUMBER =
  /(?<=(?:\p{L}{3}|\d\.)\s)(?:cadde(?:s[iİ])?|ca?d\.|soka[kğ][ıi]?|so?k\.|bulvar[ıi]|blv\.|köyü|apt\.)\s{0,2}(?:no\s?)?(?!(?:19|20)\d\d(?!\d))\d{1,4}(?:\s?\/\s?\p{L}?\d{0,3})?(?![\d.,]*\d)(?!\s?(?:adet|tane|kişi|gün|saat|kere|kez|dakika|dk|km|metre|m²|m2|bin|%|₺|tl|\$|€|'|’))/iu;
/** Most texts name no street at all, and are done here. */
const STREET_HINT = /mah|mh|cad|cd\.|sok|sk|bul|blv|apt|apartman|s[iİ]tes[iİ]|blo[kğ]|köyü|mevk|küme/iu;
function isAddress(text) {
  if (!STREET_HINT.test(text)) return false;
  let words = Number(HOUSE_NUMBER.test(text));
  for (const word of STREET_WORDS) if (word.test(text) && ++words > 1) return true;
  return STREET_NUMBER.test(text);
}

const digits = (value) => value.replace(/\D/g, '');

function validIdentity(value) {
  const d = digits(value);
  if (!/^[1-9]\d{10}$/.test(d)) return false;
  const n = Array.from(d, Number);
  const odd = n[0] + n[2] + n[4] + n[6] + n[8];
  const even = n[1] + n[3] + n[5] + n[7];
  if ((((odd * 7 - even) % 10) + 10) % 10 !== n[9]) return false;
  return (odd + even + n[9]) % 10 === n[10];
}

function validIban(value) {
  const text = value.replace(/[^a-z0-9]/gi, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(text)) return false;
  let rest = 0;
  for (const char of text.slice(4) + text.slice(0, 4)) {
    const code = char >= 'A' ? char.charCodeAt(0) - 55 : Number(char);
    rest = (rest * (code > 9 ? 100 : 10) + code) % 97;
  }
  return rest === 1;
}

function validCard(value) {
  const d = digits(value);
  if (d.length < 13 || d.length > 19 || !CARD_START.test(d) || /^(\d)\1+$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2 && (n *= 2) > 9) n -= 9;
    sum += n;
  }
  return sum % 10 === 0;
}

function placesOf(pattern, text, accept) {
  const found = [];
  pattern.lastIndex = 0;
  for (let match; (match = pattern.exec(text)); )
    if (!accept || accept(match[0])) found.push({ start: match.index, end: match.index + match[0].length });
  return found;
}

/** A bracket around a whole number, "(0532 111 22 33)", belongs to the text, the one around its first digits does not. */
const phonesIn = (text) =>
  placesOf(PHONE_FIND, text).map(({ start, end }) => ({ start: start + Number(text[start] === '(' && !text.slice(start, end).includes(')')), end }));

/** Looks at the letters before each "@", so that a long text without one costs nothing. */
function emailsIn(text) {
  const found = [];
  let from = 0;
  for (let at = text.indexOf('@'); at !== -1; at = text.indexOf('@', at + 1)) {
    EMAIL_HOST.lastIndex = at + 1;
    if (!EMAIL_HOST.test(text)) continue;
    let start = at;
    while (start > from && at - start < 320 && (!EMAIL_LIMIT.test(text[start - 1]) || INSIDE.test(text.slice(start - 2, start + 1)))) start--;
    from = EMAIL_HOST.lastIndex;
    if (start < at) found.push({ start, end: from });
  }
  return found;
}

/** Account numbers of one country: as many letters and digits as they have, in any grouping. */
const accountPattern = (country, length) =>
  country === 'TR'
    ? // With digits only, one too few or too many is a slip of the hand.
      /tr(?:[ .-]{0,2}\d){10}(?:[ .-]{0,2}[a-z0-9]){14}(?![a-z0-9])|tr(?:[ .-]{0,2}\d){20,28}(?![a-z0-9])/iy
    : new RegExp(String.raw`[a-z]{2}(?:[ .-]{0,2}\d){2}(?:[ .-]{0,2}[a-z0-9]){${length - 4}}(?![a-z0-9])`, 'iy');
const accountPatterns = new Map();
function accountAt(text, start) {
  const country = text.slice(start, start + 2).toUpperCase();
  const length = IBAN_LENGTHS.get(country);
  if (!length) return null;
  if (!accountPatterns.has(country)) accountPatterns.set(country, accountPattern(country, length));
  const pattern = accountPatterns.get(country);
  pattern.lastIndex = start;
  const [match] = pattern.exec(text) ?? [];
  // A Turkish number with a typing error still belongs to somebody.
  return match && (country === 'TR' || validIban(match)) ? { start, end: start + match.length } : null;
}

const NONE = [];
function accountsIn(text) {
  if (text.length < 15) return NONE;
  if (IBAN_START.test(text)) {
    const found = [];
    IBAN_STARTS.lastIndex = 0;
    for (let match; (match = IBAN_STARTS.exec(text)); ) {
      const own = accountAt(text, match.index);
      if (!own) continue;
      found.push(own);
      IBAN_STARTS.lastIndex = own.end;
    }
    if (found.length) return found;
  }
  if (text.length < 24 || !CARD_TEST.test(text)) return NONE;
  return placesOf(IBAN_DIGITS, text, (match) => validIban('TR' + match));
}

/** Stretches of 13 digits and more with hardly anything between them. One pattern for all of it would not survive a huge cell. */
function digitRuns(text) {
  const runs = [];
  let digits = 0;
  let run = null;
  for (const part of placesOf(/\d+/g, text)) {
    if (!run || part.start - run.end > 2 || /[^ .-]/.test(text.slice(run.end, part.start))) {
      if (digits >= 13) runs.push(run);
      run = part;
      digits = 0;
    }
    digits += part.end - part.start;
    run.end = part.end;
  }
  if (digits >= 13) runs.push(run);
  return runs;
}

function cardsIn(text) {
  if (text.length < 13 || !CARD_TEST.test(text)) return NONE;
  const found = [];
  for (const run of digitRuns(text)) {
    const parts = placesOf(/\d+/g, text.slice(run.start, run.end));
    const before = found.length;
    for (let first = 0; first < parts.length; first++) {
      const start = run.start + parts[first].start;
      let groups = '';
      for (let last = first; last < parts.length; last++) {
        const end = run.start + parts[last].end;
        groups += (groups && ',') + (parts[last].end - parts[last].start);
        if (groups.length > 7) break;
        if ((last > first && !CARD_GROUPS.test(groups)) || !validCard(text.slice(start, end))) continue;
        found.push({ start, end });
        first = last;
        break;
      }
    }
    if (found.length === before && validCard(text.slice(run.start, run.end))) found.push(run);
  }
  return found;
}

/** Takes places out of a text without moving the rest. */
function without(text, places) {
  if (!places.length) return text;
  let out = '';
  let at = 0;
  for (const { start, end } of places) {
    out += text.slice(at, start) + '\n'.repeat(end - start);
    at = end;
  }
  return out + text.slice(at);
}

/** Account and card numbers, and the text without them: digits inside them are not read as something else. */
function longNumbers(text) {
  const accounts = accountsIn(text);
  const bare = without(text, accounts);
  const cards = cardsIn(bare);
  return { accounts, cards, rest: without(bare, cards) };
}
const isIdentity = (match) => match.length === 11 || validIdentity(match);

export const isAddressWord = (word) => HOUSE_NUMBER.test(word) || STREET_WORDS.some((pattern) => pattern.test(word));

/** What this page has written in place of a value: a masked copy that is opened again holds nothing open. */
export const HIDDEN = '[GİZLİ]';
const OWN_MASK = new RegExp(String.raw`^\s*(?:\[GİZLİ\]|(?:${DETECTORS.map(({ code }) => code).join('|')}|kod)-[0-9a-z]{10})\s*$|••`);

const countDigits = (text) => text.replace(/\D/g, '').length;
/** What the heading promises must also be possible: a name has letters, a number has enough digits. */
function promised(context, text) {
  let flags = context & ALL;
  if (!flags || !/[\p{L}\p{N}]/u.test(text) || OWN_MASK.test(text)) return 0;
  if (flags & (NAME | ADDRESS)) {
    if (isSumLabel(text)) flags &= ~(NAME | ADDRESS);
    // "[GİZLİ] Toplam"
    const tail = sumTail(text);
    if (tail && OWN_MASK.test(text.slice(0, -tail.length))) return 0;
  }
  if (flags & NAME && !/\p{L}{2}/u.test(text)) flags &= ~NAME;
  if (flags & (BIRTH | IDENTITY) && !/\d/.test(text)) flags &= ~(BIRTH | IDENTITY);
  if (flags & EMAIL && !text.includes('@')) flags &= ~EMAIL;
  if (flags & PLATE && !PLATE_NAMED.test(text)) flags &= ~PLATE;
  if (flags & PHONE && countDigits(text) < 7) flags &= ~PHONE;
  if (flags & (IBAN | CARD) && countDigits(text) < 13) flags &= ~(IBAN | CARD);
  return flags;
}

/** Returns the categories found in one value. `context` holds what the column heading promises. */
export function detect(value, context = 0) {
  if (!context && value.length < 6) return 0;
  const text = simplify(value);
  let flags = context && promised(context, text);
  if (text.length < 6) return flags;
  const wordy = /\p{L}{2}/u.test(text);
  if (value.includes('@') && (EMAIL_TEST.test(value.normalize('NFC')) || EMAIL_SLIP.test(text))) flags |= EMAIL;
  if (text.length >= 7 && /\d/.test(text)) {
    if ((text.includes('.') || text.includes(':')) && IP_TEST.test(text)) flags |= IP;
    if (text.length <= 14 && PLATE_TEST.test(text)) flags |= PLATE;
    else if (/plaka/i.test(text) && PLATE_NAMED.test(text)) flags |= PLATE;
    if (text.length >= 10 && /\d{2}/.test(text)) {
      const accounts = accountsIn(text);
      if (accounts.length) flags |= IBAN;
      const bare = without(text, accounts);
      const cards = cardsIn(bare);
      if (cards.length) flags |= CARD;
      const rest = without(bare, cards);
      // The tax number 2345678901 looks like a phone without its zero.
      if (PHONE_TEST.test(rest) && !(context & IDENTITY && /^\s*\d{10}\s*$/.test(text))) flags |= PHONE;
      if (ID_TEST.test(rest) || (ID_GROUPS.test(rest) && placesOf(ID_FIND, rest, isIdentity).length)) flags |= IDENTITY;
    }
    if (wordy && isAddress(text)) flags |= ADDRESS;
  }
  if (wordy && !(context & NAME) && (context & WORKS) !== WORKS && namesSomebody(text, howFor(context))) flags |= NAME;
  if (value.length >= 20 && SECRET_TEST.test(value)) flags |= SECRET;
  if (wordy && value.length >= 8 && /[:=]/.test(value) && PASSWORD.test(value)) flags |= SECRET;
  return flags;
}
const howFor = (context) => (context & THINGS ? STRICTLY : context & PLACES ? IN_SENTENCES : FREELY);

/** How many of the matches also pass their official checksum. */
export function verified(value, flags) {
  if (!(flags & (IDENTITY | IBAN | CARD))) return 0;
  const text = simplify(value);
  const { accounts, cards, rest } = longNumbers(text);
  let sure = cards.length ? CARD : 0;
  if (flags & IDENTITY && placesOf(ID_FIND, rest, validIdentity).length) sure |= IDENTITY;
  if (accounts.some(({ start, end }) => validIban(text.slice(start, end).replace(/^(?=\d)/, 'TR')))) sure |= IBAN;
  return sure & flags;
}

/** In the order of the text; of two that overlap, the one that begins first stays. */
export function apart(found) {
  const out = [];
  for (const span of found.sort((a, b) => a.start - b.start || b.end - a.end))
    if (!out.length || span.start >= out.at(-1).end) out.push(span);
  return out;
}

/**
 * Exact spans, for masks that keep the rest of the text. Whole-value categories return the whole value. Beside a card
 * number no other digit stays, as it may be the expiry date or the security code: such spans are marked `rest`.
 */
export function spans(value, flags) {
  if (WHOLE.some((flag) => flags & flag)) return null;
  const text = simplify(value);
  const { accounts, cards, rest } = longNumbers(text);
  const places = [
    [IBAN, () => accounts],
    [CARD, () => cards],
    [EMAIL, () => emailsIn(value)],
    [IDENTITY, () => placesOf(ID_FIND, rest, isIdentity)],
    [PHONE, () => phonesIn(rest)],
    [IP, () => placesOf(IP_FIND, text)],
  ];
  let found = [];
  let covered = 0;
  for (const [flag, own] of places) {
    if (!(flags & flag)) continue;
    for (const { start, end } of own()) {
      found.push({ start, end, flag });
      covered |= flag;
    }
  }
  // A category whose exact place cannot be found must hide the whole cell.
  if ((covered & flags) !== flags) return null;
  found = apart(found);
  if (!(flags & CARD)) return found;
  const others = placesOf(/\d+/g, without(text, found));
  return apart([...found, ...others.map((place) => ({ ...place, flag: CARD, rest: true }))]);
}

/** Only its letters and digits: "0532-123 45 67" and "05321234567" are the same. */
const bare = (text) => plain(text).replaceAll(' ', '');
const holdsRun = (text, part, size) => {
  for (let at = 0; at + size <= part.length; at++) if (text.includes(part.slice(at, at + size))) return true;
  return false;
};
/** How much of a number has to be left in a row, so that it still leads to somebody. A few digits do not. */
const MOST_DIGITS = 0.6;
/**
 * Which of the categories found before a change can still be read after it, although the pattern is gone: "ayse firma.com"
 * without its sign, "AyşeYılmaz" without its blank.
 */
export function leftOver(before, after, flags) {
  const text = bare(after);
  if (!flags || !text) return 0;
  const exact = (flag) => (spans(before, flag) ?? [{ start: 0, end: before.length }]).map(({ start, end }) => before.slice(start, end));
  // A cell with thousands of people in it is not searched for each of them. What was not looked for counts as left.
  const most = Math.max(200, 2e7 / text.length);
  const any = (list, test) => {
    const each = new Set(list);
    let looks = 0;
    for (const own of each) if (looks++ > most || test(own)) return true;
    return false;
  };
  let left = 0;
  for (const { flag } of DETECTORS) {
    if (!(flags & flag)) continue;
    let stays;
    if (flag === EMAIL) {
      // The part behind the sign belongs to a company.
      stays = any(
        exact(flag).map((own) => bare(own.split('@')[0])),
        (name) => name && holdsRun(text, name, Math.min(4, name.length)),
      );
    } else if (flag === NAME) {
      const names = namesIn(before);
      stays = any(
        (names.length ? names : [before]).flatMap((name) => plain(name).split(' ')),
        (word) => word.length > 2 && text.includes(word),
      );
    } else if (WHOLE.includes(flag)) {
      const words = plain(before).split(' ').filter(Boolean);
      const kept = words.filter((word) => text.includes(word));
      stays = kept.length > 0 && kept.join('').length >= words.join('').length / 2;
    } else {
      const share = flag === IP ? 1 : MOST_DIGITS;
      stays = any(exact(flag).map(bare), (own) => holdsRun(text, own, Math.max(1, Math.ceil(own.length * share))));
    }
    if (stays) left |= flag;
  }
  return left;
}

/** What stays readable of a value once the given categories are hidden in it. */
export function remains(value, flags) {
  const found = spans(value, flags);
  if (!found?.length) return '';
  let at = 0;
  let out = '';
  for (const { start, end } of found) {
    out += value.slice(at, start) + ' ';
    at = end;
  }
  return out + value.slice(at);
}

// Headings are compared as plain words. Old programs join them in capitals: MUSTERISOYADI, CEPTEL, DOGUMTARIHI.
const SOMEBODY =
  'musteri|hasta|ogrenci|veli|personel|calisan|yetkili|kisi|uye|sorumlu|temsilci|danisan|danisman|alici|gonderen|gonderici|surucu|sofor|doktor|' +
  'hekim|hemsire|ogretmen|avukat|muvekkil|kasiyer|kurye|teknisyen|muhasebeci|yonetici|mudur|asistan|uzman|kullanici|misafir|konuk|yolcu|katilimci|' +
  'aday|basvuran|abone|sporcu|oyuncu|plasiyer|kefil|vekil|davetli';
const PERSON_ALONE = new RegExp(
  `^(?:(?:(?:${SOMEBODY})(?:l[ae]r)?|malik|kiraci|davaci|davali|sanik|tanik|magdur|musteki|mirasci|refakatci|muhatap|ilgili|arayan|aranan|` +
    'gorusulen|gorusen|anne|annesi|baba|babasi|es|esi|kardesi|kim|kime|kimden|customer|client|employee|patient|student|teacher|doctor|driver|' +
    'contact|person|recipient|sender|guest|passenger|assignee|user)(?: |$))+$',
);
/** Whoever is responsible for a thing is a person, whatever the thing is. */
const PERSON_LAST =
  /\b(?:(?:yetkili|ilgili|irtibat|iletisim|aranacak|sorumlu) kisi(?:si)?|yetkilisi|sorumlusu|temsilcisi|sahibi|muduru|yoneticisi|danismani|asistani|uzmani|doktoru|hekimi|ogretmeni|avukati|uyesi|uyeleri|yakini|(?:siparis|onay|talimat) veren|teslim (?:alan|eden)|(?:durumda )?aranacak|hazirlayan|onaylayan|(?:kaydi )?(?:acan|giren|olusturan|yapan) (?:kisi|kullanici|personel)|contact person|account manager|sales rep(?:resentative)?|created by|assigned to|approved by|prepared by)$/;
/** Only people have a surname, whatever else a heading says: "Firma yetkilisi adı soyadı". */
const SURNAME = /soyad|soyis|\b(?:sur|last|full|first)[ _]?name/;
const NAME_LAST = / ?(?:adi?|isi?mi?|name)$/;
const NAME_WORD = new RegExp(String.raw`\b(?:ad|adi|isim|ismi|ism|(?:${SOMEBODY}|cari|anne|baba|es)adi?|(?:user|customer|client|patient|contact)?name)\b`);

/** Headings under which a name stands for something else. */
const NAMED_WORKS =
  /\b(?:sayfa\w*|url\w*|link\w*|site\w*|domain|host|kitap\w*|kitab\w*|film\w*|eser\w*|dizi\w*|sarki\w*|anahtar kelime\w*|arama terim\w*|sorgu\w*|pages?|books?|movies?|songs?|keywords?|quer(?:y|ies)|search terms?)\b/;
const NAMED_THINGS =
  /\b(?:urun\w*|kampanya\w*|reklam\w*|kanal\w*|kayna[kg]\w*|cihaz\w*|kategori\w*|proje\w*|marka\w*|departman\w*|birim\w*|banka\w*|alan|alani|hizmet\w*|sinif\w*|ders|dersi|dersler|bolum\w*|grup\w*|grubu|takim\w*|ekip\w*|ekib\w*|paket\w*|ilac\w*|makine\w*|rol|rolu|pozisyon\w*|meslek|meslegi|model\w*|malzeme\w*|parca\w*|stok\w*|kumas\w*|renk|rengi|beden\w*|koleksiyon\w*|durum\w*|statu\w*|odeme\w*|kargo\w*|oda|kurs\w*|egitim\w*|sinav\w*|menu\w*|yemek|etiket\w*|ozellik\w*|varyant\w*|ihale\w*|products?|campaigns?|ad (?:name|set|group)|adset|channel|source|medium|device|category|projects?|brand|service|group|team|package|role|items?|sku|status)\b/;
const NAMED_PLACES =
  /\b(?:yer|yeri|mekan\w*|konum\w*|sehir|sehri|sehirler|il|ili|iller|ilce\w*|ulke\w*|magaza\w*|sube|subesi|subeler|depo|deposu|depolar|okul\w*|hastane\w*|mahalle\w*|semt\w*|cadde\w*|sokak|sokagi|koy|koyu|bolge\w*|durak\w*|hat|hatti|hatlar|istasyon\w*|tesis\w*|cit(?:y|ies)|locations?|countr(?:y|ies)|stores?|branch|warehouse|region|district|street|neighborhood)\b/;
/** Their names are no names of people, but people may well be named in them: a sole trader, a file about somebody. */
const NAMED_RECORDS =
  /\b(?:firma\w*|sirket\w*|kurum\w*|bayi|bayisi|tedarikci|satici|hesap|hesabi|dosya\w*|etkinlik\w*|sutun|tablo|liste|listesi|belge\w*|form|formu|rapor\w*|islem\w*|gorev\w*|company|file|account|event|column|table|list|document|report|task|sheet)\b/;
/** Companies as well as people stand here. */
const NAMED_PARTIES =
  /\b(?:cari|unvani|unvanlar|ticari unvan|(?:musteri|cari|fatura|firma) unvan|leh[td]ar|hissedar|karsi (?:taraf|hesap))\b|^(?:(?:musteri|alici|satici|gonderen|odeyen|ilgili|cari) )?(?:firma|firmasi|sirket|sirketi|kurum|kurulus|company|organi[sz]ation|hesap|bayi|satici|tedarikci|isveren|borclu|alacakli|vendor|supplier)(?: (?:adi|unvan|ismi|name))?$/;
/** Alone, "Unvan" is a company in a list of invoices and a profession in a list of employees. */
const STAFF = /\b(?:departman\w*|maas\w*|sicil|personel|calisan|pozisyon\w*|ise giris|birim\w*)\b/;
/** Somebody writes here freely, whatever it is about: "Ürün Notu", "Firma / Şahıs". */
const WRITTEN =
  /\b(?:not|notu|notlari?|aciklama\w*|detay\w*|yorum\w*|degerlendirme\w*|mesaj\w*|metin|metni|icerik|icerigi|konu|konusu|tale[bp]\w*|sikayet\w*|gorus\w*|oneri\w*|hatirlatma\w*|ozet\w*|gerekce\w*|sebe[bp]\w*|neden\w*|sahis|sahsi|kisi|kisiler|descriptions?|notes?|comments?|messages?|details?|remarks?|feedback|reviews?|text|summary|reason|subject)\b/;
const markerOf = (words) => {
  if (WRITTEN.test(words) || NAMED_RECORDS.test(words)) return 0;
  return NAMED_WORKS.test(words) ? WORKS : NAMED_THINGS.test(words) ? THINGS : NAMED_PLACES.test(words) ? PLACES : 0;
};
const isElse = (words) => [NAMED_WORKS, NAMED_THINGS, NAMED_PLACES, NAMED_RECORDS].some((pattern) => pattern.test(words));
/** Whether a heading asks for people: "Müşteri", "Proje sorumlusu", "Yetkili adı", and "Ad" when it is not that of a thing. */
const asksForPeople = (words) =>
  [words, words.replace(NAME_LAST, '')].some((own) => PERSON_ALONE.test(own) || PERSON_LAST.test(own)) ||
  SURNAME.test(words) ||
  (NAME_WORD.test(words) && !isElse(words));

/** Which words promise a kind of data, and which ones beside them say that the column holds something else. */
const PROMISES = [
  {
    flag: BIRTH,
    says: /\b(?:dogum\w*|dogdug|birth\w*|dob|d o b|dogtar\w*|dog tar\w*)\b/,
    unless: /^(?!.*\b(?:tarihi?|date|yili?|gunu?)\b).*\b(?:yer|yeri|place|sehir|city)\b/,
  },
  {
    flag: ADDRESS,
    says: /\b(?:adres|adresi|adresler|address|ikamet|ikametgah)\b/,
    unless: /\b(?:ip|mac|web|site|e ?posta|mail|email|url|sayfa|page)\b/,
  },
  {
    flag: SECRET,
    says: /\b(?:sifre|sifresi|parola|parolasi|password|passwd|pwd|sfr|passcode|secret|token|api ?key|private key|gizli anahtar|cvv|cvc|pin (?:no|kod|kodu|code)|(?:guvenlik|erisim|kurtarma) kodu|(?:security|access|recovery) code)\b|^pin$/,
  },
  {
    flag: IDENTITY,
    says: /\b(?:tckn?|tckn?o|tcno|vkn|vkno|t ?c (?:no|numara|numarasi|kimlik)|tckimlik\w*|kimlik(?:no| no| numara| numarasi| seri)|vergi ?(?:no|numara|numarasi)|vergi (?:t ?c|kimlik|dairesi (?:ve )?no)|ehliyet no|sgk (?:no|sicil)|pasaport|passport|ssn|tax id|national id|identity (?:no|number))\b|^(?:t ?c|kimlik|v n|v no)$/,
  },
  {
    flag: PHONE,
    says: /\b(?:(?:cep|ev|is|sabit|mobil)?tel(?:no|nr|efon\w*)?|tlf|gsm|gsmno|cep|cepno|faks|phone|fax|(?:mobil|mobile|whats ?app|iletisim|irtibat) (?:no|numara|numarasi|number|hatti))\b|^(?:iletisim|irtibat|whats ?app)(?: bilgi(?:si|leri))?$/,
    unless:
      /\b(?:model|modeli|marka|markasi|seri|imei|fatura|faturasi|adet|adedi|sayisi|tutar|tutari|ucret|ucreti|bedel|bedeli|gider|gideri|tiklama|arama|oturum|trafik|clicks|calls|users|sessions|visits|views|traffic|count)\b/,
  },
  { flag: EMAIL, says: /\b(?:e ?posta\w*|e ?mail\w*|mail|mailadres\w*)\b/ },
  { flag: IBAN, says: /\b(?:iban\w*|(?:banka )?hesap (?:no|numara|numarasi)|account (?:no|number))\b/ },
  { flag: CARD, says: /\b(?:kart ?no|kart numarasi|kk no|kredi karti|card ?no|card number|credit card)\b|^kart$/ },
  { flag: PLATE, says: /\b(?:plaka|plakasi|plakano|plate)\b|^arac(?: no)?$/ },
];
/** Beside a card number, the day it runs out is part of the secret. */
const EXPIRY = /\b(?:son kullanma|son kul|skt|gecerlilik|expiry|expiration|exp)\b/;

/** One address over several columns: "Mahalle", "Cadde/Sokak", "Kapı No", "Daire". */
const ADDRESS_PART =
  /^(?:(?:mah|mahalle|mahallesi|cad|cadde|caddesi|sok|sokak|sokagi|bulvar|bulvari|(?:dis |ic )?kapi|bina|blok|daire|kat|apartman|apt|koy|posta kodu|street|house|building|apartment|zip|postal code|postcode)(?: (?:adi|ismi|no|nosu|numarasi|name|number|code))?(?: |$))+$/;
const STREET = /\b(?:cad|sok|bulvar|kapi|street|house)/;
/** Two signs out of three are needed: a street, a second part of it, or the names of the people who live there. */
function addressParts(words, named) {
  const parts = [];
  words.forEach((own, column) => {
    if (ADDRESS_PART.test(own) || (own === 'no' && parts.at(-1) === column - 1)) parts.push(column);
  });
  const signs = Number(parts.some((column) => STREET.test(words[column]))) + Number(parts.length > 1) + Number(named);
  return parts.length && signs > 1 ? parts : [];
}

/** "Sütun 3" says nothing about what is in it. */
const UNNAMED = /^(?:sutun|kolon|alan|column|col|field)(?: ?[a-z]{1,2}| ?\d+)?$/;
/** Forms ask "Adınız soyadınız" and "Telefonunuz". */
const YOURS = /(?<=\b[a-z]{2,})(?:[iu]?n[iu]z)\b/g;
/** A long question may speak of a name or an address without asking for one; numbers show by themselves what they are. */
const LONG = 60;
const NUMBERS = PHONE | EMAIL | IBAN | CARD | PLATE | IDENTITY | BIRTH;

/** "MusteriSoyadi", "TCKimlikNo" and "Tel2" are several words as well. An iPhone is one. */
const JOINTS = /(?<=\p{Ll})(?<!(?<!\p{L})i)(?=\p{Lu})|(?<=\p{Lu})(?=\p{Lu}\p{Ll})|(?<=\p{L})(?=\d)|(?<=\d)(?=\p{L})/gu;
export const wordsOf = (label) => plain((label ?? '').replace(JOINTS, ' ')).replace(YOURS, '').trim();

/**
 * What is known about whole columns: `Map<column, flags>`. Headings say most of it. `people` and `births` are columns
 * whose values have told what they are.
 */
export function columnContext(labels, { people = [], births = [] } = {}) {
  const context = new Map();
  const add = (column, flags) => context.set(column, (context.get(column) ?? 0) | flags);
  const words = Array.from(labels, wordsOf);
  words.forEach((own, column) => {
    if (!own || UNNAMED.test(own)) return;
    let flags = asksForPeople(own) ? NAME : markerOf(own);
    for (const { flag, says, unless } of PROMISES) if (says.test(own) && !unless?.test(own)) flags |= flag;
    if (own.length > LONG) flags &= NUMBERS;
    else if (NAMED_PARTIES.test(own) || (own === 'unvan' && !words.some((other) => STAFF.test(other)))) flags |= PARTIES;
    if (flags) add(column, flags);
  });
  for (const column of people) add(column, NAME);
  for (const column of births) add(column, BIRTH);
  const holds = (flag) => [...context.values()].some((flags) => flags & flag);
  if (holds(CARD)) words.forEach((own, column) => EXPIRY.test(own) && add(column, SECRET));
  for (const column of addressParts(words, holds(NAME))) add(column, ADDRESS);
  return context;
}

/** The first letters of "doğum tarihi" may stand for other dates as well: then the values have to agree. */
const BIRTH_SHORT = /^(?:d ?t|d ?tar|d ?tarih|d ?tarihi|d ?yil|d ?yili)$/;
/** A date of something else. */
const OTHER_DATE =
  /\b(?:kurulus|giris|baslangic|baslama|bitis|tescil|kayit|uyelik|sozlesme|fatura|siparis|islem|belge|vade|teslim|teslimat|odeme|tahsilat|guncelleme|son|ilk|olusturma|evlilik|nikah|vefat|olum|mezuniyet|ise|isten|cikis|satis|alis|imza|gecerlilik|muayene|sigorta|police|yayin|basim|uretim|imal|yapim|insaat|model|acilis|kapanis|hizmet|hire|start|end|created|updated|order|invoice|due|payment|release|published|joined)\b/;
const YEAR = 365.25 * 864e5;
/** Dates of birth under a heading that does not say so, or without any: they lie far back, in many years, beside names. */
export function findBirths(labels, sample, context, now = Date.now()) {
  if (![...context.values()].some((flags) => flags & NAME)) return [];
  const found = [];
  for (let column = 0; column < (sample[0]?.length ?? 0); column++) {
    if ((context.get(column) ?? 0) & ALL) continue;
    const words = wordsOf(labels?.[column]);
    const short = BIRTH_SHORT.test(words);
    if (OTHER_DATE.test(words)) continue;
    const values = [];
    for (const row of sample) {
      const text = row[column]?.trim();
      if (text) values.push(text);
    }
    const years = new Set();
    let dates = 0;
    let old = 0;
    for (const text of values) {
      const whole = short && /^(?:19|20)\d\d$/.test(text);
      const time = whole ? Date.UTC(Number(text), 6) : [readDate(text, 'dmy'), readDate(text, 'mdy')].find((own) => !Number.isNaN(own));
      if (time === undefined) continue;
      dates++;
      const age = (now - time) / YEAR;
      if (age < (short ? 3 : 15) || age > 110) continue;
      old++;
      years.add(new Date(time).getUTCFullYear());
    }
    if (dates < 3 || dates < values.length * 0.9 || old < dates * 0.8) continue;
    if (years.size >= (short ? 2 : Math.min(5, Math.ceil(dates / 2)))) found.push(column);
  }
  return found;
}

/** Whether a heading is personal data itself: a number or an address that stands for itself, or the full name of somebody. */
export const detectHeading = (label) => (detect(label, WORKS) & CLEAR) | (areNames([label], true) ? NAME : 0);
/** Personal data anywhere in the headings of a table: `{ flags, names }` for each, with the places of its names. */
export const detectHeadings = (labels, people) =>
  namesInHeadings(labels, people).map((names, column) => ({ flags: (detect(labels[column] ?? '', WORKS) & CLEAR) | (names.length ? NAME : 0), names }));

const EXAMPLE = /(?<!\p{L})(?:örn|örnek|örneğin|ör|example|e\.g|ex)(?!\p{L})/iu;
/**
 * "Telefon numaranız (örn. 0532 111 22 33)" is a heading although it holds a number: its words say what is asked for.
 * "Tel: 0532 111 22 33" is not when the cell below begins with the same words.
 */
export function explains(label, flags, below) {
  const words = remains(label, flags);
  if (!words || plain(words) === plain(remains(below, detect(below, WORKS)) ?? '')) return false;
  return EXAMPLE.test(words) || !!((columnContext([words]).get(0) ?? 0) & ALL);
}
