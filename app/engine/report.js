// What was checked and changed, as counts and rules only: no cell values, no file names.
import { DETECTORS } from './detect.js';
import { countHits } from './table.js';

const yesNo = (value) => (value ? 'Evet' : 'Hayır');

export function controlReport(table) {
  const { audit, options, length, count, width, sources, protectedCount, pendingCount, maskedCount, allowedCount } = table;
  const above = (sources ?? [table]).reduce((sum, own) => sum + (own.above ?? 0), 0);
  const header = Number(options.hasHeaders);
  const hidden = options.columns.filter((column) => options.masks.has(column)).length;
  return [
    ['Bölüm', 'Konu', 'Değer'],
    ['Girdi', 'Dosya sayısı', sources?.length ?? 1],
    ['Girdi', 'Başlığın üstünde bırakılan satır', above],
    ['Girdi', 'İlk satır başlık', yesNo(options.hasHeaders)],
    ['Girdi', 'Veri satırı', length - header],
    ['Girdi', 'Sütun', width],
    ['Tarama', 'Olası kişisel veri', countHits(audit, -1)],
    ...DETECTORS.map(({ title, flag }) => ['Tarama', title, countHits(audit, flag)]),
    ['Tarama', 'Serbest metin sütunu', table.prose.length],
    ['Tarama', 'Kenar boşluğu olan hücre', audit.spaces],
    ['Tarama', 'Boş satır', audit.blank],
    ...DETECTORS.map(({ title, flag }) => ['Maskeleme', title, options.personal & flag ? 'Maskelendi' : 'Maskelenmedi']),
    ['Maskeleme', 'Tümü maskelenen sütun', hidden],
    ['Temizleme', 'Kenar boşluklarını kırp', yesNo(options.trim)],
    ['Temizleme', 'Boş satırları çıkar', yesNo(options.dropEmpty)],
    ['Temizleme', 'Tekrar eden satırları çıkar', yesNo(options.unique || options.uniqueBy)],
    ['Temizleme', 'Çıkarılan satır', length - count],
    ['Çıktı', 'Veri satırı', count - header],
    ['Çıktı', 'Sütun', options.columns.length],
    ['Çıktı', 'Maskelenen hücre', maskedCount],
    ['Çıktı', 'Maskelenmemiş olası kişisel veri', pendingCount],
    ['Çıktı', 'Bilerek açık bırakılan hücre', allowedCount],
    ['Çıktı', 'Formül gibi başlayan hücre', protectedCount],
  ];
}
