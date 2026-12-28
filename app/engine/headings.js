// Many tables begin with lines of their own: a title, a period, the name of a company. This finds the row of headings.
import { DELIMITERS, declaredDelimiter } from './csv.js';
import { columnContext, detect, detectHeading, explains, wordsOf } from './detect.js';
import { utf8 } from './hash.js';
import { readDate, readNumber, readPeriod } from './values.js';

/** Nobody writes more than this above a table, and nobody needs more of it to see where it begins. */
const MOST = 40;
const BELOW = 30;
const SAMPLE = 131072;

/** Rows of any length, with the place where each of them begins. Uneven rows and stray quotes are taken as they come. */
function looseRows(text, delimiter, most) {
  const rows = [];
  let i = 0;
  while (i < text.length && rows.length < most) {
    const at = i;
    const cells = [];
    for (;;) {
      let value = '';
      if (text[i] === '"') {
        for (i++; i < text.length; i++) {
          const quote = text.indexOf('"', i);
          if (quote === -1) return { rows, whole: false };
          value += text.slice(i, quote);
          i = quote + 1;
          if (text[i] !== '"') break;
          value += '"';
        }
      }
      const start = i;
      while (i < text.length && text[i] !== delimiter && text[i] !== '\r' && text[i] !== '\n') i++;
      cells.push(value + text.slice(start, i));
      if (text[i] !== delimiter) break;
      i++;
    }
    if (i === text.length) return { rows: [...rows, { at, cells }], whole: false };
    i += text[i] === '\r' && text[i + 1] === '\n' ? 2 : 1;
    rows.push({ at, cells });
  }
  return { rows, whole: true };
}

