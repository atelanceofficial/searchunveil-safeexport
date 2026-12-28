// The closed body as a drawing that needs no script: printed on the certificate and on the locked page.
import { EDGE, TURN, faceOn } from './geometry.js';

const RIN = 4.5;
const ROUT = 7.2;
const round = (value) => Math.round(value * 100) / 100;

export const raysOf = (sha256) => Float32Array.from({ length: 64 }, (_, i) => (parseInt(sha256?.[i] ?? '0', 16) || 0) / 15);

function arc(radius, from, to) {
  const point = (angle) => `${round(Math.cos(angle) * radius)} ${round(Math.sin(angle) * radius)}`;
  return `M${point(from)}A${round(radius)} ${round(radius)} 0 ${to - from > Math.PI ? 1 : 0} 1 ${point(to)}`;
}

/**
 * `model` is { rows, cols, state } as made by model.js; leave it out for a plain ring. The drawing leaves the page, so
 * it shows which cells are masked and never how large a value is.
 * Colours come from the page: --muhur-ink, --muhur-mint and --muhur-core.
 */
export function sealSvg({ model, sha256, title = 'Mühür', size = 640 } = {}) {
  const unit = size / 2 / (faceOn(ROUT) + 0.4 + 1.46 + 0.12);
  const rows = model?.rows ?? 21;
  const cols = model?.cols ?? 1;
  const quiet = new Map();
  const mint = new Map();
  for (let row = 0; row < rows; row++) {
    const middle = ROUT - ((row + 0.5) * (ROUT - RIN)) / rows;
    const step = (ROUT - RIN) / rows;
    const radius = faceOn(middle) * unit;
    const depth = (row + 0.5) / rows;
    const thick = round(Math.max(0.35, 0.385 * step * unit));
    for (let col = 0; col < cols; col++) {
      const at = col * rows + row;
      const state = model ? model.state[at] : 1;
      if (!state) continue;
      const gap = cols > 1 ? 0.018 : 0;
      const from = (col / cols) * TURN - Math.PI / 2 + gap;
      const to = ((col + 1) / cols) * TURN - Math.PI / 2 - gap;
      const kind = state === 2 || state === 3 ? mint : quiet;
      const key = thick + '|' + round(0.42 + 0.5 * depth * depth);
      const path = cols === 1 ? arc(radius, from, from + TURN / 2) + arc(radius, from + TURN / 2, from + TURN) : arc(radius, from, to);
      kind.set(key, (kind.get(key) ?? '') + path);
    }
  }
  const strokes = (map, color) =>
    [...map]
      .map(([key, path]) => {
        const [thick, force] = key.split('|');
        return `<path d="${path}" stroke="var(${color})" stroke-width="${thick}" opacity="${force}"/>`;
      })
      .join('');
  let rays = '';
  if (sha256) {
    const rim = faceOn(ROUT) + 0.4;
    for (const [i, value] of raysOf(sha256).entries()) {
      const angle = ((i + 0.5) / 64) * TURN - Math.PI / 2;
      const from = rim * unit;
      const to = (rim + 0.16 + 1.3 * value) * unit;
      rays += `M${round(Math.cos(angle) * from)} ${round(Math.sin(angle) * from)}L${round(Math.cos(angle) * to)} ${round(Math.sin(angle) * to)}`;
    }
  }
  const half = size / 2;
  const core = round(EDGE * unit);
  return (
    `<svg class="muhur" viewBox="${-half} ${-half} ${size} ${size}" role="img" aria-label="${title}" fill="none" xmlns="http://www.w3.org/2000/svg">` +
    strokes(quiet, '--muhur-ink') +
    strokes(mint, '--muhur-mint') +
    `<circle r="${core}" fill="var(--muhur-core)"/><circle r="${round(core + 1.6)}" stroke="var(--muhur-ink)" stroke-width=".9"/>` +
    (rays && `<path d="${rays}" stroke="var(--muhur-ink)" stroke-width="1.15" stroke-linecap="round"/>`) +
    '</svg>'
  );
}
