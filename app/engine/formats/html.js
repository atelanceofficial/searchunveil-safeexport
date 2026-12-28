// One self-contained page with the table: no script, no request, readable on paper and in the dark.
import { isRisky } from '../csv.js';
import { sha256 } from '../hash.js';
import { dataRows } from '../table.js';
import { columnNames, numberColumns, outputTypes } from './cells.js';
import { openRows, writeRows } from './rows.js';

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\0': '\ufffd' };
const SPECIAL = /[&<>"\0]/g;
export const escapeHtml = (text) => text.replace(SPECIAL, (char) => ENTITIES[char]);

const WIDE = 7;
const STYLE = `
:root {
  color-scheme: light dark;
  --page: #fff;
  --ink: #1c2126;
  --quiet: #59626c;
  --line: #dde1e6;
  --head: #f1f3f5;
}
@media screen and (prefers-color-scheme: dark) {
  :root {
    --page: #14171a;
    --ink: #e6e9ec;
    --quiet: #a0a9b2;
    --line: #32383e;
    --head: #1f2428;
  }
}
body {
  margin: 0;
  padding: 2rem;
  width: max-content;
  min-width: calc(100% - 4rem);
  background: var(--page);
  color: var(--ink);
  font: 0.9375rem/1.5 system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
}
h1, p { position: sticky; left: 2rem; width: fit-content; max-width: calc(100vw - 4rem); overflow-wrap: anywhere; }
h1 { margin: 0; font-size: 1.5rem; line-height: 1.25; }
p { margin: 0.25rem 0 1.5rem; color: var(--quiet); }
table { border-collapse: separate; border-spacing: 0; font-variant-numeric: tabular-nums; }
th, td {
  max-width: 32rem;
  padding: 0.5rem 1rem;
  border-bottom: 1px solid var(--line);
  text-align: left;
  vertical-align: top;
  white-space: pre-wrap;
  overflow-wrap: break-word;
}
th { position: sticky; top: 0; background: var(--head); font-weight: 600; }
.as-text { mso-number-format: "\\@"; }
@media print {
  @page { margin: 12mm; }
  body { padding: 0; width: auto; min-width: 0; font-size: 9pt; }
  h1, p { max-width: none; }
  table { width: 100%; }
  th, td { max-width: none; padding: 1.5mm 2mm; overflow-wrap: anywhere; }
  th { position: static; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
  tr { break-inside: avoid; }
}
`;

function styleFor(isNumber) {
  const right = isNumber.flatMap((yes, i) => (yes ? [`th:nth-child(${i + 1})`, `td:nth-child(${i + 1})`] : []));
  return (
    STYLE +
    (right.length ? `${right.join(', ')} { text-align: right; }\n` : '') +
    (isNumber.length > WIDE ? '@media print { @page { size: landscape; } }\n' : '')
  );
}

/** Spreadsheet programs open web pages too and would calculate a formula. Both notes say "text": to Excel and to Calc. */
const cell = (text, tag, note = '') =>
  `<${tag}${note}${isRisky(text) ? ' class="as-text" sdnum="1055;0;@"' : ''}>${escapeHtml(text)}</${tag}>`;

const base64 = (bytes) => btoa(String.fromCharCode(...bytes));

export async function* htmlChunks(table, options, run) {
  const source = await openRows(table, run);
  const names = columnNames(table, source.header);
  const style = styleFor(numberColumns(outputTypes(table, source.sample), source.sample));
  const policy = `default-src 'none'; style-src 'sha256-${base64(sha256(style))}'; base-uri 'none'; form-action 'none'`;
  const title = escapeHtml(String(options.title ?? '').trim() || 'Tablo');
  const count = (n) => n.toLocaleString('tr');
  yield `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="generator" content="Nihandar">
<title>${title}</title>
<style>${style}</style>
</head>
<body>
<h1 id="title">${title}</h1>
<p>${count(dataRows(table))} satır, ${count(names.length)} sütun</p>
<table aria-labelledby="title">
<thead>
<tr>${names.map((name) => cell(name, 'th', ' scope="col"')).join('')}</tr>
</thead>
<tbody>
`;
  yield* writeRows(source, (row) => `<tr>${row.map((text) => cell(text, 'td')).join('')}</tr>\n`);
  yield '</tbody>\n</table>\n</body>\n</html>\n';
}
