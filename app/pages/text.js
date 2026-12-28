// Words and names shared by the documents and the scripts inside them.
const whole = new Intl.NumberFormat('tr-TR');
export const number = (value) => whole.format(Number(value) || 0);

/** Control characters and direction marks could make a name look like a different one. */
export const plainName = (name) =>
  String(name ?? '')
    .replace(/[\p{Cc}\p{Bidi_Control}]/gu, '')
    .trim() || 'dosya';

/** What a system refuses in a file name is replaced; the extension survives when the name is cut. */
export function savedName(name) {
  const safe = plainName(name).replace(/[<>:"/\\|?*]/g, '_');
  if (safe.length <= 150) return safe;
  const extension = /\.[^.]{1,10}$/.exec(safe)?.[0] ?? '';
  return safe.slice(0, 150 - extension.length) + extension;
}

/** A long name may continue on the next line after these characters instead of in the middle of a word. */
export const nameParts = (name) => name.match(/[^_-]*[_-]|[^_-]+/g) ?? [];

export const groupsOf = (sha256) => String(sha256 ?? '').match(/.{1,8}/g) ?? [];

export const tableText = ({ rows, columns }) =>
  [
    [rows, 'satır'],
    [columns, 'sütun'],
  ]
    .filter(([count]) => Number.isFinite(count))
    .map(([count, noun]) => `${number(count)} ${noun}`)
    .join(', ');
