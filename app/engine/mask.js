// Three ways to hide a value: completely, partly, or behind a consistent alias.
import {
  ADDRESS,
  ALL,
  BIRTH,
  CARD,
  DETECTORS,
  EMAIL,
  HIDDEN,
  IBAN,
  IDENTITY,
  IP,
  NAME,
  PHONE,
  PLATE,
  SECRET,
  WHOLE,
  apart,
  isAddressWord,
  isToken,
  remains,
  simplify,
  spans,
} from './detect.js';
import { hmac, shortCode } from './hash.js';
import { fold, lower, plain } from './text.js';

export { HIDDEN };
export const FULL = 'full';
export const PARTIAL = 'partial';
export const ALIAS = 'alias';
export const MASK_MODES = [
  { key: FULL, title: 'Tam maskele', note: 'Değerin yerine [GİZLİ] yazar.' },
  { key: PARTIAL, title: 'Kısmen göster', note: 'Tanımaya yetecek kadarını bırakır.' },
  { key: ALIAS, title: 'Takma ad ver', note: 'Bu tabloda aynı değer hep aynı kodu alır. Başka bir dosyada kodlar değişir.' },
];

const DOTS = '•••';
const hideAll = (text) => text.replace(/[\p{L}\p{N}]/gu, '•');

/** Hides every digit except the first `head` and the last `tail`; spacing stays readable. */
function hideDigits(text, head, tail) {
  const total = (text.match(/\d/g) ?? []).length;
  if (total <= head + tail) return hideAll(text);
  let seen = 0;
  return text.replace(/\d/g, (char) => {
    seen++;
    return seen <= head || seen > total - tail ? char : '•';
  });
}

const PROVINCES = new Set(
  (
    'adana adiyaman afyon afyonkarahisar agri aksaray amasya ankara antalya antep ardahan artvin aydin balikesir bartin ' +
    'batman bayburt bilecik bingol bitlis bolu burdur bursa canakkale cankiri corum denizli diyarbakir duzce edirne ' +
    'elazig erzincan erzurum eskisehir gaziantep giresun gumushane hakkari hatay icel igdir isparta istanbul izmir ' +
    'kahramanmaras karabuk karaman kars kastamonu kayseri kilis kirikkale kirklareli kirsehir kocaeli konya kutahya ' +
    'malatya manisa maras mardin mersin mugla mus nevsehir nigde ordu osmaniye rize sakarya samsun sanliurfa siirt ' +
    'sinop sirnak sivas tekirdag tokat trabzon tunceli urfa usak van yalova yozgat zonguldak'
  ).split(' '),
);
/** "Kadıköy/İstanbul" at the end of an address. Anything else there could belong to a person. */
function townOf(text) {
  const [place, town, province] = /(?<![\p{L}.])([\p{L}.]{1,40})\s{0,3}\/\s{0,3}(\p{L}{3,14})$/u.exec(text.slice(-80)) ?? [];
  if (!place || isAddressWord(town) || isAddressWord(town + ' ')) return '';
  return [town, province].some((word) => PROVINCES.has(plain(word))) ? place.trim() : '';
}

