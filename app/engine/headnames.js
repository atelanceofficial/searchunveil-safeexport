// Finds the people in the headings of a table. A heading is rarely a name and nothing else, as in "Ayşe Yılmaz Giriş",
// and where some headings name people, others that are built like them do as well.
import { AFTER, BEFORE, FAMILY, FOREIGN, MAYBE, NOBODY, PLACE, SURE, areNames, isCapital, isNamesake, kindOf } from './people.js';
import { plain } from './text.js';

/** Words that stand above columns and hardly ever in them. */
export const USUAL =
  /\b(?:no|nosu|numara\w*|sira\w*|id|kod\w*|adi?|soyad\w*|isim|ismi|tarih\w*|saat\w*|sure\w*|ay|ayi?|gun|gunu|hafta\w*|yil|yili|donem\w*|baslangic\w*|bitis\w*|vade\w*|tutar\w*|fiyat\w*|ucret\w*|maas\w*|bakiye\w*|borc\w*|alacak\w*|toplam\w*|kalan|kdv|iskonto\w*|indirim\w*|gelir\w*|gider\w*|ciro\w*|maliyet\w*|harcama\w*|miktar\w*|adedi?|adet|sayi|sayisi|oran\w*|yuzde\w*|puan\w*|birim\w*|doviz|kur|aciklama\w*|not|notu|notlar\w*|durum\w*|turu?|tipi?|cinsi?|cinsiyet\w*|yas|yasi|dogum\w*|uyru[kg]\w*|meslek|meslegi|kimlik\w*|pasaport\w*|sehir|sehri|il|ili|ilce\w*|ulke\w*|mahalle\w*|adres\w*|telefon\w*|tel|cep|gsm|e ?posta|mail|vergi\w*|tc|tckn|vkn|iban|hesap\w*|banka\w*|sube\w*|firma\w*|unvan\w*|cari\w*|musteri\w*|kisi|kisiler|sorumlu\w*|yetkili\w*|siparis\w*|fatura\w*|belge\w*|fis|islem\w*|referans\w*|urun\w*|stok\w*|barkod\w*|marka\w*|model\w*|beden|plaka\w*|departman\w*|gorev\w*|kategori\w*|kaynak\w*|kanal\w*|kampanya\w*|tiklama\w*|gosterim\w*|donusum\w*|asama\w*|oncelik\w*|name|date|time|amount|price|cost|revenue|total|quantity|qty|status|type|city|country|region|address|phone|e ?mail|description|notes?|code|number|unit|balance|debit|credit|product|customer|order|invoice|channel|campaign|clicks|impressions)\b/;
/** Words that follow a name in a heading. They may stand in a column as well, but they are nobody's surname. */
const ORDINARY =
  /^(?:ara|alt|ust|tum|her|diger|giris\w*|cikis\w*|mesai\w*|tatil\w*|izin\w*|izni|mola\w*|vardiya\w*|nobet\w*|calis\w*|fark\w*|hedef\w*|fazla\w*|eksik\w*|normal|genel|ozel|resmi|yeni|eski|ilk|son\w*|ici|disi|brut|net|sabah\w*|ogle\w*|aksam\w*|gece|gunduz|satis\w*|satin|alis\w*|alim\w*|verim\w*|ortalama\w*|ortanca\w*|en|cok|az|buyuk|kucuk|basari\w*|performans\w*|prim\w*|kesinti\w*|avans\w*|harclik\w*|odeme\w*|odenen|odenecek|tahsilat\w*|teslim\w*|iade\w*|iptal\w*|onay\w*|imza\w*|gorus\w*|yorum\w*|cevap\w*|yanit\w*|soru\w*|sinav\w*|odev\w*|proje\w*|ders\w*|konu\w*|karne\w*|devam\w*|katilim\w*|ziyaret\w*|arama\w*|randevu\w*|teklif\w*|sozlesme\w*|plan\w*|gercek\w*|ceyrek\w*|pay|payi|hisse\w*|ve|ile|icin|gore|tl|try|usd|eur|euro|dolar|dk|dakika|kg|ton|lt|mt|cm|km|var|yok|evet|hayir|is|isi|isler\w*|gorevi|alan\w*|bolum\w*|birimi|sinif\w*|takim\w*|ekip\w*|sales|hours?|days?|in|out|shift|target|average|avg|sum|count|share|score|grade|bonus|jan\w*|feb\w*|mar\w*|apr\w*|may|jun\w*|jul\w*|aug\w*|sep\w*|oct\w*|nov\w*|dec\w*)$/;

