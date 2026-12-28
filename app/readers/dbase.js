// Tables of dBase and FoxPro. The values are taken as they are written: a blank stays blank, and no digit is lost.
import { decode, pageOf } from './codepages.js';
import { csvWriter } from './common.js';
import { general } from './excel-text.js';

const FOXPRO = [0x30, 0x31, 0x32];
const VERSIONS = [3, 4, 5, 0x43, 0x83, 0x8b, 0x8c, 0xcb, 0xf5, 0xfb, ...FOXPRO];
/** Where a column tells its name, type and length: until dBase V, and from dBase 7 on. */
const LAYOUTS = [
  { start: 32, step: 32, name: 11, type: 11, length: 16, flags: 18 },
  { start: 68, step: 48, name: 32, type: 32, length: 33, isNew: true },
];
const NUMBERS = 'NFIBYO+';
/** The text of these stands in a second file, next to this one. */
const ELSEWHERE = 'MGPWQ';
const count = (value) => value.toLocaleString('tr-TR');
const text = (bytes) => String.fromCharCode(...bytes);
const isEmpty = (bytes) => bytes.every((byte) => !byte || byte === 32);

/** The columns, or null when this is no such file. */
function columnsOf(data, view) {
  if (!VERSIONS.includes(data[0]) || data.length < 66 || data[2] > 12 || data[3] > 31) return null;
  const isFox = FOXPRO.includes(data[0]);
  const end = view.getUint16(8, true);
  const size = view.getUint16(10, true);
  for (const { start, step, name, type, length, flags, isNew = false } of LAYOUTS) {
    const fields = [];
    let at = start;
    for (; at + step <= end && data[at] !== 13; at += step) {
      const kind = String.fromCharCode(data[at + type]);
      fields.push({ kind, name: data.subarray(at, at + name), size: data[at + length], extra: data[at + length + 1], flags: data[at + flags] ?? 0, isFox, isNew });
    }
    const sum = () => fields.reduce((all, own) => all + own.size, 1);
    // Clipper keeps texts of more than 255 characters, with the rest of the length where others have the decimals.
    if (sum() < size) for (const own of fields) if (own.kind === 'C') own.size += 256 * own.extra;
    if (!fields.length || (data[at] !== 13 && at !== end) || sum() > size || !fields.every(({ kind }) => /[A-Z0@+]/.test(kind))) continue;
    let offset = 1;
    let bit = 0;
    for (const own of fields) {
      own.at = offset;
      offset += own.size;
      // FoxPro has one bit for a text that is shorter than its place, and one for a value that was never entered.
      if (own.kind === 'V' || own.kind === 'Q') own.short = bit++;
      if (isFox && own.flags & 2 && own.kind !== '0') own.missing = bit++;
    }
    return { fields, first: end, size, bits: fields.find(({ kind }) => kind === '0') };
  }
  return null;
}

const digits = (own) => (own === '.' ? '' : own.replace(/^([+-]?)(?=\.\d)/, (sign) => sign + '0'));
function dateText(own) {
  const [, year, month, day] = /^(\d{4})(\d\d)(\d\d)$/.exec(own) ?? [];
  if (year && new Date(`${year}-${month}-${day}T00:00Z`).getUTCDate() === Number(day)) return `${day}.${month}.${year}`;
  return /[^0]/.test(own) ? own : '';
}
/** `day` counts from 4713 BC. Seconds are the smallest part that is meant. */
function momentText(day, milliseconds) {
  const time = new Date((day - 2440588) * 864e5 + Math.round(milliseconds / 1000) * 1000);
  if (!(time.getUTCFullYear() > 0 && time.getUTCFullYear() < 10000)) return '';
  const [date, clock] = time.toISOString().split('T');
  const own = date.split('-').reverse().join('.');
  return clock.startsWith('00:00:00') ? own : `${own} ${clock.slice(0, 8)}`;
}
function moneyText(value) {
  const all = String(value < 0n ? -value : value).padStart(5, '0');
  return `${value < 0n ? '-' : ''}${all.slice(0, -4)}.${all.slice(-4).replace(/0{1,2}$/, '')}`;
}

