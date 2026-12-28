<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo/nihandar-light.svg">
    <img src="docs/logo/nihandar.svg" alt="Nihandar" width="320">
  </picture>
</h1>

**Make a copy of your table that you can share. The original stays with you.**

[Türkçe anlatım](docs/tr.md) · Formerly SafeExport · By Atelance

Someone needs your customer list, but not the phone numbers in it. Open the file in Nihandar. It marks phone numbers, e-mails, ID numbers and other personal data, hides them with one click and gives you a new, clean file.

Nihandar is a single web page. It runs in your browser, works without internet and sends your data nowhere. The interface is in Turkish.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/nihandar-light.webp">
  <img src="docs/nihandar-dark.webp" alt="A traffic report open in Nihandar. Two cells with personal data are marked, and the picture beside the table shows where they are.">
</picture>

## Three steps

1. **Open your file.** Drop it on the page or paste cells. Excel, CSV, JSON, XML and Word files open as a table. A PDF is read line by line.
2. **Hide what is private.** Orange marks show names, phones, e-mails, addresses, IBANs, card and ID numbers. Hide them completely, partly, or behind a stand-in name that is the same for the same person.
3. **Download the copy.** As Excel, CSV, JSON, SQL, HTML or Markdown. You can lock it with a password.

Your original file never changes, and you can always go back to the way it was opened.

It also removes empty and repeated rows, trims stray spaces and joins several files into one table. Or simply type what you want in Turkish, like “şehre göre toplam tutar” (total amount by city). You see what will happen before it happens.

## Use it

`Nihandar.html` is the whole app: one file that you open in your browser. Keep it anywhere, use it offline.

To make that file you need [Node.js](https://nodejs.org) 22 or newer once:

```sh
npm ci
npm run build
```

It is then in the `dist` folder.

## Good to know

- No program finds everything. Nihandar can miss something or mark too much, so look over the table before you share it.
- Names in the middle of a sentence are the hardest to find. Nihandar tells you which columns to read yourself.
- It does not read text inside photos or scanned pages.
- Hidden rows and columns of an Excel file are opened too. Nihandar tells you how many there are and can remove them in one step.
- In CSV files, text that a spreadsheet could run as a formula gets an apostrophe in front. This lowers the risk but cannot remove it.
- It has not been audited by an independent party.

## The name

*Nihan* is an old Turkish word for what is hidden, and *-dar* means the one who keeps it: Nihandar is the keeper of what is hidden. The logo says the same. The dot of the İ is not above its letter; it is kept inside the D. In the app the dot comes out and glows while personal data is still open.

## For developers

The small CSV writer behind Nihandar also works on its own, without dependencies:

```js
import { formatCsv } from './dist/format.js';

const csv = formatCsv([['Page', 'Clicks'], ['/home', 1250]], { delimiter: ';' });
```

Its options, the tests and a map of the code are in the [developer notes](docs/developers.md).

## License

[Apache 2.0](LICENSE). It covers the code, not the names and logos of Nihandar, SearchUnveil and Atelance.
