// Text for the XML parts of a workbook.

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
// Characters XML 1.0 cannot carry are written as _xHHHH_. Text that already looks like that keeps its first underscore
// as _x005F_, otherwise Excel would decode it.
const SPECIAL = /[&<>\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|\p{Cs}|_(?=x[\da-f]{4}_)/iu;
const EVERY = new RegExp(SPECIAL, 'giu');
const escapeOne = (char) => ENTITIES[char] ?? `_x${char.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}_`;

export const xml = (text) => (SPECIAL.test(text) ? text.replace(EVERY, escapeOne) : text);
export const attribute = (text) => xml(text).replaceAll('"', '&quot;');
