// Keeps the body in step with the table: what it shows, how it is held, and when it may rest.
import { TURN, faceOn, pick, project } from './geometry.js';
import { createGl } from './gl.js';
import { createLines } from './lines.js';
import { isOpen, isSettled } from './model.js';
import { raysOf } from './seal.js';
import { EMBERS } from './shaders.js';

const stillness = matchMedia('(prefers-reduced-motion: reduce)');
const swing = (t) => (t < 0.5 ? 16 * t ** 5 : 1 - (-2 * t + 2) ** 5 / 2);
const linear = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const RATES = [5, 3.2, 2.6, 14];
const DIM_RATE = 7;
const REST = 12000;

const OPEN_VIEW = { inc: 1.2, roll: -0.32, close: 0, rin: 4.8, rout: 15 };
const CLOSED_VIEW = { inc: 0, roll: 0, close: 1, rin: 4.5, rout: 7.2 };

/** How the body is held in the space it has been given. */
function poseOf({ width: w, height: h, layout, closed, sealed, aside, typing }) {
  if (layout === 'wide') {
    const size = Math.min(1.5, Math.max(0.74, Math.min((w - 56) / 640, (h + 96) / 900)));
    // Beside a panel it stands next to the title, above a widened table next to the command.
    if (aside) {
      const [s, x, y] = aside === 'panel' ? [6.2, 144, 158] : [4.4, 78, 126];
      return closed ? { ...CLOSED_VIEW, s: s * (sealed ? 0.98 : 1.16), cx: w - x, cy: y } : { ...OPEN_VIEW, s, cx: w - x, cy: y };
    }
    if (!closed) return { ...OPEN_VIEW, s: 31 * size, cx: 72 + 497 * size, cy: (h + 96) * 0.4745 };
    const half = Math.min((w - 144) / 2, (h - 128) / 2);
    const s = half / (sealed ? faceOn(7.2) + 1.92 : faceOn(7.2) + 0.2);
    return { ...CLOSED_VIEW, s, cx: (104 + w - 40) / 2, cy: 96 + (h - 216) / 2 };
  }
  // The picture above the table. It starts below the header, whatever its size.
  const size = Math.min(1.5, Math.max(1, w / 460), (h - 56) / 272);
  if (closed) return { ...CLOSED_VIEW, s: (sealed ? 8.8 : 10) * size, cx: w - 98 * size, cy: 62 + 108 * size };
  return typing
    ? { ...OPEN_VIEW, roll: -0.3, s: 8.6 * size, cx: w - 34 * size, cy: 62 + 180 * size }
    : { ...OPEN_VIEW, roll: -0.3, s: 12.5 * size, cx: w - 40 * size, cy: 62 + 142 * size };
}