const BLANK = 0;
const LABEL = 1;
/** Years, months and days stand above columns as well as in them. */
const EITHER = 2;
const VALUE = 3;
const LONGEST = 300;
/** What stands in a cell that has nothing to say. Nobody calls a column that. */
const NOTHING = /^(?:yok|bos|belirsiz|bilinmiyor|girilmedi|n ?a|null|none|nan|unknown)$/;
function kindOf(text) {
  const own = text.trim();
  if (!own) return BLANK;
  if (/^(?:19|20)\d\d$/.test(own) || !Number.isNaN(readPeriod(own)) || !Number.isNaN(readDate(own)) || !Number.isNaN(readDate(own, 'mdy'))) return EITHER;
  if (/^\d[\d.,]*\s?(?:\p{L}{1,4}\.?|gün|hafta)$/u.test(own)) return EITHER;
  if (/^[#№%€$₺]$/u.test(own)) return LABEL;
  if (!/\p{L}/u.test(own) || own.length > LONGEST || !Number.isNaN(readNumber(own)) || !Number.isNaN(readNumber(own, 'en'))) return VALUE;
  if (own.length < 15 && NOTHING.test(wordsOf(own))) return VALUE;
  return LABEL;
}

/** Words that stand above columns and hardly ever in them. */
const USUAL =
  /\b(?:no|nosu|numara\w*|sira\w*|id|kod\w*|adi?|soyad\w*|isim|ismi|tarih\w*|saat\w*|sure\w*|ay|ayi?|gun|gunu|hafta\w*|yil|yili|donem\w*|baslangic\w*|bitis\w*|vade\w*|tutar\w*|fiyat\w*|ucret\w*|maas\w*|bakiye\w*|borc\w*|alacak\w*|toplam\w*|kalan|kdv|iskonto\w*|indirim\w*|gelir\w*|gider\w*|ciro\w*|maliyet\w*|harcama\w*|miktar\w*|adedi?|adet|sayi|sayisi|oran\w*|yuzde\w*|puan\w*|birim\w*|doviz|kur|aciklama\w*|not|notu|notlar\w*|durum\w*|turu?|tipi?|cinsi?|cinsiyet\w*|yas|yasi|dogum\w*|uyru[kg]\w*|meslek|meslegi|kimlik\w*|pasaport\w*|sehir|sehri|il|ili|ilce\w*|ulke\w*|mahalle\w*|adres\w*|telefon\w*|tel|cep|gsm|e ?posta|mail|vergi\w*|tc|tckn|vkn|iban|hesap\w*|banka\w*|sube\w*|firma\w*|unvan\w*|cari\w*|musteri\w*|kisi|kisiler|sorumlu\w*|yetkili\w*|siparis\w*|fatura\w*|belge\w*|fis|islem\w*|referans\w*|urun\w*|stok\w*|barkod\w*|marka\w*|model\w*|beden|plaka\w*|departman\w*|gorev\w*|kategori\w*|kaynak\w*|kanal\w*|kampanya\w*|tiklama\w*|gosterim\w*|donusum\w*|asama\w*|oncelik\w*|name|date|time|amount|price|cost|revenue|total|quantity|qty|status|type|city|country|region|address|phone|e ?mail|description|notes?|code|number|unit|balance|debit|credit|product|customer|order|invoice|channel|campaign|clicks|impressions)\b/;

/** The days of a month stand above a timesheet as 1, 2, 3 and so on. */
function kindsOf(row) {
  const kinds = row.map(kindOf);
  const first = row.findIndex((text) => text.trim() === '1');
  let end = first;
  while (first >= 0 && row[end]?.trim() === String(end - first + 1)) end++;
  return end - first < 5 ? kinds : kinds.fill(EITHER, first, end);
}

const sizeOf = (cells) => cells.filter((text) => text.trim()).length;
const key = (text) => text.trim().toLocaleLowerCase('tr');
/** Whether what stands below a heading is of another kind: numbers below a word, amounts below a year. */
function differs(kind, column, below) {
  const own = below.map((cells) => cells[column] ?? '').filter((text) => text.trim());
  const others = own.filter((text) => (kind === LABEL ? kindOf(text) !== LABEL || detect(text) : kindOf(text) !== EITHER));
  return own.length > 0 && others.length >= own.length * 0.6;
}
/**
 * How surely `row` names the columns of what stands `below`, from 0 to 2: words above numbers, or the words that
 * everybody uses for headings. A row that is personal data itself, or that holds numbers of its own, names nothing.
 */
function naming(row, below, afterBlank) {
  const kinds = kindsOf(row);
  const cells = row.map((text, column) => ({ text: text.trim(), column, kind: kinds[column] })).filter(({ kind }) => kind !== BLANK);
  const labels = cells.filter(({ kind }) => kind === LABEL);
  if (!labels.length || cells.some(({ kind }) => kind === VALUE)) return 0;
  if (new Set(cells.map(({ text }) => key(text))).size < cells.length) return 0;
  for (const { text, column } of labels) {
    const flags = detectHeading(text);
    if (flags && !explains(text, flags, below[0]?.[column] ?? '')) return 0;
  }
  const usual = labels.filter(({ text }) => USUAL.test(wordsOf(text))).length / labels.length;
  const others = cells.filter(({ kind, column }) => differs(kind, column, below));
  // Mostly years or days: then these have to stand above something else than days and years.
  if (labels.length < cells.length / 2) return others.filter(({ kind }) => kind === EITHER).length * 2 > cells.length - labels.length ? 1 + usual : 0;
  const isNamed = usual >= 0.5 || others.length >= labels.length / 2 || (usual && others.length) || (afterBlank && (usual || others.length));
  return isNamed ? 1 + usual : 0;
}

/** Whether the first of these rows names the columns beyond doubt, and is no data itself. */
export const startsWithHeadings = ([first, ...others]) => {
  const own = (row) => Array.from(row, (text) => text ?? '');
  return naming(own(first), others.slice(0, BELOW).map(own), false) >= 1.5;
};

/** "Ocak" once above "Adet" and "Tutar": such headings stand in two rows, and only both together name a column. */
function joined(groups, row, below) {
  let group = '';
  let spans = false;
  let needs = new Set(row.filter((text) => text.trim()).map(key)).size < sizeOf(row);
  const names = Array.from({ length: Math.max(groups.length, row.length) }, (_, column) => {
    const [over, own] = [groups[column]?.trim() ?? '', row[column]?.trim() ?? ''];
    if (over) group = over;
    else if (own && group) spans = true;
    if (over && !own) needs = true;
    return own ? `${group} ${own}`.trim() : over;
  });
  if (!spans || !needs || sizeOf(groups) < 2 || groups.some((text) => kindOf(text) === VALUE)) return null;
  const own = row.flatMap((text, column) => (text.trim() ? [{ kind: kindOf(text), column }] : []));
  if (own.length < 2 || own.some(({ kind }) => kind === VALUE)) return null;
  if (own.filter(({ kind, column }) => differs(kind, column, below)).length < own.length / 2) return null;
  return naming(names, below, false) ? names : null;
}

/**
 * The row that holds the headings: `{ row, names }`, the first one with anything in it as long as nothing speaks for
 * another. `names` are the headings when they stand in two rows, of which `row` is the second. `rows` are lists of cells.
 */
export function findHeadings(rows) {
  const filled = rows.map(sizeOf);
  const first = Math.max(0, filled.findIndex(Boolean));
  const belowOf = (i) => rows.slice(i + 1, i + 1 + BELOW).filter((_, j) => filled[i + 1 + j]);
  const usualOf = (i) => {
    const sizes = belowOf(i).map(sizeOf).sort((a, b) => a - b);
    return sizes.length ? sizes[sizes.length >> 1] : filled[i];
  };
  const both = (i) => (rows[i + 1] ? joined(rows[i], rows[i + 1], belowOf(i + 1)) : null);
  let found = null;
  for (let i = first; i < rows.length && i <= MOST; i++) {
    if (!filled[i]) continue;
    const usual = usualOf(i);
    const names = filled[i] > 1 && both(i);
    if (names) return { row: i + 1, names };
    const sure = filled[i] >= 2 && filled[i] >= usual * 0.6 ? naming(rows[i], belowOf(i), i > 0 && !filled[i - 1]) : 0;
    // Once a row has named the columns, another one has to be a better heading beyond doubt.
    if (!found ? sure : sure >= 1.5 && (sure > found.sure || (sure === found.sure && filled[i] > filled[found.row]))) found = { row: i, sure };
    if (sure && filled[i] >= usual) break;
    // A line with a value beside its name, "Hesap No: 123", may stand above a table. A full row already belongs to it.
    const isLine = filled[i] <= Math.max(1, usual / 2) || (filled[i] < usual && (filled[i] === 2 || rows[i].some((text) => /:\s*$/.test(text))));
    if (!isLine) break;
  }
  return { row: found?.row ?? first };
}

/** The rows a file begins with, read with the delimiter that fits most of them. */
async function beginning(file, delimiter, most, signal) {
  const bytes = new Uint8Array(await file.slice(0, SAMPLE).arrayBuffer());
  signal?.throwIfAborted();
  const mark = bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191 ? 3 : 0;
  const text = new TextDecoder().decode(bytes.subarray(mark), { stream: true });
  const declared = declaredDelimiter(text, delimiter);
  const skipped = declared?.length ?? 0;
  const own = skipped ? text.slice(skipped) : text;
  const [best] = (declared ? [declared.delimiter] : delimiter === 'auto' ? DELIMITERS.filter((sign) => own.includes(sign)) : [delimiter])
    .map((sign) => {
      const { rows, whole } = looseRows(own, sign, most);
      // The last row of a sample may be only the beginning of one.
      if (!whole && bytes.length < file.size) rows.pop();
      const widths = new Map();
      for (const { cells } of rows) if (cells.length > 1) widths.set(cells.length, (widths.get(cells.length) ?? 0) + 1);
      const [width, count] = [...widths].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0] ?? [0, 0];
      return { delimiter: sign, rows: rows.map(({ cells }) => cells), starts: rows.map(({ at }) => at), width, share: count / Math.max(1, rows.filter(({ cells }) => sizeOf(cells)).length) };
    })
    .filter(({ width }) => width)
    .sort((a, b) => b.share - a.share || b.width - a.width);
  /** The file from one of these rows on. */
  const from = (row) => {
    const before = text.slice(0, skipped + best.starts[row]);
    // Broken letters take more or fewer bytes than they had: such a file is refused later on, with its reason.
    return before.includes('\ufffd') ? null : file.slice(mark + utf8(before).length);
  };
  return best && { ...best, from };
}

const quoted = (text) => `"${text.replaceAll('"', '""')}"`;
/** A line of its own rarely has the commas of a table: it is filled up to the same width. */
const evened = (cells, width, delimiter) =>
  cells.length > width ? [...cells.slice(0, width - 1), cells.slice(width - 1).filter(Boolean).join(delimiter)] : [...cells, ...Array(width - cells.length).fill('')];

/**
 * The same file from its headings on, or null when it begins with them: `{ file, delimiter, count, lines, joined,
 * context, isEven }`. `count` rows were left out and `lines` are those with something in them. `joined` tells that the
 * headings stood in two rows. `context` is what the headings say about the columns. `heading` is the row somebody has
 * chosen, counted from 0; without it the program looks for itself.
 */
export async function fromHeadings(file, delimiter = 'auto', { heading, signal } = {}) {
  if (delimiter === 'lines') return null;
  const start = await beginning(file, delimiter, Math.max(MOST, heading ?? 0) + BELOW + 1, signal);
  if (!start) return null;
  const { rows, width } = start;
  const found = findHeadings(rows);
  const labels = found.names ?? rows[found.row];
  const chosen = heading !== undefined && heading !== found.row;
  if (!found.row && !(chosen && heading)) return null;
  if (chosen && heading >= rows.length) throw new Error('Bu satır başlık yapılamıyor. Başlık, dosyanın ilk satırlarından biri olmalı.');
  const count = chosen ? heading : found.row;
  // Rows that stand above the found headings and are wanted all the same.
  const above = chosen ? rows.slice(heading, found.row).map((cells) => evened(cells, width, start.delimiter)) : found.names ? [found.names] : [];
  const rest = start.from(chosen ? Math.max(heading, found.row) : found.row + above.length);
  if (!rest) return null;
  const lines = rows.slice(0, count - Number(!chosen && !!found.names)).map((cells) => cells.map((cell) => cell.trim()).filter(Boolean));
  const text = above.map((cells) => cells.map(quoted).join(start.delimiter) + '\r\n').join('');
  return {
    file: new File([text, rest], file.name ?? 'veri.csv', { type: file.type, lastModified: file.lastModified }),
    delimiter: start.delimiter,
    count,
    lines: lines.filter((cells) => cells.length),
    joined: !chosen && !!found.names,
    context: columnContext(labels),
    isEven: rows.length > found.row + 1 && rows.slice(found.row).every((cells) => cells.length === width),
  };
}
