// How light bends around a heavy, dark body. The orbit equation u'' = 3u² − u is solved once into a table;
// drawing, clicking and pointing all look things up in it, so they agree to the pixel.

export const IMPACTS = 640;
export const ANGLES = 900;
export const SPAN = Math.PI * 3.02;
/** Rays that pass closer than this never come back (√27, in units of the mass). */
export const EDGE = Math.sqrt(27);
export const FAR = 40;
export const TURN = Math.PI * 2;

/** The table is dense around the edge, where neighbouring rays part ways. */
const impactAt = (t) => (t < 0.5 ? EDGE * (1 - (1 - 2 * t) ** 2) : EDGE + (FAR - EDGE) * (2 * t - 1) ** 2);
const placeOf = (b) =>
  b < EDGE ? 0.5 * (1 - Math.sqrt((EDGE - b) / EDGE)) : 0.5 * (1 + Math.sqrt((b - EDGE) / (FAR - EDGE)));

function solve(table, from, to) {
  const h = SPAN / (ANGLES - 1) / 2;
  for (let i = from; i < to; i++) {
    const b = Math.max(1e-3, impactAt(i / (IMPACTS - 1)));
    let u = 0;
    let v = 1 / b;
    let j = 0;
    for (; j < ANGLES; j++) {
      table[j * IMPACTS + i] = u;
      for (let k = 0; k < 2; k++) {
        const a1 = 3 * u * u - u;
        const u2 = u + (h / 2) * v;
        const b2 = v + (h / 2) * a1;
        const a2 = 3 * u2 * u2 - u2;
        const u3 = u + (h / 2) * b2;
        const b3 = v + (h / 2) * a2;
        const a3 = 3 * u3 * u3 - u3;
        const u4 = u + h * b3;
        const b4 = v + h * a3;
        u += (h / 6) * (v + 2 * b2 + 2 * b3 + b4);
        v += (h / 6) * (a1 + 2 * a2 + 2 * a3 + (3 * u4 * u4 - u4));
      }
      if (u > 1 || u < -0.15) break;
    }
    // Swallowed or gone for good: the rest of the path is constant.
    const end = u > 1 ? 1 : -0.15;
    for (j++; j < ANGLES; j++) table[j * IMPACTS + i] = end;
  }
}

let shared = null;
/** One table for the whole page. About 20 ms of work, done on first use. */
export function lightTable() {
  if (!shared) {
    shared = new Float32Array(IMPACTS * ANGLES);
    solve(shared, 0, IMPACTS);
  }
  return shared;
}

/** Inverse distance reached after turning by `phi`, for a ray aimed `b` away from the centre. */
function reach(b, phi) {
  const table = lightTable();
  const x = Math.min(placeOf(Math.min(b, FAR)) * (IMPACTS - 1), IMPACTS - 1.001);
  const y = Math.min((phi / SPAN) * (ANGLES - 1), ANGLES - 1.001);
  const i = x | 0;
  const j = y | 0;
  const fx = x - i;
  const fy = y - j;
  const at = j * IMPACTS + i;
  return (
    (table[at] * (1 - fx) + table[at + 1] * fx) * (1 - fy) +
    (table[at + IMPACTS] * (1 - fx) + table[at + IMPACTS + 1] * fx) * fy
  );
}

/** Where on the sky a point at distance `r` appears: the impact parameter of the ray that finds it. */
function impactOf(r, phi) {
  let low = 0;
  let high = FAR;
  for (let i = 0; i < 30; i++) {
    const middle = (low + high) / 2;
    if (reach(middle, phi) > 1 / r) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}
/** Seen from straight above, every orbit is a circle. */
export const faceOn = (r) => impactOf(r, Math.PI / 2);

/**
 * `view` is a pose: { inc, roll, spin, s (pixels per unit), cx, cy, rin, rout }.
 * `rho` counts orbits from the outside in, `az` counts sectors; both may be fractions.
 */
export function project(view, rows, cols, rho, az, order = 0) {
  const r = view.rout - (rho * (view.rout - view.rin)) / rows;
  const psi = (az / cols) * TURN + view.spin;
  const ci = Math.cos(view.inc);
  const si = Math.sin(view.inc);
  const phi = Math.acos(Math.max(-1, Math.min(1, -Math.sin(psi) * si)));
  let angle = Math.atan2(Math.sin(psi) * ci, Math.cos(psi));
  let turned = phi;
  if (order) {
    // The light that went around the back arrives from the opposite side.
    turned = TURN - phi;
    angle += Math.PI;
  }
  const b = impactOf(r, turned);
  const x = b * Math.cos(angle);
  const y = b * Math.sin(angle);
  const c = Math.cos(view.roll);
  const s = Math.sin(view.roll);
  return [view.cx + (c * x - s * y) * view.s, view.cy - (s * x + c * y) * view.s];
}

/** The orbit and sector under a pixel, or null. */
export function pick(view, rows, cols, px, py) {
  let x = (px - view.cx) / view.s;
  let y = -(py - view.cy) / view.s;
  const c = Math.cos(view.roll);
  const s = Math.sin(view.roll);
  [x, y] = [c * x + s * y, -s * x + c * y];
  const b = Math.hypot(x, y);
  if (!b) return null;
  const ca = x / b;
  const sa = y / b;
  const ci = Math.cos(view.inc);
  const si = Math.sin(view.inc);
  const start = Math.atan2(ci, -sa * si);
  const step = (view.rout - view.rin) / rows;
  for (let order = 0; order < 2; order++) {
    const phi = start + order * Math.PI;
    const u = reach(b, phi);
    if (u > 0.5 || u < 0.012) return null;
    const rho = (view.rout - 1 / u) / step;
    if (rho < 0 || rho >= rows) continue;
    const psi = Math.atan2(Math.sin(phi) * sa * ci - Math.cos(phi) * si, Math.sin(phi) * ca);
    const az = ((((psi - view.spin) % TURN) + TURN) % TURN) / TURN;
    return { row: rho | 0, col: Math.min(cols - 1, (az * cols) | 0), order };
  }
  return null;
}