export function createBody(canvas, { onFrame } = {}) {
  let painter = null;
  let rows = 0;
  let cols = 1;
  let ids = null;
  let cell = new Float32Array(0);
  let cellGoal = cell;
  let extra = cell;
  let extraGoal = cell;
  let state = new Uint8Array(0);
  const view = { ...OPEN_VIEW, spin: 0, s: 30, cx: 0, cy: 0 };
  let spin = 0;
  let from = null;
  let to = null;
  let travel = 1;
  let pace = 1.7;
  const held = { layout: 'wide', width: 0, height: 0, closed: false, sealed: false, aside: null, typing: false };
  let day = 0;
  let paper = [7, 9, 11];
  let background = paper.map(linear);
  let time = 40;
  let speed = 1;
  let touched = 0;
  let reveal = 0;
  let revealGoal = 1;
  let show = 0;
  let seal = 0;
  let rays = null;
  let frame = 0;
  let last = 0;
  let skip = false;
  let scale = 1;
  let slow = 0;
  let visible = true;
  /** The page gives the body no room at the moment. */
  let asleep = false;
  let dirty = true;

  function start() {
    if (painter) return;
    try {
      painter = createGl(canvas) ?? createLines(canvas);
    } catch {
      // A canvas keeps its first kind of context, so the drawing gets a fresh one.
      painter = createLines(renew());
    }
    fit();
  }
  function renew() {
    const next = canvas.cloneNode();
    canvas.replaceWith(next);
    canvas = next;
    return next;
  }
  function useLines() {
    painter?.destroy();
    painter = createLines(renew());
    fit();
    wake();
  }
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    useLines();
  });

  function density() {
    const own = window.devicePixelRatio || 1;
    if (painter?.kind === 'lines') return Math.min(2.5, Math.max(1, own));
    return Math.min(2.5, Math.max(2, own)) * scale;
  }
  function fit() {
    held.width = canvas.clientWidth;
    held.height = canvas.clientHeight;
    asleep = !held.width || !held.height;
    if (!painter || asleep) return;
    const k = density();
    painter.resize(Math.round(held.width * k), Math.round(held.height * k));
    dirty = true;
  }

  function settle(jump) {
    const goal = poseOf(held);
    if (jump || stillness.matches || !painter) {
      Object.assign(view, goal);
      travel = 1;
      from = to = null;
    } else {
      from = { ...view };
      to = goal;
      travel = 0;
    }
    dirty = true;
    wake();
  }

  function ease(now, goal, stride, offset, rate, dt) {
    const step = 1 - Math.exp(-dt * rate);
    let moved = false;
    for (let i = offset; i < now.length; i += stride) {
      const gap = goal[i] - now[i];
      if (!gap) continue;
      now[i] = Math.abs(gap) < 0.004 ? goal[i] : now[i] + gap * step;
      moved = true;
    }
    return moved;
  }
  function jumpToGoal() {
    cell.set(cellGoal);
    extra.set(extraGoal);
    reveal = revealGoal;
    show = 1;
    seal = held.sealed ? 1 : 0;
    view.spin = spin;
  }

  function embers() {
    const list = [];
    for (let i = 0; i < rows * cols; i++) if (cell[i * 4 + 1] > 0.003) list.push(i % rows, Math.floor(i / rows), cell[i * 4 + 1]);
    return list;
  }

  function tick(t) {
    frame = 0;
    if (!painter || !visible || asleep) return;
    try {
      if (!painter.ready) return wake();
    } catch {
      return useLines();
    }
    const dt = Math.min(0.05, (t - last) / 1000 || 0.016);
    last = t;
    let moving = false;
    if (stillness.matches) jumpToGoal();
    else {
      if (travel < 1) {
        travel = Math.min(1, travel + dt / pace);
        const e = swing(travel);
        for (const key in to) view[key] = from[key] + (to[key] - from[key]) * e;
        moving = true;
      }
      const turn = spin - view.spin;
      if (Math.abs(turn) > 0.0005) {
        view.spin += turn * (1 - Math.exp(-dt * 3.4));
        moving = true;
      }
      for (let i = 0; i < 4; i++) if (ease(cell, cellGoal, 4, i, RATES[i], dt)) moving = true;
      if (ease(extra, extraGoal, 4, 0, DIM_RATE, dt)) moving = true;
      const toward = (value, goal, step) => {
        if (value === goal) return value;
        moving = true;
        return value < goal ? Math.min(goal, value + step) : Math.max(goal, value - step);
      };
      reveal = toward(reveal, revealGoal, dt / 1.5);
      show = toward(show, 1, dt / 0.7);
      seal = toward(seal, held.sealed && travel > 0.55 ? 1 : 0, dt / (held.sealed ? 1.3 : 0.35));
    }
    const flows = painter.kind === 'gl' && !stillness.matches;
    const wanted = flows && t - touched < REST ? 1 : 0;
    speed += (wanted - speed) * (1 - Math.exp(-dt * 0.9));
    if (Math.abs(wanted - speed) < 0.01) speed = wanted;
    if (flows) time += dt * speed;
    const drifting = flows && speed > 0;

    const spent = painter.cost(t);
    if (spent !== null) judge(spent);
    // When only the flow is moving, every other frame is enough.
    skip = !moving && !dirty && drifting && !skip;
    if ((moving || dirty || drifting) && !skip) {
      dirty = false;
      painter.draw(
        { view, rows: Math.max(1, rows), cols, cell: rows ? cell : EMPTY, extra: rows ? extra : EMPTY, embers: embers(), time, day, background, paper, reveal: rows ? reveal : 0, show: show * show * (3 - 2 * show), seal, rays },
        density(),
      );
      if (moving) onFrame?.();
    }
    if (moving || drifting || dirty) wake();
  }
  const EMPTY = new Float32Array(64);

  /** Lowers the resolution on weak graphics chips before giving up on them. */
  function judge(ms) {
    if (ms < 34) {
      slow = 0;
      return;
    }
    if (++slow < 3) return;
    slow = 0;
    if (scale > 0.45) {
      scale *= 0.7;
      fit();
    } else if (ms > 90) useLines();
  }

  function wake() {
    if (!frame && visible && !asleep) frame = requestAnimationFrame(tick);
  }
  /** People are around: let the streams flow for a while. */
  function touch() {
    touched = performance.now();
    if (speed < 1) wake();
  }
  document.addEventListener('visibilitychange', () => {
    visible = !document.hidden;
    if (visible) touch();
  });
  for (const type of ['pointermove', 'pointerdown', 'keydown', 'wheel'])
    document.addEventListener(type, touch, { passive: true, capture: true });

  /** Turns the column that matters toward the table. */
  function face(sector) {
    const goal = Math.PI - ((sector + 0.5) / cols) * TURN;
    spin = view.spin + ((((goal - view.spin + Math.PI) % TURN) + TURN) % TURN) - Math.PI;
    if (stillness.matches) view.spin = spin;
    dirty = true;
    wake();
  }

  return {
    get kind() {
      return painter?.kind ?? null;
    },
    get rows() {
      return rows;
    },
    get cols() {
      return cols;
    },
    start() {
      start();
      settle(true);
    },
    theme(isDay, color) {
      day = isDay ? 1 : 0;
      paper = color;
      background = color.map(linear);
      dirty = true;
      wake();
    },
    fit() {
      fit();
      settle(true);
    },
    /** `cooling` marks cells a pending command would settle, `dims` rings it would leave out. */
    show(model, { cooling, dims, lights, closed } = {}) {
      const same = model.rows === rows && model.cols === cols;
      const size = model.rows * model.cols * 4;
      const goal = new Float32Array(size);
      const beyond = new Float32Array(size);
      const open = [];
      for (let i = 0; i < size / 4; i++) {
        const own = model.state[i];
        goal[i * 4] = model.width[i];
        if (isOpen(own)) open.push(i);
        if (isSettled(own)) goal[i * 4 + 2] = 1;
        if (lights) goal[i * 4 + 3] = lights[i];
        if (dims) beyond[i * 4] = dims[i % model.rows];
      }
      // Only a few places can burn as flames; the rest glow in their own stream.
      const flames = new Set();
      for (let i = 0; i < Math.min(EMBERS, open.length); i++) flames.add(open[Math.floor(((i + 0.5) * open.length) / Math.min(EMBERS, open.length))]);
      for (const i of open) goal[i * 4 + 1] = flames.has(i) ? 1 : -1;
      if (cooling)
        for (const i of cooling) {
          goal[i * 4 + 1] = goal[i * 4 + 1] < 0 ? 0 : goal[i * 4 + 1] * 0.42;
          goal[i * 4 + 2] = 1;
        }
      if (!same) {
        const next = new Float32Array(size);
        const old = new Map(ids?.map((id, ring) => [id, ring]));
        for (let ring = 0; ring < model.rows; ring++) {
          const before = model.ids && old.size && model.cols === cols ? old.get(model.ids[ring]) : undefined;
          if (before === undefined) continue;
          for (let col = 0; col < model.cols; col++)
            for (let k = 0; k < 4; k++) next[(col * model.rows + ring) * 4 + k] = cell[(col * rows + before) * 4 + k];
        }
        cell = next;
        extra = new Float32Array(size);
        if (model.cols !== cols) {
          cols = model.cols;
          rows = model.rows;
          face(cols - 1);
          view.spin = spin;
        }
        rows = model.rows;
        if (reveal > 0.6) reveal = 0.6;
      }
      ids = model.ids;
      state = model.state;
      cellGoal = goal;
      extraGoal = beyond;
      if (closed !== undefined && closed !== held.closed) {
        held.closed = closed;
        pace = 1.7;
        settle(false);
      }
      dirty = true;
      wake();
    },
    light(lights) {
      for (let i = 0; i < rows * cols; i++) cellGoal[i * 4 + 3] = lights ? lights(i % rows, Math.floor(i / rows)) : 0;
      dirty = true;
      wake();
    },
    hold(change) {
      let changed = false;
      for (const key in change)
        if (held[key] !== change[key]) {
          held[key] = change[key];
          changed = true;
        }
      if (!changed) return;
      pace = 'aside' in change || 'typing' in change ? 0.75 : 1.2;
      settle('layout' in change);
    },
    face,
    /** Real reading progress: orbits appear as the file is read. */
    progress(share) {
      revealGoal = share ?? 1;
      wake();
    },
    seal(sha256) {
      if (sha256) {
        rays = raysOf(sha256);
        seal = 0;
      }
      if (held.sealed === !!sha256) return wake();
      held.sealed = !!sha256;
      pace = 1.1;
      settle(false);
    },
    stateAt: (ring, sector) => state[sector * rows + ring],
    project(ring, sector) {
      if (!rows || !painter) return null;
      return project(view, rows, cols, ring, sector);
    },
    pick: (x, y) => (rows && painter ? pick(view, rows, cols, x, y) : null),
    get canvas() {
      return canvas;
    },
    get settled() {
      return travel >= 1;
    },
    redraw() {
      dirty = true;
      wake();
    },
  };
}
