// Splits typed text into words, numbers, dates, quoted text and signs, remembering where each one stood.
import { readDate, readNumber } from '../../engine/values.js';
import { ascii, looseEnding } from './turkish.js';

const SPACE = /\s+/y;
const DATE = /(?:\d{4}([-./])\d{1,2}\1\d{1,2}|\d{1,2}([-./])\d{1,2}\2(?:\d{4}|\d{2}))(?![\d]|[.,]\d)/y;
const NUMBER = /\d+(?:[.,]\d+)*/y;
const INITIALS = /\p{L}(?:\.\p{L})+\.?(?!\p{L})/uy;
const LITERAL = new RegExp(
  [
    '[\\p{L}\\p{N}._%+-]+@[\\p{L}\\p{N}.-]*[\\p{L}\\p{N}]',
    'https?://[^\\s,;]+',
    '[/@#][\\p{L}\\p{N}][^\\s,;\'’"”]*',
    '[\\p{L}\\p{N}-]{2,}(?:\\.[\\p{L}\\p{N}-]{2,})*' +
      '\\.(?:com|net|org|edu|gov|tr|io|co|info|app|dev|test|csv|xlsx|pdf|html|php)(?!\\p{L})',
  ].join('|'),
  'yu',
);
const WORD = /[\p{L}_][\p{L}\p{M}\p{N}_]*/uy;
const SIGN = /->|=>|>=|<=|=<|!=|<>|==|[^\s\p{L}\p{N}]/uy;
const TAIL = /['’‘`´]([\p{L}\p{M}]+)/uy;
const LETTERS = /[\p{L}\p{M}]+/uy;
const ORDINAL = /^[iu]?nc[iu](.*)$/;

const CLOSING = { '“': '”"', '„': '”“"', '"': '"”', '«': '»' };
const APOSTROPHES = "'’‘";
const SHORT = { k: 1e3, mn: 1e6 };

const read = (pattern, text, at) => {
  pattern.lastIndex = at;
  return pattern.exec(text);
};

/** Quoted text from its opening mark, or null when the mark is only an apostrophe. */
function readQuote(text, at) {
  const open = text[at];
  if (CLOSING[open]) {
    let end = at + 1;
    while (end < text.length && !CLOSING[open].includes(text[end])) end++;
    return { content: text.slice(at + 1, end), end: Math.min(end + 1, text.length) };
  }
  if (!APOSTROPHES.includes(open)) return null;
  for (let end = at + 2; end < text.length; end++)
    if (APOSTROPHES.includes(text[end])) return { content: text.slice(at + 1, end), end: end + 1 };
  return null;
}

/** The ending typed after `at`: "'dan", or letters that directly follow a number or a closing quote. */
function readTail(text, at, direct) {
  const marked = read(TAIL, text, at);
  if (marked) return { tail: ascii(marked[1]), end: at + marked[0].length };
  const letters = direct && read(LETTERS, text, at)?.[0];
  if (letters && (looseEnding(ascii(letters)) || ORDINAL.test(ascii(letters))))
    return { tail: ascii(letters), end: at + letters.length };
  return { tail: '', end: at };
}

function readNumeral(text, start) {
  const raw = read(NUMBER, text, start)[0];
  const token = { kind: 'number', text: raw, word: raw, start, value: readNumber(raw, 'tr') };
  const english = readNumber(raw, 'en');
  if (Number.isNaN(token.value)) token.value = english;
  else if (!Number.isNaN(english) && english !== token.value) token.english = english;
  let end = start + raw.length;
  const short = SHORT[ascii(read(LETTERS, text, end)?.[0] ?? '')];
  if (short) {
    token.value *= short;
    delete token.english;
    end = LETTERS.lastIndex;
  }
  if (/[%₺$€£]/.test(text[end] ?? '')) {
    token.percent = text[end] === '%';
    end++;
  }
  if (text[end] === '.' && !/\d/.test(text[end + 1] ?? '')) {
    token.ordinal = true;
    end++;
  }
  const { tail, end: last } = readTail(text, end, true);
  const ordinal = ORDINAL.exec(tail);
  if (ordinal) token.ordinal = true;
  if (Number.isNaN(token.value)) token.kind = 'literal';
  return { ...token, coreEnd: end, tail: ordinal ? ordinal[1] : tail, end: last };
}

function readToken(text, start) {
  const digit = /\d/.test(text[start]);
  const date = digit && read(DATE, text, start)?.[0];
  if (date) {
    const time = readDate(date);
    if (!Number.isNaN(time)) {
      const { tail, end } = readTail(text, start + date.length, true);
      const iso = new Date(time).toISOString().slice(0, 10);
      return { kind: 'date', text: date, word: date, iso, tail, start, coreEnd: start + date.length, end };
    }
  }
  if (digit) return readNumeral(text, start);
  const before = text[start - 1];
  const quote = (before === undefined || /[\s(:=,;>]/.test(before)) && readQuote(text, start);
  if (quote && quote.content.trim()) {
    const { tail, end } = readTail(text, quote.end, true);
    return {
      kind: 'quote',
      text: quote.content.trim(),
      word: ascii(quote.content).trim(),
      tail,
      start,
      coreEnd: quote.end,
      end,
    };
  }
  const initials = read(INITIALS, text, start)?.[0];
  const literal = !initials && read(LITERAL, text, start)?.[0];
  const core = initials || literal || read(WORD, text, start)?.[0];
  if (core) {
    const coreEnd = start + core.length;
    const { tail, end } = readTail(text, coreEnd, false);
    const word = literal ? ascii(core) : ascii(core).replace(/[._]/g, '');
    if (word) return { kind: literal ? 'literal' : 'word', text: core, word, tail, start, coreEnd, end };
  }
  const sign = read(SIGN, text, start)?.[0] ?? text[start];
  return {
    kind: 'sign',
    text: sign,
    word: sign,
    tail: '',
    start,
    coreEnd: start + sign.length,
    end: start + sign.length,
  };
}

const APART = /^(?:[iu]|y[iue]|n[iu]n?|[iu]n|[dt][ea]n|[dt][ea]ki(?:l[ea]r[iu]?)?|l[ea]r(?:[iuea]|[iu]n|d[ea]n?)?)$/;
/** An ending typed as a word of its own: "google dan", "tc leri", "30.11.2025 de". */
function isApart(token, next, after) {
  if (token.kind === 'sign' || token.tail || next?.kind !== 'word' || next.tail || next.start === token.end)
    return false;
  if (APART.test(next.word)) return true;
  if (token.kind === 'word') return /^y?[ae]$/.test(next.word) && !/[aeiou]/.test(token.word);
  return /^(?:[dt][ea]|a)$/.test(next.word) || (next.word === 'e' && !/^(?:p|m)/.test(after?.word ?? ''));
}

/** The rows at an end of the table: "üstteki 2 satır", "en alttaki satır" are the first and the last ones. */
const ENDS = { ustteki: 'ilk', bastaki: 'ilk', alttaki: 'son', sondaki: 'son' };
const isRow = (token) => token?.kind === 'word' && /^satir/.test(token.word);

const joinTokens = (first, last, word) => ({ ...last, text: first.text + '-' + last.text, word, start: first.start });

/** Pieces that belong together: "e-posta", "t c", "% 5", "a-z". */
function merge(tokens) {
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const next = tokens[i + 1];
    const dash = next?.word === '-';
    const other = dash ? tokens[i + 2] : next;
    const last = out.at(-1);
    if (last && isApart(last, token, next)) Object.assign(last, { tail: token.word, end: token.end });
    else if (token.word === 'ki' && /[dt][ea]$/.test(last?.tail || last?.word || '')) {
      if (last.tail) last.tail += 'ki';
      else Object.assign(last, { word: last.word + 'ki', text: last.text + token.text, coreEnd: token.end });
      last.end = token.end;
    } else if (
      token.word === 'e' &&
      !token.tail &&
      other?.kind === 'word' &&
      /^(?:p(?:os?t?$|osta)|m(?:ai?$|ail)|[pm]$)/.test(other.word)
    ) {
      out.push(joinTokens(token, other, 'e' + other.word));
      i += dash ? 2 : 1;
    } else if (token.word === 't' && next?.word === 'c') {
      out.push(joinTokens(token, next, 'tc'));
      i++;
    } else if ('az'.includes(token.word) && dash && 'az'.includes(other?.word) && other.word !== token.word) {
      out.push(joinTokens(token, other, token.word + '-' + other.word));
      i += 2;
    } else if (token.kind === 'word' && ENDS[token.word] && (isRow(next) || isRow(tokens[i + 2]))) {
      if (last?.word === 'en') out.pop();
      out.push({ ...token, word: ENDS[token.word] });
    } else if (/^[%₺$€£]$/.test(token.word) && next?.kind === 'number') {
      out.push({ ...next, start: token.start, percent: token.word === '%' || next.percent });
      i++;
    } else if (
      /^[-/.]$/.test(token.word) &&
      out.at(-1)?.kind === 'word' &&
      out.at(-1).end === token.start &&
      next?.kind === 'word' &&
      next.start === token.end
    )
      continue;
    else out.push(token);
  }
  return out;
}

export function tokenize(text) {
  const tokens = [];
  let at = 0;
  while (at < text.length) {
    const space = read(SPACE, text, at);
    if (space) {
      at += space[0].length;
      continue;
    }
    const token = readToken(text, at);
    tokens.push(token);
    at = token.end;
  }
  return merge(tokens);
}
