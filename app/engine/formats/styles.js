// Number formats and cell styles of a workbook, collected while its sheets are being written.
import { attribute } from './xml.js';

export const GENERAL = 'General';
export const AS_TEXT = '@';
const BUILT_IN = new Map([
  [GENERAL, 0],
  ['0', 1],
  ['0.00', 2],
  ['#,##0', 3],
  ['#,##0.00', 4],
  ['0%', 9],
  ['0.00%', 10],
  [AS_TEXT, 49],
]);
const FIRST_CUSTOM = 164;
// Excel gives up somewhere between 200 and 250 custom number formats.
const MOST_CUSTOM = 200;
// Excel shows 15 significant digits and at most 30 decimals.
const SHOWN = 15;
const DECIMALS = 30;

/** Letters, slashes and dots have a meaning of their own in a format unless they are quoted. */
const quoted = (part) => (/^[ -]*$/.test(part) ? part : `"${part}"`);
const marks = (part) => part.split('%').map(quoted).join('%');

function shownDecimals({ digits, fraction }) {
  if (digits.length + fraction.length <= SHOWN) return fraction.length;
  const surplus = (digits + fraction).replace(/^0+/, '').length - SHOWN;
  return Math.min(DECIMALS, fraction.length - Math.max(0, surplus));
}

/** Shows a number the way the source wrote it: grouping, decimals, unit, percent sign and brackets. */
export function numberFormat({ digits, fraction, grouped, frame }) {
  const { before, after, plus, bracketed } = frame;
  const decimals = shownDecimals({ digits, fraction });
  const core = marks(before) + (grouped ? '#,##0' : '0') + (decimals ? '.' + '0'.repeat(decimals) : '') + marks(after);
  if (plus) return `+${core};-${core}`;
  return bracketed ? `${core};(${core})` : core;
}

/** Excel shows thousandths of a second and nothing finer. */
export const isShowable = ({ fraction }) => !/[1-9]/.test(fraction.slice(3));

const ENGLISH = /^(?:jan|feb|marc|apr|jun|jul|aug|sep|oct|nov|dec)/i;
/** Shows a date the way the source wrote it. A time zone becomes fixed text behind the clock: Excel knows none. */
export function dateFormat({ day, hour, seconds, fraction, zone, half }, order) {
  const [, date, gap] = /^(.*?)([T ,]*)$/s.exec(day);
  const parts = date.match(/\d+|\p{L}+|[^\d\p{L}]+/gu);
  const month = parts.find((part) => /\p{L}/u.test(part));
  const places = month ? ['d'] : order === 'mdy' || parts[0].length === 4 ? ['m', 'd'] : ['d', 'm'];
  let code = '';
  if (month || half) code = ENGLISH.test(month ?? '') || /^[ap]/i.test(half) ? '[$-409]' : '[$-41F]';
  for (const part of parts) {
    if (part === month) code += part.length > 3 ? 'mmmm' : 'mmm';
    else if (/\d/.test(part)) code += (part.length === 4 || !places.length ? 'y' : places.shift()).repeat(part.length);
    else code += quoted(part);
  }
  if (!hour) return code;
  code += quoted(gap) + 'h'.repeat(hour) + ':mm';
  if (seconds) code += ':ss' + (fraction && '.' + '0'.repeat(Math.min(3, fraction.length)));
  return code + (half ? ' AM/PM' : quoted(zone));
}

const FONT = '<sz val="11"/><name val="Calibri"/><family val="2"/>';
export const HEADER_STYLE = 1;

/** Hands out style numbers. A format that no longer fits into the workbook gives `undefined`. */
export function createStyles() {
  const formats = new Map();
  const places = new Map();
  const styles = [
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
    '<xf numFmtId="49" fontId="1" fillId="2" borderId="1" xfId="0" ' +
      'applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>',
  ];

  function formatId(code) {
    const known = BUILT_IN.get(code) ?? formats.get(code);
    if (known !== undefined || formats.size === MOST_CUSTOM) return known;
    formats.set(code, FIRST_CUSTOM + formats.size);
    return formats.get(code);
  }

  function styleOf(code, wrap = false) {
    const key = code + '\n' + wrap;
    if (places.has(key)) return places.get(key);
    const id = formatId(code);
    if (id === undefined) return undefined;
    styles.push(
      `<xf numFmtId="${id}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1">` +
        `<alignment vertical="top"${wrap ? ' wrapText="1"' : ''}/></xf>`,
    );
    places.set(key, styles.length - 1);
    return styles.length - 1;
  }

  const list = (name, items) => (items.length ? `<${name} count="${items.length}">${items.join('')}</${name}>` : '');
  const toXml = () =>
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    list(
      'numFmts',
      Array.from(formats, ([code, id]) => `<numFmt numFmtId="${id}" formatCode="${attribute(code)}"/>`),
    ) +
    list('fonts', [`<font>${FONT}</font>`, `<font><b/>${FONT}</font>`]) +
    list('fills', [
      '<fill><patternFill patternType="none"/></fill>',
      '<fill><patternFill patternType="gray125"/></fill>',
      '<fill><patternFill patternType="solid"><fgColor rgb="FFF1F3F5"/><bgColor indexed="64"/></patternFill></fill>',
    ]) +
    list('borders', [
      '<border><left/><right/><top/><bottom/><diagonal/></border>',
      '<border><left/><right/><top/><bottom style="thin"><color rgb="FFB6BCC4"/></bottom><diagonal/></border>',
    ]) +
    list('cellStyleXfs', ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>']) +
    list('cellXfs', styles) +
    list('cellStyles', ['<cellStyle name="Normal" xfId="0" builtinId="0"/>']) +
    '</styleSheet>';

  return { styleOf, toXml };
}
