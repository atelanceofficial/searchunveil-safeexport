// Match likely personal data, including text inside notes. The flags describe
// patterns, not identity or account validity. A match masks the entire cell.
export const categories = [
  { flag: 1, title: 'E-posta', icon: 'mail' },
  { flag: 2, title: 'Telefon (TR)', icon: 'phone' },
  { flag: 4, title: 'IBAN (TR)', icon: 'landmark' },
  { flag: 8, title: '11 haneli numara', icon: 'id-card' },
];
export const MASK = '[GİZLİ]';

// Anchor the email at @ instead of backtracking through a long local part.
// Keep numeric patterns bounded even on an entire pasted paragraph.
const mail = /[^\s<>@,;]@(?:[\p{L}\p{N}-]{1,63}\.)+[\p{L}]{2}/u;
const phone =
  /(?:^|\D)(?:(?:\+?90|0090)[ .\u00a0-]?)?0?[ .\u00a0-]?\(?[2345]\d{2}\)?[ .\u00a0-]?\d{3}[ .\u00a0-]?\d{2}[ .\u00a0-]?\d{2}(?!\d)/;
const iban = /(?:^|[^a-z0-9])tr(?:[ \u00a0-]?\d){8}(?:[ \u00a0-]?[a-z0-9]){16}(?![a-z0-9])/i;
const identifier = /(?:^|\D)[1-9]\d{10}(?!\d)/;

export function sensitiveKinds(value) {
  if (value.length < 6) return 0;
  let kinds = value.includes('@') && mail.test(value) ? 1 : 0;
  if (value.length < 10 || !/\d{2}/.test(value)) return kinds;
  if (phone.test(value)) kinds |= 2;
  if (value.length >= 26 && iban.test(value)) kinds |= 4;
  if (identifier.test(value)) kinds |= 8;
  return kinds;
}

// Send only a small, privacy-filtered sample across the worker boundary.
// This is provisional. A later malformed record must still reject the import.
export function openingPreview(rows) {
  let redacted = false;
  const cells = rows.slice(0, 4).map((row) =>
    row.slice(0, 3).map((value) => {
      if (value.length > 512 || sensitiveKinds(value)) {
        redacted = true;
        return MASK;
      }
      return value.length > 60 ? value.slice(0, 60) + '…' : value;
    }),
  );
  return { cells, redacted, width: rows[0].length };
}

// A fixed-size histogram counts intersections exactly. No sampled personal
// values or per-cell hit lists are retained. Column hints use source indices.
export function inspection() {
  return { hits: Array(1 << categories.length).fill(0), hints: [[], [], [], []], spaces: 0, blank: 0 };
}

function hint(columns, j) {
  if (columns.length < 3 && !columns.includes(j)) columns.push(j);
}

export function recordHit(audit, flags, column) {
  audit.hits[flags]++;
  for (let i = 0; i < categories.length; i++) {
    if (flags & categories[i].flag) hint(audit.hints[i], column);
  }
}

export function collectInspection(blocks) {
  const total = inspection();
  for (const { audit } of blocks) {
    total.spaces += audit.spaces;
    total.blank += audit.blank;
    for (let i = 1; i < total.hits.length; i++) total.hits[i] += audit.hits[i];
    for (let i = 0; i < total.hints.length; i++) {
      for (const j of audit.hints[i]) hint(total.hints[i], j);
    }
  }
  return total;
}

export function matchingCells(audit, flags) {
  return audit.hits.reduce((sum, count, kinds) => sum + (kinds & flags ? count : 0), 0);
}

// The report is deliberately aggregate-only. Never insert user labels,
// names, search terms or example values, even when a field is not masked.
export function inspectionRows({
  audit,
  length,
  count,
  width,
  options,
  sources,
  protectedCount,
  pendingCount,
}) {
  const header = Number(options.hasHeaders);
  const empty = options.dropEmpty ? audit.blank : 0;
  const duplicates = length - count - empty;
  const on = (value) => (value ? 'Açık' : 'Kapalı');
  return [
    ['Kapsam', 'Ölçüm', 'Değer'],
    ['Girdi', 'Kaynak sayısı', sources?.length ?? 1],
    ['Girdi', 'İlk satır başlık', on(options.hasHeaders)],
    ['Girdi', 'Veri satırı', length - header],
    ['Girdi', 'Sütun', width],
    ['Tarama', 'Olası hassas hücre', matchingCells(audit, -1)],
    ...categories.map(({ title, flag }) => ['Tarama', title, matchingCells(audit, flag)]),
    ['Tarama', 'Kenar boşluğu olan hücre', audit.spaces],
    ['Tarama', 'Boş satır', audit.blank],
    ...categories.map(({ title, flag }) => ['Maskeleme', title, on(options.personal & flag)]),
    ['Maskeleme', 'Kurallarla eşleşen hücre', matchingCells(audit, options.personal)],
    ['Maskeleme', 'Tam sütun maskesi', options.masked.size],
    ['Temizleme', 'Kenar boşluklarını kırp', on(options.trim)],
    ['Temizleme', 'Boş satırları çıkar', on(options.dropEmpty)],
    ['Temizleme', 'Tekrarları kaldır', on(options.unique)],
    ['Temizleme', 'Çıkarılan boş satır', empty],
    ['Temizleme', 'Çıkarılan tekrar', duplicates],
    ['Çıktı', 'Veri satırı', count - header],
    ['Çıktı', 'Sütun', options.columns.length],
    ['Çıktı', 'Maskelenmemiş olası hassas hücre', pendingCount],
    ['Çıktı', 'Formül ön eki korunan hücre', protectedCount],
  ];
}
