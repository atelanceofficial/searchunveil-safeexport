// What the library does not see in a workbook that Excel 2003 wrote as XML.

/** A cell with several fonts holds tags, of which the library reads only one kind. Without them it reads all the words. */
export const plainCells = (text) =>
  text.replace(/(<((?:\w+:)?Data)\b(?:[^>]*[^/>])?>)([^]*?)(<\/\2>)/g, (whole, start, name, inner, end) => (inner.includes('<') ? start + inner.replace(/<[^<>]*>/g, '') + end : whole));

/** How many formulas of sheet `index` have no result. */
export function unsolved(text, index) {
  const [from, to = text.length] = Array.from(text.matchAll(/<(?:\w+:)?Worksheet[\s>]/g), (match) => match.index).slice(index, index + 2);
  return text.slice(from, to).match(/<(?:\w+:)?Cell\s(?=[^>]*\bFormula=")[^>]*(?:\/>|>\s*<\/)/g)?.length ?? 0;
}
