# SearchUnveil SafeExport

A small, dependency-free TypeScript library for formatting CSV exports, extracted from SearchUnveil by Atelance.

## Features

- Comma, semicolon and tab delimiters; CRLF line endings.
- Escaping of delimiters, quotes, newlines and surrounding whitespace.
- Optional UTF-8 byte-order mark (enabled by default).
- Text cells beginning with recognized spreadsheet formula triggers are prefixed with an apostrophe; numeric cells are kept numeric.

## Use

Requires Node.js and npm for local development. The compiled module can also be used in a modern browser or a bundler.

```sh
npm install
npm test
```

```js
import { formatCsv } from './dist/format.js';
const csv = formatCsv([['Name', 'Clicks'], ['Example', 123]]);
```

`formatCsv(rows, options)` accepts strings, numbers, or null. Set `delimiter` to `','`, `';'`, or `'\t'`, and `byteOrderMark` to `false` to omit the BOM.

## Security limitations

Formula-prefix mitigation is not a guarantee against every spreadsheet formula-injection scenario. Spreadsheet behavior varies, including when opening, saving and reopening files. This implementation checks the first character only; it does not normalize leading whitespace or every control character. Do not treat it as a comprehensive sanitizer for untrusted data. See [OWASP CSV Injection](https://owasp.org/www-community/attacks/CSV_Injection). The formatter produces the complete output in memory; it is not a streaming writer.

## Scope and license

This distribution contains only the CSV formatting implementation and standalone supporting files. It does not include SearchUnveil's CSV parser, text decoder, file-reading infrastructure, ZIP reader, audit engine, Analyst, AI Visibility, interface, or server. No license to those separate components is granted by this distribution.

This standalone distribution is licensed under the [Apache License, Version 2.0](LICENSE). No trademark rights are granted. The original formatter is from [SearchUnveil](https://github.com/atelanceofficial/searchunveil-seo/blob/main/packages/core/src/csv/format.ts) by Atelance.

This is an initial package, not an independently audited security product.
