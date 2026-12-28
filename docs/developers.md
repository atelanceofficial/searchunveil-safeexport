# Developer notes

## Commands

You need Node.js 22 or newer. Run `npm ci` first.

| Command | What it does |
| --- | --- |
| `npm run build` | Builds the CSV library (`dist/format.js`) and the app (`dist/Nihandar.html`) |
| `npm start` | Builds and shows the app at http://127.0.0.1:3000 |
| `npm test` | Tests the library, the engine, the file readers and the Turkish commands |
| `npm run test:browser` | Uses the finished page in Chromium the way a person would |
| `npm run test:large` | Sends 1 GiB through the engine with a 96 MB heap and checks the result by SHA-256 |
| `npm run test:startup` | Measures the first and the second visit on a slow line |

The browser tests look for Chromium at `/usr/bin/chromium`. Set `CHROMIUM_PATH` to use another one. Set `SAFARI=1` to add two habits of Safari: a clicked button does not take the focus, and a press comes to nothing when what was pressed is gone at the release. Tests create their own files; keep real data out of them.

## The CSV library

`src/format.ts` has no dependencies and is not on npm yet. Copy `dist/format.js` into your project or import it from this folder.

```js
import { formatCsv, formatCsvLines } from './dist/format.js';

const rows = [
  ['Page', 'Clicks'],
  ['/home', 1250],
];

const csv = formatCsv(rows);                // the whole file as one string
for (const line of formatCsvLines(rows)) {} // the same file, one row at a time
```

A row is an array of text, numbers or `null`. `null`, `NaN` and infinite numbers become empty cells.

| Option | Meaning | Default |
| --- | --- | --- |
| `delimiter` | `','`, `';'` or `'\t'` | `','` |
| `byteOrderMark` | Starts the file with a mark that tells Excel the text is UTF-8 | `true` |

Text that starts with `=`, `+`, `-`, `@`, their full-width forms, a tab or a line break gets an apostrophe in front, also when spaces or invisible characters come first. `needsFormulaGuard(cell)` tells you whether that will happen. Numbers passed as numbers are left alone. This lowers the risk described in [OWASP CSV Injection](https://owasp.org/www-community/attacks/CSV_Injection). It cannot cover every spreadsheet program and every import setting.

## The app

| Folder | What is inside |
| --- | --- |
| `app/engine` | Reading, checking, masking and writing tables. No page, no network; runs in Node as well |
| `app/readers` | Excel, dBase, web tables, PDF, Word, XML, ZIP and JSON. Each file is read in a worker of its own |
| `app/ui` | The interface. `ui/intent` reads the Turkish commands, `ui/body` draws the picture beside the table |
| `app/pages` | The two documents Nihandar can write: the locked file and the certificate |
| `app/styles` | One file per part of the page. `tokens.css` holds every color, size and duration |
| `scripts/build.mjs` | Puts everything into one HTML file |
| `docs/logo` | The word mark in ink and in white, and the icon |

**A table never changes.** `openTable` reads a source and `reviseTable` returns a new table with other options. That is why undo is instant and why a command can be shown before it is applied.

**Large files stay on disk.** Nihandar keeps a small index and reads the rows it needs. Files above 192 KB are handled in a worker. Excel and PDF files have to fit into memory as a whole.

**A number says how it was read.** 12,500 is twelve and a half in a Turkish file and twelve thousand in an English one. `habitsOf` in `values.js` collects what the other columns, the dates, the delimiter and the headings show. A type gets a `guess` when that is not enough; the page then says how it read the column and offers the other way.

**A workbook keeps its values.** `excel-text.js` writes each cell the way its format does, but with every decimal that is stored. Formulas are never calculated; those without a result are shown as they are written, and counted.

**A copy leaves as a download.** The page never writes to a file that is already there. A browser empties the file chosen in its save dialog before the page has written anything, so whoever picked the original would lose it.

**The page asks for nothing.** Its content security policy blocks every connection and lists the hash of each script and style. Styles are set through the DOM, never with a `style` attribute.

**The file says which one it is.** It cannot update itself, so the guide shows the version from `package.json`. Raise it whenever you hand out a new file.

## Third-party parts

The file readers use [SheetJS CE](https://sheetjs.com), [unpdf](https://github.com/unjs/unpdf) with PDF.js, [zip.js](https://github.com/gildas-lormeau/zip.js) and [saxes](https://github.com/lddubeau/saxes) with xmlchars. The typeface is a subset of Mona Sans, renamed as its license asks. All notices are inside the built page. The names in the sample report belong to their owners.

The original CSV formatter comes from [SearchUnveil](https://github.com/atelanceofficial/searchunveil-seo/blob/main/packages/core/src/csv/format.ts). No license to other parts of SearchUnveil is granted here.
