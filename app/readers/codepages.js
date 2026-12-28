// The letters of files from before Unicode: old Excel and dBase. The library leaves them to tables of half a megabyte
// that somebody has to bring along. The browser knows most of them, and the ones of DOS are few.
import { set_cptable } from 'xlsx';
import { DOS as TURKISH_DOS, DOS_UPPER, encodingOf } from '../engine/letters.js';

const DOS = {
  437: 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0',
  850: 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0',
  857: DOS_UPPER,
};
const LABELS = { 866: 'ibm866', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 1200: 'utf-16le', 1201: 'utf-16be', 10000: 'macintosh', 10007: 'x-mac-cyrillic', 65001: 'utf-8' };
const WIDE = [932, 936, 949, 950, 1200, 1201, 65001];

/** Single bytes come by the million and one by one, so their letters are looked up in a string. */
const tables = new Map();
function tableOf(page) {
  let table = tables.get(page);
  if (!table) {
    const ascii = Array.from({ length: 128 }, (_, i) => String.fromCharCode(i)).join('');
    let upper = DOS[page];
    // Western European differs from Turkish in ğ, ı, ş, Ğ, İ and Ş only, and old programs write its number by habit.
    const label = LABELS[page] ?? (page === 874 || (page >= 1250 && page <= 1258 && page !== 1252) ? 'windows-' + page : 'windows-1254');
    upper ??= new TextDecoder(label).decode(Uint8Array.from({ length: 128 }, (_, i) => i + 128));
    tables.set(page, (table = ascii + upper));
  }
  return table;
}
export function decode(page, data) {
  const bytes = typeof data === 'string' ? Uint8Array.from(data, (char) => char.charCodeAt(0)) : data;
  // A field may end in the middle of a letter. What is left of it is no letter.
  if (WIDE.includes(page)) return new TextDecoder(LABELS[page]).decode(Uint8Array.from(bytes), { stream: true });
  const table = tableOf(page);
  let text = '';
  for (const byte of bytes) text += table[byte];
  return text;
}
const encode = (page, text) => Array.from(text, (char) => char.charCodeAt(0) & 255);

/** What the header of a dBase file calls the pages that are common here. */
const MARKS = { 1: 437, 2: 850, 4: 10000, 9: 437, 10: 850, 100: 852, 101: 866, 107: 857, 120: 950, 121: 949, 122: 936, 123: 932, 124: 874, 125: 1255, 126: 1256, 150: 10007, 200: 1250, 201: 1251, 203: 1253, 204: 1257 };
const isUnicode = (bytes) => {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: true });
    return true;
  } catch {
    return false;
  }
};

/** The page of the texts in a dBase file. It has one byte for this; many leave it empty, and some are wrong about it. */
export function pageOf(texts, mark) {
  if (texts.length && texts.every(isUnicode)) return 65001;
  const all = new Uint8Array(texts.reduce((sum, { length }) => sum + length + 1, 0)).fill(32);
  let at = 0;
  for (const own of texts) {
    all.set(own, at);
    at += own.length + 1;
  }
  return { 'windows-1254': 1254, [TURKISH_DOS]: 857 }[texts.length ? encodingOf(all) : null] ?? MARKS[mark] ?? 1254;
}

/** Prepares the library for `data`: `{ data, codepage }`. */
export function withLetters(data) {
  // Newer workbooks are archives and hold nothing but Unicode.
  if (data[0] === 0x50) return { data };
  set_cptable({ utils: { decode, encode } });
  return { data, codepage: 1254 };
}
