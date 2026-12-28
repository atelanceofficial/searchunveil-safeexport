// Finds out how the letters of a text are stored.

const UPPER = new TextDecoder('windows-1254').decode(Uint8Array.from({ length: 128 }, (_, i) => i + 128));
/** The letters of Turkish DOS. No browser knows them, and old programs for bookkeeping still write them. */
export const DOS = 'ibm857';
export const DOS_UPPER =
  'ÇüéâäàåçêëèïîıÄÅÉæÆôöòûùİÖÜø£ØŞşáíóúñÑĞğ¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ºªÊËÈ\ufffdÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµ\ufffd×ÚÛÙìÿ¯´\u00ad±\ufffd¾¶§÷¸°¨·¹³²■\u00a0';
const LETTERS = 'çÇğĞıİöÖşŞüÜâîûÂÎÛ';
/** Signs that say nothing about the language. In Turkish DOS the bytes of the last four are ö, Ö, Ç and ğ. */
const SIGNS = '\u00a0’‘“„–—…•°µ·²³½¼¾®©×±«»´”™€§';
const LETTER_ELSEWHERE = '”™€§';
const isLetter = (byte) => (byte > 64 && byte < 91) || (byte > 96 && byte < 123);

/** Older Turkish programs write Windows-1254, which is not valid UTF-8. */
function looksTurkish(bytes) {
  let letters = 0;
  let others = 0;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] < 128) continue;
    const char = UPPER[bytes[i] - 128];
    if (LETTERS.includes(char)) letters++;
    else if (!SIGNS.includes(char)) others++;
    // "Mu§la" and "da§" are no words, "§ 5" is a paragraph.
    else if (LETTER_ELSEWHERE.includes(char) && (isLetter(bytes[i + 1]) || (char === '§' && isLetter(bytes[i - 1])))) others++;
  }
  return letters >= 4 * others;
}
/** The same for the letters of DOS. Its frames may touch a word, but they never stand inside of one. */
function looksLikeDos(bytes) {
  let letters = 0;
  let others = 0;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] < 128) continue;
    const char = DOS_UPPER[bytes[i] - 128];
    const touches = [bytes[i - 1], bytes[i + 1]].filter((byte) => isLetter(byte) || byte > 127).length;
    if (touches && 'çÇğĞıİöÖşŞüÜ'.includes(char)) letters++;
    else if (touches && (/\p{L}|\ufffd/u.test(char) || (isLetter(bytes[i - 1]) && isLetter(bytes[i + 1])))) others++;
  }
  return letters > 0 && letters >= 4 * others;
}

/** The name of the encoding, or null when it is none of those that are common here. `whole` is false for a first part. */
export function encodingOf(bytes, whole = true) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: !whole });
    return 'utf-8';
  } catch {
    if (looksTurkish(bytes)) return 'windows-1254';
    return looksLikeDos(bytes) ? DOS : null;
  }
}

/** A decoder for `name`, also for the letters of DOS. */
export function decoderOf(name, options) {
  if (name !== DOS) return new TextDecoder(name, options);
  return {
    decode(data) {
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
      const out = [];
      for (let at = 0; at < bytes.length; at += 8192)
        out.push(String.fromCharCode(...bytes.subarray(at, at + 8192)).replace(/[\x80-\xff]/g, (char) => DOS_UPPER[char.charCodeAt(0) - 128]));
      return out.join('');
    },
  };
}

/**
 * The text of a web page or of XML, which may tell its own encoding and is often wrong about it. A page that calls itself
 * Western European is taken for a Turkish one, as every browser here does: the two differ in ğ, ı, ş, Ğ, İ and Ş only.
 */
export function decodeMarkup(bytes) {
  let name = encodingOf(bytes);
  if (!name) {
    const head = new TextDecoder('windows-1252').decode(bytes.subarray(0, 4096));
    try {
      name = new TextDecoder(/\b(?:charset|encoding)\s*=\s*["']?([\w:-]+)/i.exec(head)?.[1]).encoding;
    } catch {
      // It names something that does not exist.
    }
    if (!name || name === 'windows-1252') name = 'windows-1254';
  }
  return decoderOf(name).decode(bytes);
}
