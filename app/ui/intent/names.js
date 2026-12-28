// Finds the table's own words in typed text: column names, however they are inflected or shortened, and cell values.
import { DETECTORS, NAME, detect, remains } from '../../engine/detect.js';
import { fold } from '../../engine/text.js';
import { readBoolean } from '../../engine/values.js';
import { tokenize } from './tokens.js';
import {
  NOMINATIVE,
  ORDER,
  isVowel,
  looseEnding,
  markedEnding,
  nearEnding,
  nounEnding,
  RELATIVE,
  stemsOf,
  unsoftened,
} from './turkish.js';
import { weightOf } from './lexicon.js';

/** Words that name the same thing in most tables. They only count when no column carries the word itself. */
const SAME_THING = [
  'tutar fiyat ucret bedel para ciro gelir kazanc hasilat satis meblag',
  'sehir il kent',
  'ziyaretci ziyaret trafik oturum kullanici',
  'tiklama tik click clicks',
  'gosterim goruntulenme impression impressions',
  'not aciklama yorum',
  'durum statu status asama',
  'kaynak kanal source',
  'sayfa url link page',
  'tarih date gun zaman',
  'adet miktar',
  'donusum conversion conversions cevrim',
  'maas ucret',
  'dogum yas',
  'harcama maliyet gider masraf tutar butce',
].map((words) => words.split(' '));

const wordsOf = (text) =>
  tokenize(text)
    .filter(({ kind }) => kind !== 'sign')
    .map(({ word }) => word)
    .filter(Boolean);

/** The forms a word of a heading is typed in: "tarihi" also as "tarih", "notlar" also as "not". */
function formsOf(word) {
  const forms = stemsOf(word).map((stem) => ({ ...stem, quality: 1 }));
  const bare = /^(..+[aeiou])s[iu]$/.exec(word) ?? /^(..*[^aeiou])[iu]$/.exec(word);
  if (bare) forms.push(...stemsOf(bare[1]).map((stem) => ({ ...stem, quality: 0.94 })));
  const single = /^(..+)l[ae]r$/.exec(word);
  if (single) forms.push(...stemsOf(single[1]).map((stem) => ({ ...stem, quality: 0.92 })));
  return forms;
}

/** The kinds of personal data a column is there for. In a note they only turn up now and then. */
function kindsOf({ flags = 0, about = 0, values = [] }) {
  if (!flags || !values.length) return flags;
  const cells = values.map((value) => String(value).slice(0, 200));
  const isOnly = (text, flag) => detect(text) & flag && !/\p{L}{2}/u.test(remains(text, flag));
  // Columns of names are known by their values as well; see `columnContext`.
  const isFor = (flag) => about & flag || (flag !== NAME && cells.filter((text) => isOnly(text, flag)).length * 2 > cells.length);
  return DETECTORS.reduce((kinds, { flag }) => (flags & flag && isFor(flag) ? kinds | flag : kinds), 0);
}

