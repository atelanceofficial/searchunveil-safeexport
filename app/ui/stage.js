// The body beside the table, and the lines that tie a row to its orbit.
import { OPEN, columnName, offsetOf, wholeView } from '../engine/table.js';
import { createBody } from './body/body.js';
import { isOpen, isSettled, modelOf } from './body/model.js';
import { $, h, svg } from './dom.js';
import { rowNumber } from './difference.js';
import { num } from './format.js';
import { wide } from './layers.js';

const THREADS = 8;
const NOTHING = { rows: 0, cols: 1, width: new Float32Array(0), state: new Uint8Array(0), ids: [], total: 0 };
const PAPER = { dark: [7, 9, 11], light: [248, 250, 251] };

export function createStage({ host, session, grid, onpick }) {
  const body = createBody($('#body'), { onFrame: () => drawThreads() });
  const lines = $('#threads');
  const tip = $('#tip');
  const status = $('#status');
  let table = null;
  let whole = null;
  let model = null;
  let hovered = null;
  let sha = null;

  // Lines

  const defs = svg('defs');
  lines.append(defs);
  const thread = (name, tone, stops) => {
    const gradient = svg('linearGradient', { id: name, gradientUnits: 'userSpaceOnUse' });
    for (const [offset, opacity] of stops) gradient.append(svg('stop', { offset, class: 'stop-' + tone, 'stop-opacity': opacity }));
    defs.append(gradient);
    const path = svg('path', { stroke: `url(#${name})`, opacity: 0 });
    lines.append(path);
    return { path, gradient };
  };
  const embers = Array.from({ length: THREADS }, (_, i) => thread('thread-' + i, 'ember', [[0, 1], [0.62, 0.75], [1, 0.12]]));
  const quiet = thread('thread-quiet', 'text', [[0, 0.6], [0.7, 0.4], [1, 0.08]]);

  const visible = () =>
    wide.matches && !document.body.classList.contains('paneled') && !document.body.classList.contains('expanded') && !document.body.classList.contains('reading');
  /** Row in the whole output, whatever is searched for at the moment. */
  const placeOf = (offset, id) => (session.view?.narrowed ? offsetOf(table, whole, id) : offset);
  const ringOf = (at) => Math.min(model.rows - 1, Math.floor((at * model.rows) / model.total));

  function draw({ path, gradient }, offset, id, place, strength, box) {
    const from = grid.edgeOf(offset);
    const at = from && placeOf(offset, id);
    if (!from || at < 0 || at >= model.total) return path.setAttribute('opacity', 0);
    const ring = ringOf(at) + 0.5;
    const sector = model.sectorOf(place);
    const point = body.project(ring, sector + 0.46);
    const next = body.project(ring, sector + 0.5);
    if (!point) return path.setAttribute('opacity', 0);
    const x = point[0] + box.left;
    const y = point[1] + box.top;
    const long = Math.hypot(next[0] - point[0], next[1] - point[1]) || 1;
    let tx = (next[0] - point[0]) / long;
    let ty = (next[1] - point[1]) / long;
    const far = Math.hypot(x - from.x, y - from.y);
    // The line joins its orbit from the side it arrives on.
    if ((from.x - x) * tx + (from.y - y) * ty < 0) [tx, ty] = [-tx, -ty];
    const p = (value) => value.toFixed(1);
    const words = status.getBoundingClientRect();
    if (from.y > words.top - 8 && y < words.top - 8) {
      // Rows beside the words send their line up the space between the two before it turns to the orbit.
      const lane = words.left - 20;
      const clear = words.top - 24;
      const reach = Math.hypot(x - lane, y - clear) * 0.5;
      path.setAttribute(
        'd',
        `M${p(from.x)} ${p(from.y)}H${p(lane - 16)}Q${p(lane)} ${p(from.y)} ${p(lane)} ${p(from.y - 16)}V${p(Math.min(from.y - 16, clear))}C${p(lane)} ${p(clear - reach)} ${p(x + tx * reach)} ${p(y + ty * reach)} ${p(x)} ${p(y)}`,
      );
    } else
      path.setAttribute(
        'd',
        `M${p(from.x)} ${p(from.y)}C${p(from.x + Math.min(90, far * 0.55))} ${p(from.y)} ${p(x + tx * far * 0.55)} ${p(y + ty * far * 0.55)} ${p(x)} ${p(y)}`,
      );
    for (const [name, value] of [['x1', from.x], ['y1', from.y], ['x2', x], ['y2', y]]) gradient.setAttribute(name, p(value));
    path.setAttribute('opacity', strength);
  }

  function drawThreads() {
    const box = body.canvas.getBoundingClientRect();
    const on = visible() && model?.rows && !sha;
    const open = on && !session.trial?.table ? grid.openInView().slice(0, THREADS) : [];
    embers.forEach((own, i) => {
      const at = open[i];
      const row = at && grid.rowAt(at.offset);
      if (row) draw(own, at.offset, row.id, at.place, i ? 0.55 - i * 0.05 : 1, box);
      else own.path.setAttribute('opacity', 0);
    });
    const held = on && hovered && !open.some(({ offset, place }) => offset === hovered.offset && place === hovered.place);
    if (held) draw(quiet, hovered.offset, hovered.id, hovered.place, 1, box);
    else quiet.path.setAttribute('opacity', 0);
  }

  function light(cell) {
    if (!model?.rows) return;
    if (!cell) return body.light(null);
    const ring = ringOf(placeOf(cell.offset, cell.id));
    const sector = model.sectorOf(cell.place);
    body.light((r, s) => (r === ring && s === sector ? 1 : 0));
  }

  // The body

  function sync() {
    table = session.table;
    if (!table) {
      model = whole = null;
      leave();
      body.show(NOTHING, { closed: false });
      return drawThreads();
    }
    whole = wholeView(table);
    model = modelOf(table);
    hovered = null;
    const open = table.pendingCount > 0;
    body.show(model, { closed: !open });
    if (open) {
      const first = model.state.findIndex(isOpen);
      if (first >= 0) body.face(Math.floor(first / model.rows));
    }
    drawThreads();
  }

  function tryOut(trial) {
    if (!model?.rows) return;
    const closed = !table.pendingCount;
    if (!trial?.table) {
      body.show(model, { closed });
      return drawThreads();
    }
    const next = modelOf(trial.table);
    const rings = new Map(next.ids?.map((id, ring) => [id, ring]));
    const same = next.rows === model.rows && next.total === model.total;
    const cooling = new Set();
    const dims = new Float32Array(model.rows);
    for (let ring = 0; ring < model.rows; ring++) {
      const goal = model.ids && next.ids ? rings.get(model.ids[ring]) : same ? ring : undefined;
      if (goal === undefined) {
        if (model.ids && next.ids) dims[ring] = 1;
        continue;
      }
      if (next.cols !== model.cols) continue;
      for (let sector = 0; sector < model.cols; sector++) {
        const at = sector * model.rows + ring;
        if (!isSettled(model.state[at]) && isSettled(next.state[sector * next.rows + goal])) cooling.add(at);
      }
    }
    body.show(model, { cooling, dims, closed });
    drawThreads();
  }

  // Pointing at the body

  let shown = -1;
  let found = null;
  async function describe(ring, sector) {
    const from = Math.ceil((ring * model.total) / model.rows);
    const to = Math.ceil(((ring + 1) * model.total) / model.rows);
    const place = table.options.columns.findIndex((_, i) => model.sectorOf(i) === sector);
    if (to - from > 1) {
      const open = body.stateAt(ring, sector) === OPEN;
      return { place, offset: from, title: `${num(from + 1)}–${num(to)}. satırlar`, text: open ? 'Maskelenmemiş veri var' : `${num(to - from)} satır` };
    }
    const [row] = await host.run('rows', { table, view: whole, offset: from, limit: 1 });
    if (!row) return null;
    const open = row.states[place] === OPEN;
    return {
      place,
      offset: from,
      id: row.id,
      title: row.values[place] || 'Boş',
      text: `${columnName(table, table.options.columns[place])}, ${num(rowNumber(table, row.id))}. satır${open ? ', maskelenmemiş' : ''}`,
    };
  }
  function leave() {
    if (shown < 0) return;
    shown = -1;
    found = null;
    tip.classList.remove('on');
    body.canvas.style.cursor = '';
    hovered = null;
    light(null);
    drawThreads();
  }
  // The canvas can be replaced while the page is open, so the page listens in its place.
  document.addEventListener('pointermove', async (event) => {
    const { canvas } = body;
    if (event.target !== canvas) return leave();
    if (event.pointerType === 'touch' || !model?.rows) return;
    const box = canvas.getBoundingClientRect();
    const hit = body.pick(event.clientX - box.left, event.clientY - box.top);
    if (!hit) return leave();
    const put = () => {
      const x = Math.min(innerWidth - tip.offsetWidth - 12, event.clientX + 16);
      const y = Math.min(innerHeight - tip.offsetHeight - 12, event.clientY + 16);
      tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    };
    const key = hit.col * 4096 + hit.row;
    if (key === shown) return put();
    shown = key;
    canvas.style.cursor = 'pointer';
    body.light((ring, sector) => (ring === hit.row && sector === hit.col ? 1 : 0));
    const own = await describe(hit.row, hit.col).catch(() => null);
    if (shown !== key || !own) return;
    found = own;
    tip.replaceChildren(h('b', null, own.title.slice(0, 80)), own.text);
    tip.classList.add('on');
    put();
    hovered = own.id === undefined || session.view.narrowed ? null : own;
    drawThreads();
  });
  document.addEventListener('pointerleave', leave);
  document.addEventListener('click', (event) => {
    if (event.target === body.canvas && found) onpick(found.offset, found.place);
  });

  function hold() {
    const { classList } = document.body;
    body.hold({
      layout: wide.matches ? 'wide' : 'small',
      aside: classList.contains('paneled') ? 'panel' : classList.contains('expanded') ? 'table' : null,
      typing: classList.contains('commanding'),
    });
    drawThreads();
  }

  return {
    body,
    start() {
      body.start();
      hold();
      sync();
    },
    sync,
    tryOut,
    hold,
    threads: drawThreads,
    hover(cell) {
      hovered = cell;
      light(cell);
      drawThreads();
    },
    theme(name) {
      body.theme(name === 'light', PAPER[name]);
    },
    fit() {
      body.fit();
      hold();
    },
    seal(sha256) {
      sha = sha256;
      body.seal(sha256);
      drawThreads();
    },
    get model() {
      return model;
    },
    get sha() {
      return sha;
    },
  };
}
