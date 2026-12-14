# SearchUnveil SafeExport

A small, dependency-free TypeScript library for formatting CSV exports, extracted from SearchUnveil by Atelance.

## Features

- Comma, semicolon and tab delimiters; CRLF line endings.
- Escaping of delimiters, quotes, newlines and surrounding whitespace.
- Optional UTF-8 byte-order mark (enabled by default).
- Text cells beginning with recognized spreadsheet formula triggers are prefixed with an apostrophe; numeric cells are kept numeric.

## Use

SafeExport turns rows of data into a CSV string. You can save that string as a file in Node.js or download it in a browser.

### 1. Set up the library

Install [Node.js](https://nodejs.org/) (22 or later recommended), then run:

```sh
git clone https://github.com/atelanceofficial/searchunveil-safeexport.git
cd searchunveil-safeexport
npm install
npm run build
```

The build creates the JavaScript module at `dist/format.js` and its TypeScript declarations. The library is not published to npm; these commands build it from the repository.

### 2. Export a CSV file in Node.js

Create a file named `example.mjs` in the repository root and add the following code:

```js
import { writeFileSync } from 'node:fs';
import { formatCsv } from './dist/format.js';

const rows = [
  ['Page', 'Clicks'],
  ['/home', 1250],
  ['/products', 840],
];

const csv = formatCsv(rows);
writeFileSync('report.csv', csv, 'utf8');
```

Run:

```sh
node example.mjs
```

A file named `report.csv` is created in your current directory. Open it in a spreadsheet application or a text editor. Its contents are:

```csv
Page,Clicks
/home,1250
/products,840
```

### 3. Download a CSV in a browser

From a browser module served alongside the built library (or through a bundler):

```js
import { formatCsv } from './dist/format.js';

const csv = formatCsv([
  ['Page', 'Clicks'],
  ['/home', 1250],
]);

const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
const url = URL.createObjectURL(blob);
const link = document.createElement('a');
link.href = url;
link.download = 'report.csv';
document.body.append(link);
link.click();
link.remove();
setTimeout(() => URL.revokeObjectURL(url), 1000);
```

### 4. Customize the output

`formatCsv(rows, options)` returns a string. Each row is an array; each cell can be a string, a number, or `null`. Include a header row yourself if needed.

| Option | Accepted values | Default |
| --- | --- | --- |
| `delimiter` | Comma (`','`), semicolon (`';'`), tab (`'\t'`) | Comma |
| `byteOrderMark` | `true` or `false` | `true` |

For example, to create a semicolon-separated CSV without a UTF-8 byte-order mark:

```js
const csv = formatCsv(rows, {
  delimiter: ';',
  byteOrderMark: false,
});
```

Quotes, delimiters and line breaks inside cells are escaped automatically. Null and non-finite numeric values become empty cells. Text cells starting with recognized formula triggers receive an apostrophe; this is a limited mitigation, not a complete security guarantee.

### 5. Run the tests

```sh
npm test
```

This compiles the library and runs its automated formatter tests.

## Security limitations

Formula-prefix mitigation is not a guarantee against every spreadsheet formula-injection scenario. Spreadsheet behavior varies, including when opening, saving and reopening files. This implementation checks the first character only; it does not normalize leading whitespace or every control character. Do not treat it as a comprehensive sanitizer for untrusted data. See [OWASP CSV Injection](https://owasp.org/www-community/attacks/CSV_Injection). The formatter produces the complete output in memory; it is not a streaming writer.

## Scope and license

This distribution contains only the CSV formatting implementation and standalone supporting files. It does not include SearchUnveil's CSV parser, text decoder, file-reading infrastructure, ZIP reader, audit engine, Analyst, AI Visibility, interface, or server. No license to those separate components is granted by this distribution.

This standalone distribution is licensed under the [Apache License, Version 2.0](LICENSE). No trademark rights are granted. The original formatter is from [SearchUnveil](https://github.com/atelanceofficial/searchunveil-seo/blob/main/packages/core/src/csv/format.ts) by Atelance.

This is an initial package, not an independently audited security product.
