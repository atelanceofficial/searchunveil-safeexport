// What the library does not tell about an OpenDocument workbook: what is hidden, and which formulas have no result.
import { CFB } from 'xlsx';

const TAG = /<(style:style|style:table-properties|table:table|table:table-column|table:table-row|table:table-cell)(?:\s([^>]*))?\/?>/g;
const attribute = (text, name) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(text)?.[1];

/**
 * `{ sheets, rows, columns, formulas }`: whether each sheet is hidden, which rows and columns of sheet `index` are, as
 * two sets, and how many of its formulas have no result.
 */
export function lookIntoOds(data, index) {
  // An archive starts with "PK"; without one the file is the page itself.
  const content = data[0] === 0x50 ? CFB.find(CFB.read(data, { type: 'array' }), 'content.xml')?.content : data;
  const text = content ? new TextDecoder().decode(Uint8Array.from(content)) : '';
  const styles = new Set();
  const out = { sheets: [], rows: new Set(), columns: new Set(), formulas: 0 };
  let style = null;
  let at = {};
  for (const [, tag, own = ''] of text.matchAll(TAG)) {
    if (tag === 'style:style') style = attribute(own, 'style:name');
    else if (tag === 'style:table-properties') attribute(own, 'table:display') === 'false' && styles.add(style);
    else if (tag === 'table:table') {
      out.sheets.push(styles.has(attribute(own, 'table:style-name')));
      at = { rows: 0, columns: 0 };
    } else if (out.sheets.length - 1 !== index) continue;
    else if (tag === 'table:table-cell') {
      if (own.includes('table:formula=') && !own.includes('value-type=')) out.formulas++;
    } else {
      const kind = tag === 'table:table-row' ? 'rows' : 'columns';
      const next = at[kind] + Number(attribute(own, `table:number-${kind}-repeated`) ?? 1);
      if (/^(?:collapse|filter)$/.test(attribute(own, 'table:visibility'))) for (let i = at[kind]; i < next; i++) out[kind].add(i);
      at[kind] = next;
    }
  }
  return out;
}