/** One value. `view` and `bytes` hold nothing but this cell. */
function valueOf({ kind, isFox, isNew }, bytes, view, page) {
  switch (kind) {
    case 'N':
    case 'F':
      return digits(text(bytes).replaceAll('\0', '').trim());
    case 'D':
      return dateText(text(bytes).replaceAll('\0', '').trim());
    case 'L':
      return /^[ty]/i.test(text(bytes)) ? 'true' : /^[fn]/i.test(text(bytes)) ? 'false' : '';
    case 'I':
    case '+':
      // The newer dBase turns the first bit around, and every bit of a negative fraction: a blank is nothing but zeros.
      if (isNew) return isEmpty(bytes) ? '' : String(view.getInt32(0) ^ 0x80000000);
      return String(view.getInt32(0, true));
    case 'O': {
      if (isEmpty(bytes)) return '';
      const bits = view.getBigInt64(0);
      if (bits < 0n) return general(-view.getFloat64(0));
      return general(new Float64Array(BigInt64Array.of(~bits).buffer)[0]);
    }
    case 'B':
      return isFox && !Number.isNaN(view.getFloat64(0, true)) ? general(view.getFloat64(0, true)) : '';
    case 'Y':
      return moneyText(view.getBigInt64(0, true));
    case 'T':
      return isEmpty(bytes) ? '' : momentText(view.getUint32(0, true), view.getUint32(4, true));
    case '@':
      return isEmpty(bytes) ? '' : momentText(2440588, view.getFloat64(0) - 0x388317533400);
    default: {
      // Some programs fill the place behind a text with zeros, and leave older letters there.
      const end = bytes.indexOf(0);
      return decode(page, end < 0 ? bytes : bytes.subarray(0, end)).trimEnd();
    }
  }
}

const isElsewhere = ({ kind, isFox }) => ELSEWHERE.includes(kind) || (kind === 'B' && !isFox);

/** Reads the table, or returns null when the file is of another kind. */
export function readDbase(data, progress) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const table = columnsOf(data, view);
  if (!table) return null;
  const { first, size, bits } = table;
  const fields = table.fields.filter(({ kind }) => kind !== '0');
  const told = view.getUint32(4, true);
  const rows = Math.min(told, Math.floor((data.length - first) / size));

  const texts = [];
  for (let i = 0; i < rows && texts.length < 5000; i++)
    for (const { kind, at, size: length } of fields) {
      if (kind !== 'C' && kind !== 'V') continue;
      const own = data.subarray(first + i * size + at, first + i * size + at + length);
      if (own.some((byte) => byte > 127)) texts.push(own);
    }
  const page = pageOf(texts, data[29]);

  const out = csvWriter();
  const names = fields.map(({ name }) => decode(page, name.subarray(0, name.includes(0) ? name.indexOf(0) : name.length)).trim());
  out.row(names);
  let read = 0;
  let deleted = 0;
  let last = -1;
  const elsewhere = new Set();
  for (let i = 0; i < rows; i++) {
    const start = first + i * size;
    if (data[start] === 0x1a) break;
    read++;
    if (data[start] === 0x2a) {
      deleted++;
      continue;
    }
    const has = (bit) => bits && bit !== undefined && (data[start + bits.at + (bit >> 3)] >> (bit & 7)) & 1;
    out.row(
      fields.map((field, column) => {
        if (has(field.missing)) return '';
        let bytes = data.subarray(start + field.at, start + field.at + field.size);
        if (isElsewhere(field)) {
          if (!isEmpty(bytes) && Number(text(bytes)) !== 0) elsewhere.add(column);
          return '';
        }
        if (has(field.short)) bytes = bytes.subarray(0, bytes.at(-1));
        return valueOf(field, bytes, new DataView(data.buffer, data.byteOffset + start + field.at, field.size), page);
      }),
    );
    const current = Math.floor((100 * (i + 1)) / rows);
    if (current !== last) progress(current, 100, 'Kayıtlar okunuyor');
    last = current;
  }

  const notes = [];
  if (deleted)
    notes.push({ note: `Dosyada silinmiş olarak işaretli ${count(deleted)} kayıt alınmadı.`, done: `silinmiş olarak işaretli ${count(deleted)} kayıt alınmadı` });
  if (read < told)
    notes.push({ note: `Dosya yarım kalmış. Başlığında ${count(told)} kayıt yazıyor, içinde ${count(read)} kayıt var.`, done: `dosyanın başlığında yazan ${count(told)} kayıttan ${count(read)} tanesi okundu` });
  if (elsewhere.size) {
    const which = fields.length > 1 ? [...elsewhere].map((column) => names[column]).join(', ') + (elsewhere.size > 1 ? ' sütunlarının' : ' sütununun') : 'Sütunun';
    notes.push({ note: `${which} içeriği bu dosyada değil, yanındaki .dbt ya da .fpt dosyasında. Boş bırakıldı.`, done: `${which} içeriği dosyada yoktu, boş bırakıldı` });
  }
  const known = fields.map(({ kind, isFox }) => ((NUMBERS.includes(kind) && (kind !== 'B' || isFox)) || 'DT@'.includes(kind) ? { style: 'en', order: 'dmy' } : undefined));
  return { blob: out.finish(), known, notes };
}
