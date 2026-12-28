// The same body as a line drawing, for devices without a graphics chip. Same geometry, same states.
import { EDGE, TURN, project } from './geometry.js';

const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const css = (c) => `rgb(${c[0]},${c[1]},${c[2]})`;

export function createLines(canvas) {
  const pen = canvas.getContext('2d', { alpha: false });
  let width = 0;
  let height = 0;
  return {
    kind: 'lines',
    canvas,
    ready: true,
    cost: () => null,
    resize(w, h) {
      if (w === width && h === height) return;
      width = canvas.width = w;
      height = canvas.height = h;
    },
    draw(scene, k) {
      const { view, rows, cols, cell, extra, day, paper, reveal, show, seal, rays } = scene;
      const ink = day ? [22, 34, 41] : [226, 234, 238];
      const mint = day ? [12, 107, 78] : [104, 214, 169];
      const ember = day ? [205, 62, 6] : [255, 119, 57];
      pen.setTransform(1, 0, 0, 1, 0, 0);
      pen.globalAlpha = 1;
      pen.fillStyle = css(paper);
      pen.fillRect(0, 0, width, height);
      pen.setTransform(k, 0, 0, k, 0, 0);
      pen.globalAlpha = show;
      pen.lineCap = 'round';
      const steps = Math.max(4, Math.ceil(132 / cols));
      const seen = Math.min(rows, Math.ceil(reveal * 1.1 * rows));

      // Every stream is a soft band with one fine bright line in it.
      const strands = (order) => {
        for (let row = 0; row < seen; row++) {
          // All of the band first: drawn piece by piece it would cut its own line into dashes.
          const bands = [];
          const cores = [];
          for (let col = 0; col < cols; col++) {
            const at = (col * rows + row) * 4;
            const heat = Math.max(0, cell[at + 1]);
            const warm = Math.max(0, -cell[at + 1]);
            const stay = 1 - extra[at];
            const glow = day ? ink : mix(ink, [255, 226, 196], (row / rows) ** 2 * 0.55);
            let tone = mix(glow, mint, cell[at + 2]);
            tone = mix(tone, ember, Math.min(1, Math.max(warm * 1.4, heat)));
            tone = mix(tone, day ? [0, 0, 0] : [255, 255, 255], cell[at + 3] * 0.7);
            let from = null;
            for (let i = 0; i <= steps; i++) {
              const share = i / steps;
              const az = col + share;
              const here = project(view, rows, cols, row + 0.5, az, order);
              // Of the light bent around the far side only the arc below the horizon stands clear of the disk.
              if (from && (!order || here[1] > view.cy)) {
                const pinch = Math.min(1, Math.min(share, 1 - share + 1 / steps) * 4 + 0.12);
                const w = (0.035 + (Math.max(cell[at], view.close * 0.3) - 0.035) * pinch) * (1 - heat * 0.8);
                const a = project(view, rows, cols, row + 0.5 - w, az, order);
                const b = project(view, rows, cols, row + 0.5 + w, az, order);
                const thick = Math.hypot(a[0] - b[0], a[1] - b[1]);
                const psi = (az / cols) * TURN + view.spin;
                // The side that turns toward the eye is brighter.
                const near = 0.5 - 0.5 * Math.cos(psi) * (1 - view.close * 0.6);
                const force = Math.min(1, (order ? 0.2 : 0.2 + near * 0.68 + cell[at + 2] * 0.16 + cell[at + 3] * 0.4) * (0.12 + 0.88 * stay));
                if (thick > 2.2) bands.push([from, here, Math.min(thick * 0.86, 8), mix(paper, tone, force * (day ? 0.3 : 0.24))]);
                cores.push([from, here, Math.max(0.6, Math.min(thick * 0.34, 1.7)), mix(paper, tone, force)]);
              }
              from = here;
            }
          }
          for (const [from, here, size, color] of [...bands, ...cores]) {
            pen.strokeStyle = css(color);
            pen.lineWidth = size;
            pen.beginPath();
            pen.moveTo(from[0], from[1]);
            pen.lineTo(here[0], here[1]);
            pen.stroke();
          }
        }
      };
      /** The near half of the disk hides what lies behind it. */
      const cover = () => {
        const count = 96;
        pen.fillStyle = css(paper);
        pen.globalAlpha = show * 0.92;
        pen.beginPath();
        for (const rho of [0, seen])
          for (let i = 0; i <= count; i++) {
            const [x, y] = project(view, rows, cols, rho, (i / count) * cols);
            if (i) pen.lineTo(x, y);
            else pen.moveTo(x, y);
          }
        pen.fill('evenodd');
        pen.globalAlpha = show;
      };

      strands(1);
      pen.fillStyle = day ? '#e9eef0' : '#000';
      pen.beginPath();
      pen.arc(view.cx, view.cy, EDGE * view.s, 0, TURN);
      pen.fill();
      pen.strokeStyle = css(mix(paper, ink, 0.8));
      pen.lineWidth = 1.2;
      pen.stroke();
      if (seen) cover();
      strands(0);

      // Open data burns: loose strands around the place it was torn from.
      pen.globalCompositeOperation = day ? 'source-over' : 'lighter';
      for (let e = 0; e < scene.embers.length; e += 3) {
        const [row, col, heat] = scene.embers.slice(e, e + 3);
        if (row >= seen) continue;
        const unit = 0.486 / ((view.rout - view.rin) / rows);
        for (let j = 0; j < 9; j++) {
          const side = (j - 4) / 4;
          pen.beginPath();
          for (let i = 0; i <= 26; i++) {
            const t = i / 26;
            const swell = Math.sin(Math.PI * Math.min(1, t * 1.06) ** 1.5) * heat * unit;
            const wave = Math.sin(t * 7 + j * 1.9) * 0.35 + Math.sin(t * 13 + j) * 0.16;
            const p = project(view, rows, cols, row + 0.5 + (side * 0.95 + wave) * swell, col + 0.04 + t * 0.92);
            if (i) pen.lineTo(p[0], p[1]);
            else pen.moveTo(p[0], p[1]);
          }
          pen.strokeStyle = css(ember);
          pen.globalAlpha = show * heat * (0.75 - Math.abs(side) * 0.45);
          pen.lineWidth = 1.6 - Math.abs(side) * 0.8;
          pen.stroke();
        }
      }
      pen.globalCompositeOperation = 'source-over';
      pen.globalAlpha = show;

      if (seal > 0.001 && rays) {
        const rim = Math.hypot(...project(view, rows, cols, 0, 0).map((v, i) => v - [view.cx, view.cy][i])) / view.s;
        pen.strokeStyle = css(ink);
        pen.lineWidth = 1.2;
        for (let i = 0; i < 64; i++) {
          const angle = ((i + 0.5) / 64) * TURN - Math.PI / 2;
          const from = (rim + 0.4) * view.s;
          const to = from + (0.16 + 1.3 * rays[i]) * seal * view.s;
          pen.beginPath();
          pen.moveTo(view.cx + Math.cos(angle) * from, view.cy + Math.sin(angle) * from);
          pen.lineTo(view.cx + Math.cos(angle) * to, view.cy + Math.sin(angle) * to);
          pen.stroke();
        }
      }
      pen.globalAlpha = 1;
    },
    destroy() {},
  };
}
