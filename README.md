# SearchUnveil SafeExport

**Export data. Keep it organized.** · [Türkçe kullanım kılavuzu](docs/tr.md)

SafeExport is a free, open-source library and browser tool by Atelance that turns application data into CSV output for Excel, Google Sheets and Apple Numbers.

It handles special characters, preserves the intended table structure and helps reduce the risk of unintended spreadsheet formulas. Built for SearchUnveil, it is available for personal and commercial projects.

- Comma, semicolon and tab separators.
- UTF-8 support for international text.
- Formula-prefix checks, including behind leading whitespace and invisible formatting characters.
- No runtime dependencies or external APIs.

## SafeExport Studio

![SafeExport Studio in Turkish with a sample traffic report and two guarded cells](docs/studio.png)

Open **SafeExport.html** in a current browser if you already have a trusted build. The single-file edition contains the UI, fonts, icons and formatter. It works offline.

To build it from this repository, install Node.js 22 or later, then run these commands in the project folder.

```sh
npm ci
npm run offline
```

Open `dist/SafeExport.html`. Alternatively, run `npm start` and visit [the local preview](http://127.0.0.1:3000). The preview server serves static assets. The app processes files in the browser, without analytics, persistent storage or an upload endpoint.

- Drop UTF-8 CSV, TSV or TXT files, or paste a table. Press **Ctrl+V** or **⌘V** outside a field to review a paste before replacing the table. If separator detection is ambiguous, choose one manually.
- **Dosyaları birleştir** combines files in the order you choose. Try **İki örnek dosyayla dene** for an offline exercise. Set the separator per file. Each file needs the same unique, nonempty headers. Matching trims the labels and normalizes Unicode to NFC, preserving case. Output retains the first file’s labels and column order. The source filename column is optional and off by default.
- **Check the header setting before masking.** The first row of multirow input defaults to a header and stays visible. Merged files require a header. **Sütunlar** lets you omit fields or replace nonempty data cells in entire columns with `[GİZLİ]`.
- [**Veri kontrolü**](docs/inspection.png) scans the selected, unmasked data columns for possible email addresses, Turkish phone numbers, Turkish IBANs and 11-digit numbers. Review the remaining matches in the table before selecting any rules. Masking replaces the entire matching cell. Pattern matching can miss data and produce false positives. It cannot validate an identity or a bank account.
- Optionally trim leading and trailing whitespace, remove rows with only empty or whitespace-only selected fields, and keep the first identical row after masking and trimming. The original files stay untouched. Undo up to 30 cell or rule changes using the arrow or **Ctrl+Z** / **⌘Z** outside an input.
- **Raporu indir** creates an aggregate CSV of the current table and applied settings. It excludes source names, column labels, search terms and cell values. Counts for each pattern describe inputs before duplicate removal. Patterns can overlap. The remaining unmasked count reflects the final output.
- Search with **/**. Limit the search to one column or exact cells, using Turkish case folding. **Sonuçları aktar** saves matching records from every page with a single header if enabled. It uses the active masks, formula protection, separator and BOM settings. The main download, copy, disk save and **CSV** view still include the full table with all changes applied.
- In the [phone layout](docs/mobile.png), swipe across columns or use the arrow in the table corner. Open **Ayarlar** in the bottom bar to change the filename and export options. Drag the panel down to close it. The download and copy actions stay within reach.
- The Turkish UI supports light and dark themes. Transitions and brief import and export animations respect the system reduced motion preference.

### Large files

Studio has no fixed input limit on bytes, records, columns or cells. Choose a file for large imports. The browser reads complete CSV records in chunks, keeps a small index of byte ranges and fetches the relevant ranges when you change pages. Edits are stored separately. A worker performs large scans when supported. Cancelling a scan or encountering a malformed record leaves your previous table intact.

Merged inputs are read as separate source ranges and are never concatenated into a single in-memory string. Keep every source available. Use the column range to jump across wide tables and the section number to navigate a large CSV preview. **Bölümü seç** selects the visible section. Where supported, **Diske kaydet…** streams exports into a file you choose. Use a new file to keep your sources intact. If a disk write fails, a retry from the results dialog keeps the original subset.

The browser still needs room for the largest individual record, the index and edits. Exact duplicate removal can require extra passes. The clipboard and ordinary downloads depend on the browser's capacity for the complete output. Use direct disk writing when space is tight. Keep the source file available and unchanged while working. Edits are lost on reload.

All records must have the same number of fields. Imported fields stay strings, including negative numbers. Automatic delimiter detection is heuristic. Recheck the output before sharing.

## Library

### What does SafeExport do?

A CSV is a plain-text file used to store and share tables. SafeExport prepares the contents of that file from information arranged in rows and columns. Your application can then save the result as a CSV file.

For example, imagine you have the following information:

| Page | Clicks |
| --- | ---: |
| /home | 1250 |
| /products | 840 |

SafeExport prepares this information in CSV format. It also handles special characters and includes a basic safeguard for text that could be interpreted as spreadsheet formulas.

### Try it yourself — no programming experience required

You do not need to write your own code for this example. You only need a computer, an internet connection for setup, and the ability to copy and paste the commands below.

**Step 1 — Install Node.js**

Visit [nodejs.org](https://nodejs.org/en/download/), download the recommended LTS version for your computer, and follow the installation instructions. Node.js is the software that lets your computer run this library. Use version 22 or later.

**Step 2 — Download SafeExport**

1. On this GitHub page, select the green **Code** button, then **Download ZIP**.
2. Open the downloaded ZIP file and extract its contents.
3. Open the extracted `searchunveil-safeexport-main` folder. You should see a file named `package.json` inside it.

**Step 3 — Open a command window in that folder**

- **Windows:** Open the folder in File Explorer, click the address bar at the top, type `cmd`, and press Enter.
- **Mac:** Open Terminal, type `cd` followed by a space, drag the extracted folder from Finder into the Terminal window, and press Return.
- **Linux:** Open the extracted folder in your file manager and choose **Open in Terminal** if available.

A command window (also called a terminal) lets you tell your computer what to do by entering short instructions.

**Step 4 — Prepare the library**

Copy the following line into the command window and press Enter:

```sh
npm install
```

When it finishes, copy the next line and press Enter:

```sh
npm run build
```

The first command installs the tools needed to prepare SafeExport. The second makes the library ready to use. You only need to repeat these steps when setting up a new copy or updating the project.

**Step 5 — Create your first CSV file**

Copy the entire line below into the same command window and press Enter. You do not need to understand or change it.

```sh
node --input-type=module -e "import {writeFileSync} from 'node:fs'; import {formatCsv} from './dist/format.js'; writeFileSync('report.csv',formatCsv([['Page','Clicks'],['/home',1250],['/products',840]]),'utf8');"
```

**Step 6 — Open your file**

Return to the extracted SafeExport folder. You will find a new file named **report.csv**. Double-click it to open it in your spreadsheet application, or import it into Google Sheets. It contains the example table shown above.

If all the information appears in one column, use your spreadsheet application's import feature and select a comma as the column separator.

The command above uses the standalone formatter. The browser interface is optional.

### For developers

After setup, import the formatter into your Node.js or browser project:

```js
import { formatCsv } from './dist/format.js';

const rows = [
  ['Page', 'Clicks'],
  ['/home', 1250],
  ['/products', 840],
];

const csv = formatCsv(rows);
```

The result is a string. Save it with Node.js file-writing functions, or use a `Blob` and a download link in a browser. The built module can be served as a browser module or included in a bundler. SafeExport is not currently published to npm.

Each row is an array of cells. Cells can contain text, numbers, or `null`. Add a header row yourself if needed.

| Option | What it controls | Default |
| --- | --- | --- |
| `delimiter` | Character separating columns: comma (`','`), semicolon (`';'`), or tab (`'\t'`) | Comma |
| `byteOrderMark` | Whether to add a UTF-8 marker that helps spreadsheet applications recognize text encoding | `true` |

```js
const csv = formatCsv(rows, {
  delimiter: ';',
  byteOrderMark: false,
});
```

Special characters are escaped automatically. Null and non-finite numbers become empty cells. Formula-prefix protection has limitations; see the security section below.

For large iterables, `formatCsvLines(rows, options)` yields one string per record, including the optional BOM only in the first chunk. Empty input retains the original formatter’s single CRLF. `needsFormulaGuard(cell)` exposes the same check used by the formatter and UI.

```js
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { formatCsvLines } from './dist/format.js';

await pipeline(formatCsvLines(rows), createWriteStream('report.csv'));
```

## Tests

`npm test` compiles TypeScript and runs unit tests. `npm run test:browser` builds the offline file and exercises it with Playwright, blocking external requests. It covers multi-file alignment, pattern review and masking, aggregate reports, cleanup, undo, filtered exports, large-file import and paste, cancellation, multi-section CSV output, wide tables, downloads and simulated clipboard and file-picker actions. It uses Chromium at `/usr/bin/chromium` by default. Set `CHROMIUM_PATH` to use another installation or `WEBKIT_PATH` to test with a compatible Playwright WebKit executable. To test a running preview, set `STUDIO_URL` to its URL and run `node test/browser.mjs`.

`npm run test:large` checks a synthetic 1 GiB source and a second 1 GiB data set split across two files with different column orders and separators. Each test runs with a 96 MiB V8 old-generation limit and checks the entire export against an independent SHA-256 digest. The second run masks, trims and filters records before export. Neither test requires a large fixture on disk.

## Security limitations

The formatter prefixes an apostrophe to strings starting with `=`, `+`, `-`, `@`, their full-width variants, tab, CR or LF. It also checks behind leading whitespace, control characters and Unicode formatting characters. It retains the original text. This can change output for text previously left untreated. Numeric values passed as numbers remain numeric.

This reduces formula-injection risk. It cannot guarantee safety across spreadsheet import settings, delimiter guesses, save/reopen cycles or clipboard behavior. Import untrusted content as text, use the intended delimiter and inspect the result. See [OWASP CSV Injection](https://owasp.org/www-community/attacks/CSV_Injection).

## Scope and license

The Studio, importer and local server in this repository are standalone implementations. No license to any other SearchUnveil components is granted. [Inter](studio/assets/Inter-LICENSE.txt) and [Space Grotesk](studio/assets/SpaceGrotesk-LICENSE.txt) are distributed under the SIL Open Font License. Lucide icons are covered by the [included notices](studio/assets/Lucide-LICENSE.txt). Names and logos in the fictional traffic report identify example sources and belong to their respective owners.

This standalone distribution is licensed under the [Apache License, Version 2.0](LICENSE). No trademark rights are granted. The original formatter is from [SearchUnveil](https://github.com/atelanceofficial/searchunveil-seo/blob/main/packages/core/src/csv/format.ts) by Atelance.

This is an initial package, not an independently audited security product.