function compileColumn(source) {
  const words = wordsOf(source.name);
  const head = wordsOf(source.name.split(/[([]/)[0]).length || words.length;
  return {
    ...source,
    id: source.column,
    words,
    // "Tutar (USD)" is also just "tutar", though a column called "Tutar" comes first.
    head,
    letters: words.slice(0, head).join('').length,
    forms: words.map(formsOf),
    type: source.type ?? { kind: 'text' },
    // "Sipariş No" and "Ürün Adı" name the things that the rows are about.
    labels: head > 1 && (IS_LABEL.test(words[head - 1]) || IS_NAME.test(words[head - 1])),
    named: head > 1 && IS_NAME.test(words[head - 1]),
    adds: source.type?.kind === 'number' && !source.type.years && !IS_LABEL.test(words[head - 1] ?? ''),
    rate: source.type?.unit === '%',
    folded: (source.values ?? []).map((value) => fold(String(value))),
    kinds: kindsOf(source),
  };
}

/** "Sipariş" above 1, 2, 3, 4: running numbers name the rows, and their sum says nothing. */
function isCounter({ words, head, values = [] }, rows) {
  if (!THINGS.test(words[head - 1] ?? '') || values.length < 4 || values.length < Math.min(rows, 60)) return false;
  const numbers = values.map((value) => (/^\d+$/.test(value) ? Number(value) : NaN)).sort((a, b) => a - b);
  return numbers.every((n, i) => !i || n === numbers[i - 1] + 1);
}

function compileValues(columns) {
  const whole = new Map();
  const pieces = new Map();
  const states = [];
  const put = (map, word, entry) => (map.has(word) ? map.get(word).push(entry) : map.set(word, [entry]));
  for (const { id, values = [], type } of columns)
    for (const value of values) {
      const text = String(value).trim();
      if (!text || text.length > 80 || type.kind === 'number' || type.kind === 'date') continue;
      const words = wordsOf(text);
      if (!words.length) continue;
      const entry = { column: id, value: text, words };
      put(whole, words[0], entry);
      const state = stateOf(words.at(-1));
      if (state) states.push({ ...entry, ...state });
      if (words.length > 1) for (const word of new Set(words)) if (word.length > 2) put(pieces, word, entry);
    }
  return { whole, pieces, states: [...states, ...columns.flatMap(answersOf)] };
}

/**
 * "Ödendi" above cells such as "Evet" and "Hayır": there "Hayır" is what "Ödenmedi" would say in a cell of its own.
 * `same` holds the other spellings of the answer.
 */
function answersOf({ id, words, type, values = [] }) {
  const said = /^m[iu]$/.test(words.at(-1)) ? words.slice(0, -1) : words;
  const state = type.kind === 'boolean' && said.length ? stateOf(said.at(-1)) : null;
  if (!state) return [];
  return [true, false].flatMap((answer) => {
    const [value, ...same] = new Set(values.map((text) => String(text).trim()).filter((text) => readBoolean(text) === answer));
    return value === undefined
      ? []
      : [{ column: id, value, same, words: said, heading: said.join(' '), stem: state.stem, denied: state.denied === answer }];
  });
}

/** Numbers that only name a thing: a sum of years or codes says nothing. */
const IS_LABEL = /^(?:yil|kod|no|numara|id|sira)(?:[iu]|s[iu])?$/;
const IS_NAME = /^(?:ad|adi|isim|ismi|name)$/;

const PLACES = ['İlk', 'İkinci', 'Üçüncü', 'Dördüncü', 'Beşinci', 'Altıncı', 'Yedinci', 'Sekizinci', 'Dokuzuncu'];
/** Columns with the same name are told apart: "İkinci Ad". */
function nameTwins(columns) {
  const byName = new Map();
  for (const column of columns) byName.set(column.name, [...(byName.get(column.name) ?? []), column]);
  for (const [name, twins] of byName)
    if (twins.length > 1)
      twins.forEach((column, i) =>
        Object.assign(column, { name: PLACES[i] ? `${PLACES[i]} ${name}` : `${name} (${i + 1})`, twins }),
      );
}

const known = new WeakMap();
/** The table as the parser sees it; built once for as long as `context.columns` stays the same array. */
export function indexTable(context) {
  let index = known.get(context.columns);
  if (!index) {
    const columns = context.columns.map(compileColumn);
    for (const column of columns) column.adds &&= !isCounter(column, context.rows);
    nameTwins(columns);
    const words = new Set(columns.flatMap((column) => column.words));
    index = { columns, words, byId: new Map(columns.map((column) => [column.id, column])), ...compileValues(columns) };
    known.set(context.columns, index);
  }
  return index;
}

/** Bits of the ending when `token` is `form` with an ending. */
function endingAfter(token, { text, soft }) {
  if (token.kind === 'sign' || token.kind === 'date') return 0;
  if (!token.word.startsWith(text)) return 0;
  const rest = token.word.slice(text.length);
  if (token.tail) return rest ? 0 : markedEnding(text, token.tail);
  if (!rest) return soft ? 0 : NOMINATIVE;
  if (soft && !isVowel(rest[0])) return 0;
  // "ile" is a word of its own, also in a table with a column called "İl".
  if (text.length < 3 && !weightOf(token)) return 0;
  // "googleı", "kdvsi": names and abbreviations end in sounds that their spelling does not show.
  return nounEnding(text, rest) || (!soft && (text.length > 4 || !/[aeiou]/.test(text)) ? looseEnding(rest) : 0);
}

function matchWord(token, forms) {
  let best = null;
  for (const form of forms) {
    const bits = endingAfter(token, form);
    if (!bits) continue;
    if (!best || form.quality > best.quality) best = { bits, quality: form.quality };
    else if (form.quality === best.quality) best.bits |= bits;
  }
  return best;
}

const isGap = (token) => token.kind === 'sign' && /^[-/.&()]$/.test(token.word);

const MONEY =
  /^(?:tutar|fiyat|ucret|bedel|para|ciro|gelir|kazanc|hasilat|satis|meblag|harcama|maliyet|gider|masraf|maas|prim|butce|borc|alacak|bakiye|kira|kdv|price|amount|cost)/;
export const isMoney = ({ type, words }) =>
  type.kind === 'number' && (/[₺$€£]/.test(type.unit) || words.some((word) => MONEY.test(word)));
export const saysPrice = (clause) =>
  clause.tokens.slice(clause.from, clause.to).some(({ word }) => /^(?:pahali|ucuz)/.test(word));
/** "En pahalı", "en ucuz" speak of money: such columns first, when there are any. */
export function byPrice(clause, columns) {
  if (!saysPrice(clause)) return columns;
  const priced = columns.filter(isMoney);
  return priced.length ? priced : columns;
}

/** "siparişleri", "faturalar" stand for the rows, not for the column "Sipariş No". */
export function isRowNoun(clause, ref) {
  const { labels, flags } = clause.table.byId.get(ref.column);
  return labels && !flags && ref.quality < 0.9 && !clause.at(ref.to, 'column');
}

/** What rows are about: "izmir siparişlerini sil" takes rows away. */
const THINGS =
  /^(?:siparis|fatura|urun|islem|kayit|kayd|satir|musteri|kisi|insan|uye|calisan|personel|hasta|ogrenci|veli|kullanici|abone|yetkili|firma|sirket|tedarikci|bayi|sube|magaza|okul|kampanya|kalem|parca|dosya|belge|sozlesme|police|hasar|talep|basvuru|bilet|rezervasyon|randevu|odeme|tahsilat|satis|gider|gelir|masraf|harcama|hareket|sefer|arac|daire|sayfa|sayim|teklif|gonderi|kargo|ziyaret)/;
const NAMES = /^(?:ad|isim|ism|soyad|soyis)/;
const TEXTS = /^(?:not|aciklama|yorum|mesaj|detay|adres|unvan|metin|bilgi)/;
/**
 * "Telefonları", "maaşları" and "notları" are cells of a row. "Siparişleri", "müşterileri" and "ürünleri" are the rows
 * themselves, also where a column has that name.
 */
export function isCellNoun(clause, ref) {
  const { word } = clause.tokens[ref.from];
  if (THINGS.test(word)) return ref.to - ref.from > 1 && ref.quality >= 0.9;
  if (ref.key) return true;
  const { type, flags } = clause.table.byId.get(ref.column);
  if (isRowNoun(clause, ref)) return false;
  if (type.kind === 'number' || type.kind === 'date' || TEXTS.test(word)) return true;
  return flags === NAME ? NAMES.test(word) : !!flags;
}

/** "ne kadar satmışız", "en çok harcayan": they speak of money, although no column is named. */
const SPENDING = /^(?:sat(?:m|t|i[lsy]|[ae]n)|kazan|harca|alisveris|tahsil)/;
export const spends = (clause) => {
  const at = clause.tokens.findIndex(({ word }, i) => i >= clause.from && i < clause.to && SPENDING.test(word));
  if (at < 0 || clause.columns.some(({ from, to }) => from <= at && to > at)) return null;
  const helping = /^(?:yap|et|ed)/.test(clause.tokens[at + 1]?.word ?? '') && at + 1 < clause.to;
  return { from: at, to: at + 1 + Number(helping) };
};

const PERSON = /^(?:musteri|kisi|uye|calisan|personel|hasta|ogrenci|kim(?:ler)?$)/;
/** "Her müşteri bir kez geçsin" is about the column that holds the names. */
export function findPerson(clause, flag) {
  const at = clause.tokens.findIndex(({ word }, i) => i >= clause.from && i < clause.to && PERSON.test(word));
  const column = clause.table.columns.find(({ flags }) => flags === flag);
  return at >= 0 && column ? { from: at, to: at + 1, column: column.id } : null;
}

/** The longest run of the column's words that starts at token `from`. */
function matchName(tokens, from, column) {
  let best = null;
  for (let start = 0; start < column.words.length; start++) {
    // "500 tl" is an amount, also when a column is called "Tutar (TL)".
    if (start >= column.head && tokens[from - 1]?.kind === 'number') break;
    let at = from;
    let quality = 1;
    let letters = 0;
    let bits = 0;
    let to = from;
    let count = 0;
    for (let word = start; word < column.words.length && at < tokens.length; word++) {
      if (count && isGap(tokens[at])) at++;
      const match = tokens[at] && matchWord(tokens[at], column.forms[word]);
      if (!match) break;
      count++;
      quality = Math.min(quality, match.quality);
      letters += column.words[word].length;
      ({ bits } = match);
      to = ++at;
      // An ending closes the name: "kaynağın sayfası" is not one column.
      if (!(match.bits & NOMINATIVE) || tokens[to - 1].tail) break;
    }
    if (!count) continue;
    if (tokens[to]?.word === ')' && tokens.slice(from, to).some(({ word }) => word === '(')) to++;
    const share = Math.min(1, letters / column.letters);
    if (share < 1 && column.words[start].length < 2) continue;
    const whole = !start && count >= column.head;
    const score = whole
      ? quality * (count < column.words.length ? 0.95 : 1)
      : quality * (0.55 + 0.3 * Math.min(share, 0.95)) + (start ? 0 : 0.03) + (column.named ? 0.01 : 0);
    if (!best || score > best.quality) best = { from, to, bits, quality: score };
  }
  return best;
}

/** A heading in quotes is a single word of the text, however many words it has itself: "“Satış Fiyatı”nı gizle". */
function matchQuoted(token, from, { words, head }) {
  if (token.kind !== 'quote' && token.kind !== 'literal') return null;
  const said = wordsOf(token.text).join(' ');
  const quality = said === words.join(' ') ? 1 : said === words.slice(0, head).join(' ') ? 0.95 : 0;
  return quality ? { from, to: from + 1, bits: token.tail ? looseEnding(token.tail) : NOMINATIVE, quality } : null;
}

/** At most one letter wrong, missing, extra, or swapped with its neighbour. */
function isNear(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let start = 0;
  while (start < a.length && a[start] === b[start]) start++;
  let [endA, endB] = [a.length, b.length];
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const [restA, restB] = [endA - start, endB - start];
  if (restA <= 1 && restB <= 1) return true;
  return restA === 2 && restB === 2 && a[start] === b[start + 1] && a[start + 1] === b[start];
}

/** Bits of the ending when `word` starts with a misspelt `stem`, else 0; `ending` reads what is left over. */
export function typoEnding(word, stem, ending = (rest) => (rest ? nearEnding(stem, rest) : NOMINATIVE)) {
  if (word[0] !== stem[0] || stem.length < 4) return 0;
  for (const length of [stem.length, stem.length - 1, stem.length + 1]) {
    if (length > word.length || length < 4 || !isNear(word.slice(0, length), stem)) continue;
    const bits = ending(word.slice(length));
    if (bits) return bits;
  }
  return 0;
}

const matchTypo = (token, forms) => forms.reduce((bits, { text }) => bits || typoEnding(token.word, text), 0);

/** Cell values with one letter wrong: "gogle", "instgramdan". */
export function guessValues(tokens, table, covered) {
  const out = [];
  tokens.forEach((token, from) => {
    if (covered.has(from) || token.kind !== 'word' || token.word.length < 5 || weightOf(token) < 1) return;
    // "Satışçıları göster": the people of "Satış"
    const [, place, rest] = /^(.{3,}?)c[iu](l[ae]r[a-z]*|n?[iu]n?)?$/.exec(token.word) ?? [];
    const own = place && table.whole.get(place)?.filter(({ words }) => words.length === 1);
    if (own?.length) {
      const [{ column, value }] = own;
      const columns = [...new Set(own.map((entry) => entry.column))];
      const bits = rest ? nounEnding(token.word.slice(0, -rest.length), rest) : NOMINATIVE;
      out.push({ from, to: from + 1, bits: bits || NOMINATIVE, value, columns, column, quality: 0.85, rivals: [] });
      return;
    }
    for (const [word, entries] of table.whole) {
      const [{ column, value, words }] = entries;
      const bits = words.length === 1 && word.length > 4 ? typoEnding(token.word, word) : 0;
      if (!bits) continue;
      const columns = [...new Set(entries.map((entry) => entry.column))];
      out.push({
        from,
        to: from + 1,
        bits: bits | looseEnding(token.tail),
        value,
        columns,
        column,
        quality: 0.75,
        rivals: [],
      });
      return;
    }
  });
  return out;
}

const sharedStart = (a, b) => {
  let n = 0;
  while (n < a.length && a[n] === b[n]) n++;
  return n;
};

const wordBits = (token, name) => stemsOf(name).reduce((bits, stem) => bits | endingAfter(token, stem), 0);

function guessColumn(token, columns, words, unfinished) {
  const out = [];
  const { word } = token;
  if (token.kind !== 'word') return out;
  for (const column of columns) {
    for (const [i, own] of column.words.entries()) {
      if (unfinished && word.length > 1 && own.startsWith(word) && own !== word)
        out.push({
          column: column.id,
          bits: NOMINATIVE,
          quality: 0.5 + (0.4 * word.length) / own.length - (i ? 0.05 : 0),
          partial: true,
        });
      if (word.length < 4 || !weightOf(token)) continue;
      const bits = matchTypo(token, column.forms[i]);
      if (bits)
        out.push({
          column: column.id,
          bits,
          quality: 0.72 * (0.7 + (0.3 * own.length) / column.words.join('').length),
        });
      // "tıklanan" speaks of "Tıklama", "ziyaret edilen" of "Ziyaretçi".
      const shared = sharedStart(word, own);
      // "Satılan" is no "Satıcı".
      if (shared >= 5 || (shared >= 4 && shared >= own.length * 0.6 && !/c[iu]$/.test(own)))
        out.push({ column: column.id, bits: 0, quality: 0.5, derived: true });
    }
  }
  if (out.length) return out;
  for (const group of SAME_THING) {
    const said = group.find(
      (name) => !words.has(name) && (wordBits(token, name) || (name.length > 5 && sharedStart(word, name) > 4)),
    );
    if (!said) continue;
    const bits = wordBits(token, said);
    for (const column of columns)
      if (column.forms.some((forms) => forms.some(({ text }) => group.includes(text))))
        out.push({ column: column.id, bits, quality: 0.48 });
  }
  return out;
}

/** Keeps the best reading of every stretch; close rivals for the same words become `others`. */
function settle(found) {
  const strength = ({ from, to, quality }) => quality + 0.25 * (to - from - 1);
  // Among near equals the column that stands first in the table wins.
  // "Ürün" is rather the column "Ürün Adı" than "Ürün Kodu".
  found.sort(
    (a, b) =>
      (Math.abs(strength(b) - strength(a)) < 0.06 ? !!b.named - !!a.named || a.column - b.column : 0) ||
      strength(b) - strength(a),
  );
  const kept = [];
  for (const ref of found) {
    const rival = kept.find((other) => ref.from < other.to && other.from < ref.to);
    if (!rival) kept.push({ ...ref, others: [] });
    else if (
      ref.from === rival.from &&
      ref.to === rival.to &&
      rival.quality - ref.quality < 0.16 &&
      rival.quality < 0.99
    ) {
      if (ref.column !== rival.column && !rival.others.includes(ref.column)) rival.others.push(ref.column);
    }
  }
  return kept.sort((a, b) => a.from - b.from);
}

/** "SKT’si geçenler" and the column "Son Kullanma Tarihi" */
function matchInitials(tokens, from, { words, head }) {
  const [token, next] = [tokens[from], tokens[from + 1]];
  if (head < 3 || token.kind !== 'word' || token.word !== words.slice(0, head).map(([first]) => first).join('')) return null;
  // The ending is often written apart: "skt si".
  const apart = !token.tail && next?.kind === 'word' && /^s[iu](?:n[a-z]*)?$/.test(next.word);
  const bits = token.tail ? looseEnding(token.tail) : apart ? looseEnding(next.word) : NOMINATIVE;
  return { from, to: from + (apart ? 2 : 1), bits, quality: 0.9 };
}

const PLACE_WORDS = new Set(['column', 'row', 'cell', 'table']);
/** Columns named in the text. `marks` says which tokens already have a meaning of their own. */
export function findColumns(tokens, table, { marks, open }) {
  const found = [];
  const taken = new Set();
  for (const mark of marks) if (!mark.partial) for (let i = mark.from; i < mark.to; i++) if (!mark.loose) taken.add(i);
  for (let from = 0; from < tokens.length; from++) {
    if (tokens[from].kind === 'sign') continue;
    let exact = false;
    const place = marks.some((mark) => mark.from === from && !mark.partial && PLACE_WORDS.has(mark.key));
    for (const column of table.columns) {
      const match =
        matchQuoted(tokens[from], from, column) ?? matchName(tokens, from, column) ?? matchInitials(tokens, from, column);
      if (!match) continue;
      if (match.quality < 0.9 && (place || (taken.has(from) && !weightOf(tokens[from])))) continue;
      exact = true;
      found.push({ ...match, column: column.id, named: column.named });
    }
    if (exact || (taken.has(from) && !marks.some((mark) => mark.from === from && mark.guessable))) continue;
    const unfinished = open && from === tokens.length - 1 && !tokens[from].tail;
    for (const guess of guessColumn(tokens[from], table.columns, table.words, unfinished))
      found.push({ from, to: from + 1, ...guess });
  }
  // "İletişim bilgileri" means all of these columns, not one of them.
  const together = [];
  for (const { key, from, to, bits, partial, group } of marks) {
    if (partial) continue;
    const detector = key.startsWith('category:') && DETECTORS.find((item) => item.key === key.slice(9));
    if (detector) {
      for (const column of table.columns)
        if (column.flags !== detector.flag) continue;
        else if (group) together.push({ from, to, bits, column: column.id, quality: 0.95, others: [] });
        else found.push({ from, to, bits, column: column.id, quality: 0.62 });
    } else if (key === 'dates') {
      for (const column of table.columns)
        if (column.type.kind === 'date') found.push({ from, to, bits, column: column.id, quality: 0.5 });
    }
  }
  return [...settle(found), ...together].sort((a, b) => a.from - b.from);
}

function matchValue(tokens, from, words, unfinished) {
  let at = from;
  let bits = NOMINATIVE;
  for (let i = 0; i < words.length; i++) {
    while (i && tokens[at] && isGap(tokens[at])) at++;
    const token = tokens[at];
    if (!token || token.kind === 'sign') return null;
    if (i < words.length - 1) {
      if (token.word !== words[i] || token.tail) return null;
    } else {
      const forms = stemsOf(words[i]);
      bits = forms.reduce((all, form) => all | endingAfter(token, form), 0);
      if (!bits) {
        const typing =
          unfinished &&
          at === tokens.length - 1 &&
          token.word.length > (at ? 2 : 1) &&
          !token.tail &&
          words[i].startsWith(token.word);
        return typing ? { to: at + 1, bits: NOMINATIVE, partial: true } : null;
      }
    }
    at++;
  }
  return { to: at, bits };
}

/** "Ödendi", "Bekliyor", "İncelemede" in a cell: what happened, and whether the word denies it ("Ödenmedi"). */
function stateOf(word) {
  const [, stem, denial] =
    /^(.{3,}?)(m[aeiu])?(?:[iu]?yor|[dt][iu]|m[iu]s)$/.exec(word) ?? /^(.{3,})m[ae]d[ae]$/.exec(word) ?? [];
  return stem ? { stem, denied: !!denial } : null;
}
/** "ödenen", "onaylanmamış": the same said of the rows. */
const DOING = /^(.{3,}?)(m[ae])?(?:y?[ae]n|m[iu]s)(?:[iu]n?|[ae]|d[ae]n?|l[ae]r[a-z]*)?$/;
/** "Kaç kişi çalışmıyor", "kaç sipariş ödenmedi" */
const DONE = /^(.{3,}?)(m[aeiu])?(?:[iu]?yor|[dt][iu])(?:l[ae]r)?$/;
const bare = (stem) => stem.replace(/[aeiu]$/, '');
/** Verbs that say nothing without the word in front of them: "iptal edilen", "teslim alınan". */
const HELPING = /^(?:ed|edil|ol|yap|yapil|ver|veril|al|alin)$/;

/**
 * What the word at `at` says about states of the table: "ödenmeyen" is "Ödenmedi" where such a cell exists,
 * and otherwise everything that is not "Ödendi". The words in front of the verb count as well: "teslim edilmeyen".
 */
function findStates(tokens, at, states) {
  if (tokens[at].kind !== 'word' || tokens[at].tail) return [];
  const doing = DOING.exec(tokens[at].word);
  const [, stem, denial] = doing ?? DONE.exec(tokens[at].word) ?? [];
  if (!stem) return [];
  const same = states.filter((state) => bare(state.stem) === bare(stem) && (doing || state.heading));
  if (!same.length) return [];
  const lead = ({ words }) => words.length - 1;
  const said = same.filter(({ words }) =>
    words.slice(0, -1).every((word, i) => tokens[at - words.length + 1 + i]?.word === word),
  );
  const longest = Math.max(...said.map(lead));
  const told = said.filter((state) => lead(state) === longest);
  // "Kısmen ödendi" is not what "ödenen" asks for, but "bekleyen" may well stand for "Onay bekliyor".
  const only = !HELPING.test(stem) && new Set(same.map(({ value, heading }) => heading ?? value)).size === 1;
  const fit = told.length || !only ? told : same;
  const agreeing = fit.filter(({ denied }) => denied === !!denial);
  return (agreeing.length ? agreeing : fit).map((state) => ({
    from: at - (told.length ? longest : 0),
    entry: state,
    denied: state.denied !== !!denial,
  }));
}

/** Words with a meaning of their own that are just as often the content of a cell: "iptal", "koyu", "açık". */
const LIKE_VALUES = new Set([
  'clean',
  'cancel',
  'undo',
  'redo',
  'dark',
  'light',
  'open',
  'full',
  'lock',
  'filled',
  'hidden',
  'be',
  'contains',
]);

/** Cell values named in the text: `{ from, to, bits, value, columns, quality, part }`. */
export function findValues(tokens, table, { marks, open }) {
  const found = new Map();
  const add = (from, match, { column, value, same = [] }, quality, part) => {
    const key = `${from}/${match.to}/${part ? '' : value}`;
    const ref = found.get(key);
    if (ref) {
      if (!ref.columns.includes(column)) ref.columns.push(column);
    } else found.set(key, { from, ...match, value, same, columns: [column], quality, part });
  };
  const meaning = (at) =>
    marks.some((mark) => !mark.partial && mark.from <= at && at < mark.to && !LIKE_VALUES.has(mark.key));
  // "Ödenmeyenleri sil" is finished; it is not on its way to "Silgi" or "Silivri".
  const isWord = (at) =>
    marks.some(
      (mark) =>
        !mark.partial &&
        mark.from <= at &&
        at < mark.to &&
        (mark.bits & ORDER || !(LIKE_VALUES.has(mark.key) || mark.key.startsWith('category:'))),
    );
  for (let from = 0; from < tokens.length; from++) {
    const token = tokens[from];
    if (token.kind === 'sign' || (token.kind === 'number' && !token.tail && tokens.length > 1)) continue;
    const last = open && from === tokens.length - 1;
    const firsts = new Set(
      token.kind === 'word' && !token.tail
        ? candidates(token.word)
        : [token.word, ...stemsOf(token.word).map(({ text }) => text)],
    );
    if (token.kind === 'literal' || token.kind === 'quote')
      for (const word of wordsOf(token.text).slice(0, 1)) firsts.add(word);
    for (const first of firsts)
      for (const entry of table.whole.get(first) ?? []) {
        const single =
          (token.kind === 'literal' || token.kind === 'quote') &&
          wordsOf(token.text).join(' ') === entry.words.join(' ');
        const match = single
          ? { to: from + 1, bits: token.tail ? looseEnding(token.tail) : NOMINATIVE }
          : matchValue(tokens, from, entry.words, last);
        if (match) add(from, match, entry, match.partial ? 0.6 : 1, false);
      }
    if (last && token.kind === 'word' && token.word.length > (from ? 2 : 1) && !token.tail && !isWord(from))
      for (const [first, entries] of table.whole)
        if (first.startsWith(token.word) && first !== token.word)
          for (const entry of entries) add(from, { to: from + 1, bits: NOMINATIVE, partial: true }, entry, 0.55, false);
    for (const { from: start, entry, denied } of findStates(tokens, from, table.states))
      add(start, { to: from + 1, bits: RELATIVE, state: true, ...(denied ? { denied } : {}) }, entry, 0.9, false);
    if (token.kind !== 'word' || token.word.length < 3 || weightOf(token) < 1 || meaning(from)) continue;
    for (const piece of firsts)
      for (const entry of table.pieces.get(piece) ?? []) {
        const bits = stemsOf(piece).reduce((all, form) => all | endingAfter(token, form), 0);
        if (bits)
          add(
            from,
            { to: from + 1, bits },
            { ...entry, value: token.tail || token.word === piece ? token.text : rawPiece(entry.value, piece) },
            0.9,
            true,
          );
      }
  }
  const refs = [...found.values()].sort((a, b) => b.to - b.from - (a.to - a.from) || b.quality - a.quality);
  const kept = [];
  for (const ref of refs) {
    const rival = kept.find((other) => ref.from < other.to && other.from < ref.to);
    if (!rival) kept.push({ ...ref, rivals: [] });
    else if (ref.from === rival.from && ref.to === rival.to && ref.partial && rival.partial) rival.rivals.push(ref);
  }
  return kept.sort((a, b) => a.from - b.from);
}

/** Every start of a word that could be a stem in front of an ending. */
const candidates = (word) =>
  Array.from({ length: Math.max(0, word.length - 1) }, (_, i) => word.slice(0, i + 2))
    .flatMap(unsoftened)
    .concat(word);

const rawPiece = (value, piece) => tokenize(value).find((token) => token.word === piece)?.text ?? piece;
