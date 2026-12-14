# SearchUnveil SafeExport

**Turn application data into structured, spreadsheet-ready CSV exports.**

SearchUnveil SafeExport is a free, open-source software library developed by Atelance. It helps developers turn data already available in their applications into CSV-formatted output that can be saved, shared and opened in spreadsheet applications such as Microsoft Excel, Apple Numbers and Google Sheets.

Originally built for SearchUnveil's own reporting needs, SafeExport makes its CSV formatting functionality available as a standalone library for other projects.

## Why SafeExport exists

Exporting data is not simply a matter of joining values with commas. A customer name may contain a comma, a note may contain quotation marks or line breaks, and text copied from an external source may begin with a character that a spreadsheet interprets as a formula. Incorrect formatting can split a value across columns, disrupt rows or introduce unintended formula interpretation.

SafeExport handles common CSV formatting requirements in one reusable component, so developers do not need to write the same formatting logic for every project.

## Who is it for?

SafeExport is intended for developers building reporting tools, analytics dashboards, business applications and other software that lets people export tabular data. It can be used to prepare reports, lists, statistics or other structured information that an application already holds.

It runs in Node.js and modern browser environments, without runtime dependencies, a separate server or an external API. The formatter itself makes no network requests. It is a library to integrate into software, not a hosted service, spreadsheet editor or standalone application.

## Features

- **Consistent CSV formatting.** Properly escapes delimiters, quotation marks, line breaks and surrounding whitespace to preserve the intended row and column structure.
- **Flexible output.** Supports comma, semicolon and tab separators, with CRLF line endings.
- **International text.** Includes an optional UTF-8 byte-order mark, enabled by default, to help spreadsheet applications recognize the encoding when the output is saved as UTF-8.
- **Basic formula-injection mitigation.** Prefixes text cells beginning with recognized formula-trigger characters with an apostrophe, while preserving finite numeric values as numbers in the formatted output. This reduces certain risks but does not guarantee protection in every spreadsheet application.
- **Simple integration.** Accepts rows of text, numbers and empty values, and returns CSV text ready for the application to save or offer as a download.
- **Open source.** Available under Apache License 2.0 for personal and commercial software projects.

## Use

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

SafeExport is currently a software library, not a standalone application with buttons or an online dashboard. This example lets you try it without writing a program.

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

To build the library and run its automated tests, enter `npm test` in the project folder.

## Security limitations

Formula-prefix mitigation is not a guarantee against every spreadsheet formula-injection scenario. Spreadsheet behavior varies, including when opening, saving and reopening files. This implementation checks the first character only; it does not normalize leading whitespace or every control character. Do not treat it as a comprehensive sanitizer for untrusted data. See [OWASP CSV Injection](https://owasp.org/www-community/attacks/CSV_Injection). The formatter produces the complete output in memory; it is not a streaming writer.

## Scope and license

This distribution contains only the CSV formatting implementation and standalone supporting files. It does not include SearchUnveil's CSV parser, text decoder, file-reading infrastructure, ZIP reader, audit engine, Analyst, AI Visibility, interface, or server. No license to those separate components is granted by this distribution.

This standalone distribution is licensed under the [Apache License, Version 2.0](LICENSE). No trademark rights are granted. The original formatter is from [SearchUnveil](https://github.com/atelanceofficial/searchunveil-seo/blob/main/packages/core/src/csv/format.ts) by Atelance.

This is an initial package, not an independently audited security product.
