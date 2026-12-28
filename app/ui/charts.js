// Small drawings of what a column holds, made from its profile.
import { DETECTORS } from '../engine/detect.js';
import { svg } from './dom.js';

/** Per column: how many personal cells are still open and how many are covered. */
export function careOf(table) {
  const { audit, options } = table;
  const care = new Map();
  const known = new Map(DETECTORS.map(({ flag }) => [flag, flag]));
  for (const [key, count] of audit.places) {
    const flag = known.get(key % 4096);
    const column = Math.floor(key / 4096);
    if (!flag || options.masks.has(column)) continue;
    const own = care.get(column) ?? { open: 0, settled: 0 };
    if (options.personal & flag) own.settled += count;
    else if (!(options.allowed & flag) && !options.allowedColumns.has(column)) own.open += count;
    care.set(column, own);
  }
  return care;
}

const bar = (x, y, width, height, name, opacity) =>
  svg('rect', { x: x.toFixed(2), y: y.toFixed(2), width: width.toFixed(2), height: height.toFixed(2), class: name, ...(opacity && { opacity }) });

function histogram(bins, width, height, pitch) {
  const count = width >= 24 * pitch ? 24 : 12;
  const merged = Array.from({ length: count }, (_, i) =>
    bins.slice((i * bins.length) / count, ((i + 1) * bins.length) / count).reduce((sum, own) => sum + own, 0),
  );
  const peak = Math.max(...merged, 1);
  const drawing = svg('svg', { width: count * pitch - 1, height, 'aria-hidden': 'true' });
  merged.forEach((value, i) => {
    const tall = value ? Math.max(1.5, (value / peak) * height) : 1;
    drawing.append(bar(i * pitch, height - tall, pitch - 1, tall, 'plain', value ? null : 0.35));
  });
  return drawing;
}

/** The line above a column: a histogram for ordered values, shares for repeated words, colour for personal data. */
export function headChart(own, care, width) {
  const height = 12;
  if (own.bins && own.filled) return histogram(own.bins, width, height, 6);
  const total = Math.max(1, own.filled + own.empty + own.hidden);
  const drawing = svg('svg', { width, height, 'aria-hidden': 'true' });
  const marks = [];
  if (own.hidden) marks.push(['settled', own.hidden / total]);
  if (care?.open) marks.push(['open', care.open / total]);
  const flagged = marks.map(([name, share]) => [name, Math.max(12, share * width)]);
  let room = width - flagged.reduce((sum, [, own_]) => sum + own_ + 2, 0);
  let x = 0;
  const repeated = own.top?.length && own.distinct <= own.filled / 2;
  if (room > 4 && own.filled) {
    const parts = repeated ? own.top.slice(0, 6).map(({ count }) => count) : [own.filled];
    const rest = own.filled - parts.reduce((sum, count) => sum + count, 0);
    if (rest > 0) parts.push(rest);
    // Empty cells leave the end of the line empty too.
    const usable = (room * own.filled) / (own.filled + own.empty);
    parts.forEach((count, i) => {
      const wide = Math.max(2, (count / own.filled) * usable - 2);
      if (x + wide > room) return;
      drawing.append(bar(x, 9, wide, 3, 'plain', repeated ? Math.max(0.28, 0.9 - i * 0.13).toFixed(2) : 0.45));
      x += wide + 2;
    });
  }
  x = width;
  for (const [name, wide] of flagged.reverse()) {
    drawing.append(bar(x - wide, 9, wide, 3, name));
    x -= wide + 2;
  }
  return drawing;
}

/** The same histogram at a size where single steps can be told apart. */
export function wideChart(bins, width) {
  const height = 56;
  const peak = Math.max(...bins, 1);
  const at = (i) => Math.round((i * (width + 1)) / bins.length);
  const drawing = svg('svg', { viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'none', width: '100%', height, 'aria-hidden': 'true' });
  bins.forEach((value, i) => {
    const tall = value ? Math.max(2, (value / peak) * height) : 1;
    drawing.append(bar(at(i), height - tall, at(i + 1) - at(i) - 1, tall, 'plain', value ? null : 0.35));
  });
  return drawing;
}