/** Eylül and Cuma are people as well, unless another month or day stands in the headings. */
const CALENDAR = /^(?:ocak|subat|mart|nisan|mayis|haziran|temmuz|agustos|eylul|ekim|kasim|aralik|pazartesi|sali|carsamba|persembe|cuma|cumartesi|pazar)$/;
const isDated = (labels) => new Set(labels.flatMap((label) => plain(label ?? '').split(' ').filter((word) => CALENDAR.test(word)))).size > 1;

const GIVEN = SURE | MAYBE | FOREIGN;
/**
 * How much a name says without the headings beside it. "Deniz Suyu" and "Deniz" need others that are built the same and
 * name people, "Ayşe" one more of its kind, and "Ayşe Yılmaz" speaks for itself.
 */
const GUESS = 0;
const FAINT = 1;
const HINT = 2;
const SURELY = 3;

/** Nobody writes a heading of several pages. In such a one everything goes from the first name on. */
const LONGEST = 2000;
const WORD = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*\.?/gu;
/** "ayse@firma.com" is an address, and it is found as one. */
const MAIL = /[^\s<>(),;:]{1,320}@[^\s<>(),;:]{1,320}/g;
const wordsIn = (label, dated) =>
  Array.from(label.replace(MAIL, (own) => ' '.repeat(own.length)).matchAll(WORD), ({ 0: text, index }) => {
    const bare = plain(text);
    const isDay = CALENDAR.test(bare);
    const kind = isDay && dated ? 0 : kindOf(text);
    return {
      text,
      start: index,
      end: index + text.length,
      kind,
      isInitial: /^\p{Lu}\p{M}*\.?$/u.test(text),
      isUsual: isDay ? !(kind & GIVEN) : USUAL.test(bare) || ORDINARY.test(bare),
    };
  });
/** Whether an unknown word may be somebody's surname. */
const mayBeName = ({ text, kind, isUsual }) => !isUsual && !(kind & (PLACE | AFTER | BEFORE)) && text.length > 2;

/** The people a heading may name: `[{ start, end, level }]`. */
function peopleIn(label, dated) {
  if (areNames([label], true)) return [{ start: 0, end: label.length, level: SURELY }];
  const words = wordsIn(label, dated);
  const texts = words.map(({ text }) => text);
  const found = [];
  const isNear = (i, between = /^[\s_.,-]{0,3}$/) => i < words.length && between.test(label.slice(words[i - 1].end, words[i].start));
  const take = (from, to, level) => found.push({ start: words[from].start, end: words[to - 1].end, level });
  let isTitled = false;
  for (let i = 0; i < words.length; ) {
    const { kind, isInitial, text } = words[i];
    if (kind & BEFORE) {
      isTitled = true;
      i++;
      continue;
    }
    const afterTitle = isTitled;
    isTitled = false;
    let end = i;
    while (end < words.length && (end === i || isNear(end)) && (words[end].kind & (GIVEN | FAMILY) || words[end].isInitial)) end++;
    if (end === i) {
      // "Rojbin Hanım"
      const isPolite = words[i + 1]?.kind & AFTER && isNear(i + 1) && isCapital(text) && mayBeName(words[i]) && !NOBODY.test(plain(text));
      if (isPolite && !isNamesake(texts, i)) take(i, i + 2, SURELY);
      i += isPolite ? 2 : 1;
      continue;
    }
    let from = i;
    i = end;
    // "Son Ay Ayşe Yılmaz", "Ayşe Yılmaz Ay": a word of headings that is a surname as well.
    const isSpare = (at) => words[at].isUsual && !(words[at].kind & GIVEN);
    while (from < end && isSpare(from)) from++;
    let family = from;
    while (family < end && !(words[family].kind & FAMILY)) family++;
    while (end - 1 > family && isSpare(end - 1)) end--;
    const run = words.slice(from, end);
    if (!run.length || isNamesake(texts, from)) continue;
    const has = (kinds) => run.some((own) => own.kind & kinds);
    const [first, last] = [run[0], run.at(-1)];
    const isFull = run.length > 1 && (first.kind | last.kind) & FAMILY;
    if (words[end]?.kind & AFTER && isNear(end) && has(GIVEN | FAMILY)) take(from, (i = end + 1), SURELY);
    else if (isFull && (has(SURE | FOREIGN) || ((first.isInitial || last.isInitial) && run.some((own) => own.kind & FAMILY && !own.isUsual)))) take(from, end, SURELY);
    else if (isFull && has(MAYBE)) take(from, end, afterTitle ? SURELY : HINT);
    else if (afterTitle && has(GIVEN | FAMILY)) take(from, end, SURELY);
    else if (has(GIVEN)) {
      // "Ayşe Y.", "Ayşe Hamzaçebi": what follows a given name is a surname, unless it is a word of headings.
      let to = end;
      if (!has(FAMILY)) while (to < end + 2 && isNear(to, /^[\s_]+$/) && mayBeName(words[to]) && isCapital(words[to].text) === isCapital(first.text)) to++;
      const isShort = !isInitial && last.isInitial && last.text.endsWith('.');
      const isPerson = to > end || isShort || run.filter((own) => own.kind & SURE).length > 1;
      take(from, to, has(SURE) ? (isPerson ? SURELY : HINT) : !isPerson ? FAINT : has(FOREIGN) ? HINT : GUESS);
      i = to;
    }
  }
  return found;
}

