import { read, utils } from 'xlsx';
import { csvWriter, serveReader } from './common.js';

serveReader(async (file, { choice }, progress) => {
  const data = new Uint8Array(await file.arrayBuffer());
  progress(1, 5, 'Sayfalar inceleniyor');
  const index = choice ?? 0;
  const book = read(data, {
    type: 'array',
    dense: true,
    sheets: index,
    nodim: true,
    cellHTML: false,
    cellStyles: false,
    cellFormula: true,
    bookVBA: false,
    bookFiles: false,
  });
  const choices = book.SheetNames;
  if (choices.length > 1 && choice == null) return { choices };
  const sheet = book.Sheets[choices[index]];
  if (!sheet?.['!ref']) throw new Error('Boş sayfa');
  const bounds = utils.decode_range(sheet['!ref']);
  const width = bounds.e.c - bounds.s.c + 1;
  const height = bounds.e.r - bounds.s.r + 1;
  if (width < 1 || height < 1 || !Number.isSafeInteger(width * height)) throw new RangeError();
  const out = csvWriter();
  let last = -1;
  for (let r = bounds.s.r; r <= bounds.e.r; r++) {
    const row = [];
    for (let c = bounds.s.c; c <= bounds.e.c; c++) {
      const cell = sheet['!data'] ? sheet['!data'][r]?.[c] : sheet[utils.encode_cell({ r, c })];
      // Keep the visible formatting (dates, leading zeroes). Never calculate
      // a formula. If no cached value exists, the guarded export quotes it.
      row.push(cell?.v == null && cell?.f ? '=' + cell.f : cell ? utils.format_cell(cell) : '');
    }
    out.row(row);
    const current = Math.floor(20 + (80 * (r - bounds.s.r + 1)) / height);
    if (current !== last) progress(current, 100, 'Çalışma sayfası okunuyor');
    last = current;
  }
  return { blob: out.finish(), choices, choice: index };
});