/** What is left to recognise a value by. `text` is the exact match or, when that is not known, the whole cell. */
function partial(raw, flag) {
  const text = simplify(raw);
  const body = text.trim();
  // Digits may stay at the end of a number, but not next to words that nobody has looked at.
  const isNumber = (body.match(/\p{L}/gu) ?? []).length <= 3;
  switch (flag) {
    case EMAIL: {
      const [, name, host] = /^([^\s@]+)(@[^\s@]+)$/.exec(body) ?? [];
      if (!name) return DOTS;
      const letters = [...name];
      return (letters.length > 2 ? letters[0] : '') + DOTS + host;
    }
    case PHONE:
      return isNumber ? hideDigits(text, /^\s*\+?90/.test(text) ? 2 : 0, 2) : DOTS;
    case IDENTITY:
      return isNumber ? hideDigits(text, 0, 2) : DOTS;
    case CARD:
      return isNumber ? hideDigits(text, 0, 4) : DOTS;
    case IBAN: {
      const [start, country] = /^([a-z]{2})?[ .-]?\d{2}(?=[a-z0-9 .-]+$)/i.exec(body) ?? [];
      if (!start) return DOTS;
      const total = (text.match(/[a-z0-9]/gi) ?? []).length;
      let seen = 0;
      return text.replace(/[a-z0-9]/gi, (char) => (++seen <= (country ? 2 : 0) || seen > total - 4 ? char : '•'));
    }
    case IP: {
      const v4 = /^(\d{1,3}\.\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(body);
      if (v4) return v4[1] + '.•.•';
      return /^[a-f\d]+:[a-f\d:]+$/i.test(body) ? body.split(':').slice(0, 2).join(':') + ':' + DOTS : DOTS;
    }
    case PLATE:
      return /^\d{2}(?!\d)/.test(body) ? body.slice(0, 2) + ' ' + DOTS : DOTS;
    case NAME: {
      const words = body.split(/\s+/).slice(0, 5).map((word) => (/^\p{L}/u.test(word) ? [...word][0] : '') + DOTS);
      return words.filter((word, i) => word !== DOTS || words[i - 1] !== DOTS).join(' ');
    }
    case BIRTH: {
      const year = /(?<!\d)(?:19|20)\d{2}(?!\d)/.exec(text);
      return year ? hideAll(text.slice(0, year.index)) + year[0] + hideAll(text.slice(year.index + 4)) : hideAll(text);
    }
    case ADDRESS: {
      const place = townOf(body);
      return place ? DOTS + ' ' + place : DOTS;
    }
    case SECRET:
      return isToken(body) ? body.slice(0, 4) + '••••••••' : DOTS;
    default: {
      const letters = [...body];
      return (letters.length > 2 ? letters[0] : '') + DOTS;
    }
  }
}

/** Different spellings of the same value must receive the same alias. */
function canonical(text, flag) {
  const value = flag === SECRET ? text.trim().normalize('NFC') : simplify(text).trim().normalize('NFC');
  switch (flag) {
    case PHONE:
      return value.replace(/\D/g, '').replace(/^(?:0090|90(?=\d{10}$)|0)/, '');
    case IDENTITY:
    case CARD:
      return value.replace(/\D/g, '') || value;
    case IBAN:
    case PLATE:
      return value.replace(/[^a-z0-9]/gi, '').toUpperCase();
    case EMAIL:
    case IP:
      return lower(value);
    case SECRET:
      return value;
    default:
      return fold(value).replace(/\s+/g, ' ');
  }
}

const CODES = new Map(DETECTORS.map(({ flag, code }) => [flag, code]));
/** A cell can match several categories; the most specific one names it. */
const ORDER = [SECRET, CARD, IBAN, EMAIL, IDENTITY, PHONE, IP, PLATE, BIRTH, ADDRESS, NAME];
export const leading = (flags) => ORDER.find((flag) => flags & flag) ?? 0;

export function createMasker(key) {
  const known = new Map();
  let sign;
  function alias(text, flag) {
    const id = flag + ':' + canonical(text, flag);
    let code = known.get(id);
    if (code === undefined) {
      sign ??= hmac(key);
      code = (CODES.get(flag) ?? 'kod') + '-' + shortCode(sign(id));
      if (known.size > 200000) known.clear();
      known.set(id, code);
    }
    return code;
  }
  /**
   * `flags` is what was recognised in the value. With `whole` the value is hidden to its last word, as for a column that
   * somebody has chosen to hide; without it, the text around the matches stays.
   */
  function mask(text, flags, mode, whole = false) {
    if (mode !== PARTIAL && mode !== ALIAS) return HIDDEN;
    const strict = WHOLE.find((flag) => flags & flag);
    const found = strict || !flags || (whole && mode === ALIAS) ? null : spans(text, flags & ALL);
    const exact = found?.length && (!whole || !remains(text, flags & ALL).trim());
    if (!exact) {
      if (mode === ALIAS) return alias(text, leading(flags));
      return partial(text, strict ?? (whole && found?.length ? 0 : leading(flags)));
    }
    return replaced(text, found, mode);
  }
  /** Something else in these places of a text. The rest of it stays. */
  function replaced(text, found, mode) {
    const change = mode === PARTIAL ? partial : mode === ALIAS ? alias : () => HIDDEN;
    let out = '';
    let at = 0;
    for (const { start, end, flag, rest } of found) {
      const own = text.slice(start, end);
      out += text.slice(at, start) + (rest && mode !== FULL ? hideAll(own) : change(own, flag));
      at = end;
    }
    return out + text.slice(at);
  }
  /**
   * A heading keeps its words, and only the personal data in it goes: "Telefonunuz (örn. [GİZLİ])", "[GİZLİ] Giriş".
   * `names` are the places of the people in it.
   */
  mask.heading = (text, flags, mode, names = []) => {
    const people = flags & NAME ? names.map((place) => ({ ...place, flag: NAME })) : [];
    const others = flags & ~NAME ? spans(text, flags & ~NAME) : [];
    // What has no place of its own takes the whole heading along.
    if (!others || (flags & NAME && !people.length)) return mask(text, flags, mode);
    return replaced(text, apart([...people, ...others]), mode);
  };
  return mask;
}