/** What a heading says beside the name: "Giriş" in "Ayşe Yılmaz Giriş", nothing in "2. Mehmet Demir". */
const restOf = (label, { start, end }) => plain(`${label.slice(0, start)} ${label.slice(end)}`).replace(/\d+/g, '').replace(/ +/g, ' ').trim();

/**
 * What may be a name that no list holds, in a heading that is built like those of the people beside it: "Rojbin Hamzaçebi
 * Giriş" next to "Ayşe Yılmaz Giriş", or "Rojbin" between "Ayşe" and "Mehmet", the columns `first` and `last`.
 */
function unknownIn(label, column, { dated, rests, named, first, last }) {
  const words = wordsIn(label, dated);
  let from = 0;
  let to = words.length;
  while (from < to && !mayBeName(words[from])) from++;
  while (to > from && !mayBeName(words[to - 1])) to--;
  const own = words.slice(from, to);
  if (!own.length || own.length > 3 || !own.every((word) => mayBeName(word) && isCapital(word.text))) return [];
  const place = { start: own[0].start, end: own.at(-1).end };
  const rest = restOf(label, place);
  if (!rests.has(rest)) return [];
  const isBetween = column > first && column < last;
  const isBeside = named[column - 1] || (column > 0 && named[column + 1]);
  return isBetween || (own.length > 1 && (rest || isBeside)) ? [{ ...place, level: GUESS }] : [];
}

/** Where the names stand that are known beforehand. */
function placesIn(label, people) {
  const found = [];
  for (const name of people)
    for (let at = name ? label.indexOf(name) : -1; at !== -1; at = label.indexOf(name, at + name.length)) found.push({ start: at, end: at + name.length, level: SURELY });
  return found;
}

/**
 * The names in the headings of a table: `{ start, end }` of each one, for every heading. A given name on its own may be
 * a dress, so it only counts when other headings speak of people as well. `people` are names that are known beforehand,
 * because the headings were made from others.
 */
export function namesInHeadings(labels, people = []) {
  const texts = Array.from(labels, (label) => (label ?? '').slice(0, LONGEST));
  const dated = isDated(texts);
  const all = texts.map((label, column) => {
    const own = [...placesIn(label, people), ...peopleIn(label, dated)];
    const { length } = labels[column] ?? '';
    return length > LONGEST && own.length ? [{ start: Math.min(...own.map(({ start }) => start)), end: length, level: SURELY }] : own;
  });
  const isClear = ({ level }) => level >= HINT;
  const clear = all.flatMap((own, column) => own.filter(isClear).map((place) => ({ name: plain(texts[column].slice(place.start, place.end)), rest: restOf(texts[column], place) })));
  if (new Set(clear.map(({ name }) => name)).size < 2) return all.map((own) => own.filter(({ level }) => level === SURELY));

  const rests = new Set(clear.map(({ rest }) => rest));
  const isAlike = (column) => (place) => isClear(place) || rests.has(restOf(texts[column], place));
  const found = all.map((own, column) => own.filter(isAlike(column)));
  const named = found.map((own) => own.some(({ level }) => level > GUESS));
  const about = { dated, rests, named, first: named.indexOf(true), last: named.lastIndexOf(true) };
  const guessed = found.map((own, column) => (own.length ? own : unknownIn(texts[column], column, about)));
  // "Renk" and "Kumaş" between two people are headings of a table that has a lot of them.
  const guesses = guessed.filter((own, column) => own.length && !named[column]).length;
  return guesses <= named.filter(Boolean).length ? guessed : found.map((own) => own.filter(({ level }) => level > GUESS));
}
