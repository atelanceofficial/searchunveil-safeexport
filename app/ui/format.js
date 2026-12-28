// Numbers, sizes and dates the way they are written in Turkish.
const whole = new Intl.NumberFormat('tr-TR');
const precise = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 6 });
const rough = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 });
const money = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const code = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 6, useGrouping: false });
const day = new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
const moment = new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', dateStyle: 'long', timeStyle: 'short' });

export const num = (value) => whole.format(value);
/** As many decimals as the value needs, two for long averages. */
export const amount = (value) => (Math.abs(value) < 1 ? precise : rough).format(value);
/** How far something has come. It says 100 only when it is done. */
export const percent = (done) => '%' + num(Math.floor(done * 100));
/** A part of a whole: neither "%0" for something that is there, nor "%100" for something that is not everything. */
export function shareText(part) {
  if (part > 0 && part < 0.01) return '%1’den az';
  return '%' + num(part < 1 ? Math.min(99, Math.round(part * 100)) : Math.round(part * 100));
}

/** A value of a column as people write it there: years and codes without points, amounts with both decimals. */
export function valueText({ kind, unit, time, plain, cents }, value) {
  if (value === null || value === undefined || Number.isNaN(value) || Math.abs(value) === Infinity) return 'yok';
  if (kind === 'date') return (time ? moment : day).format(new Date(value));
  const text = cents ? money.format(value) : plain ? code.format(value) : amount(value);
  if (!unit) return text;
  return unit === '%' ? '%' + text : `${text} ${unit}`;
}

const TYPE_NAMES = { text: 'metin', number: 'sayı', date: 'tarih', boolean: 'evet/hayır' };
export function typeLabel(type) {
  if (!type) return '';
  if (type.kind === 'number' && type.unit) return type.unit === '%' ? 'oran' : 'tutar';
  return TYPE_NAMES[type.kind] ?? 'metin';
}

/** Titles inside a sentence; abbreviations keep their capitals. */
export const lower = (title) => (/^I[BP]/.test(title) ? title : title.toLocaleLowerCase('tr'));

/** "a, b ve c" */
export const listed = (items) =>
  items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + ' ve ' + items.at(-1);

const LONGEST = 110;
/** File names lose what operating systems refuse; a long name is cut before its extension. */
export function safeName(name) {
  const clean = name.replace(/[<>:"/\\|?*\p{Cc}\p{Cf}]/gu, '_').replace(/[. ]+$/, '');
  if (clean.length <= LONGEST) return clean.trim();
  const ending = /\.[^. ]{1,8}$/.exec(clean)?.[0] ?? '';
  return clean.slice(0, LONGEST - ending.length).trim() + ending;
}
/** Rows that add the others up. */
export const totalsText = (count) => (count > 1 ? `${num(count)} toplam satırı` : 'toplam satırı');
