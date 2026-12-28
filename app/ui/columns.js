// "Sütunlar": which columns leave with the copy, in which order, and how openly.
import { plain } from '../engine/text.js';
import { MASK_MODES } from '../engine/mask.js';
import { columnName, outputType } from '../engine/table.js';
import { h, icon, redraw, select, toggle } from './dom.js';
import { num, typeLabel } from './format.js';
import { panel, toast } from './layers.js';

const LINE = 56;
const SPARE = 4;
const MODES = [['', 'Maske yok'], ...MASK_MODES.map(({ key, title }) => [key, title])];
/** The same choices in as few letters as possible, each with its explanation. */
export const SHORT_MODES = [['', 'Yok'], ...MASK_MODES.map(({ key, title, note }) => [key, title.replace(/ (?:maskele|göster|ver)$/, ''), note])];

export const OPEN_HEADING = 'Başlıkta kişisel veri olabilir';

/** `masks` with one column changed. */
export function withMask(options, column, mode) {
  const masks = new Map(options.masks);
  if (mode) masks.set(column, mode);
  else masks.delete(column);
  return { ...options, masks };
}
/** Years, codes and numbers of things are names: nobody adds them up. */
const NAME = /(?:^| )(?:yil|yili|kod|kodu|no|nosu|numara|numarasi|id|year|code)$/;
export const isName = (type, name) => !!type.years || (!type.unit && NAME.test(plain(name)));
export const addsUp = (type, name) => type.kind === 'number' && type.unit !== '%' && !isName(type, name);

export const withoutColumn = (options, column) => ({ ...options, columns: options.columns.filter((own) => own !== column) });

export function columnsPanel(app) {
  const { session } = app;
  const list = h('div', { class: 'column-list', role: 'list', 'aria-label': 'Sütunlar' });
  const top = h('div');
  const sizes = new ResizeObserver(() => drawList(false));
  const own = panel({
    key: 'columns',
    title: 'Sütunlar',
    body: [top, list],
    foot: [
      h('button', { type: 'button', class: 'link', onclick: () => showAll() }, 'Tümünü göster'),
      h('button', { type: 'button', class: 'link', onclick: () => keepFirst() }, 'İlki dışındakileri gizle'),
    ],
    opener: document.getElementById('columns'),
    onclose: () => sizes.disconnect(),
  });
  const aside = own.body.parentElement;
  let order = [];
  let live = new Map();
  let drag = null;
  /** The column that has just been moved with the keyboard stays in sight. */
  let follow = null;

  /** Shown columns in their order, then the hidden ones in file order. */
  const arranged = () => {
    const { options, table } = session;
    const shown = new Set(options.columns);
    return [...options.columns, ...Array.from({ length: table.width }, (_, column) => column).filter((column) => !shown.has(column))];
  };
  const isShown = (column) => session.options.columns.includes(column);
  function showAll() {
    app.change({ patch: (before) => ({ ...before, columns: [...before.columns, ...order.filter((column) => !before.columns.includes(column))] }) }, { quiet: true });
  }
  function keepFirst() {
    app.change({ patch: (before) => ({ ...before, columns: before.columns.slice(0, 1) }) }, { quiet: true });
  }
  function flip(column, on, box) {
    if (!on && session.options.columns.length === 1) {
      box.checked = true;
      return toast('En az bir sütun görünür kalmalı');
    }
    // A column that comes back takes its place in the file again.
    app.change(
      {
        patch: (before) => {
          if (!on) return withoutColumn(before, column);
          const columns = [...before.columns];
          const next = columns.findIndex((own_) => own_ > column);
          columns.splice(next < 0 ? columns.length : next, 0, column);
          return { ...before, columns };
        },
      },
      { quiet: true },
    );
  }
  function reorder(from, to) {
    const { columns } = session.options;
    const last = columns.length - 1;
    const goal = Math.max(0, Math.min(last, to));
    if (from > last || goal === from) return draw();
    const next = [...columns];
    next.splice(goal, 0, ...next.splice(from, 1));
    app.change({ patch: (before) => ({ ...before, columns: next.filter((column) => before.columns.includes(column)) }) }, { quiet: true });
  }

  function line(column, i) {
    const { table, options, file } = session;
    const shown = isShown(column);
    const name = columnName(table, column);
    const { box } = toggle({ label: name, on: shown, change: (on) => flip(column, on, box) });
    box.dataset.key = `show-${column}`;
    box.setAttribute('aria-label', `${name}: çıktıda göster`);
    const origin = session.headers?.[column];
    const facts = table.openHeadings?.includes(column)
      ? h('small', { class: 'open', title: OPEN_HEADING }, OPEN_HEADING)
      : h('small', null, [typeLabel(outputType(table, column)), origin && options.hasHeaders && origin.trim() !== name && origin !== `Sütun ${column + 1}` && `dosyada ${origin.trim() || 'adsız'}`].filter(Boolean).join(', '));
    const words = [h('span', null, name), facts];
    const title = shown
      ? h('button', { type: 'button', class: 'column-open', title: 'Sütun menüsünü aç', 'aria-haspopup': 'dialog', data: { key: `name-${column}` }, onclick: ({ currentTarget }) => app.columnMenu.show(column, currentTarget) }, words)
      : h('div', { class: 'column-open' }, words);
    const mask = select({
      label: `${name} maskesi`,
      options: innerWidth < 360 ? SHORT_MODES : MODES,
      value: options.masks.get(column) ?? '',
      change: (mode) => app.change({ patch: (before) => withMask(before, column, mode) }, { quiet: true }),
    });
    mask.disabled = !shown;
    mask.dataset.key = `mask-${column}`;
    const grip = h(
      'button',
      {
        type: 'button',
        class: 'grip',
        disabled: !shown || options.columns.length < 2,
        'aria-label': `${name} sütununu taşı. Yukarı ve aşağı oklarla sırası değişir.`,
        title: 'Sürükleyerek sırala',
        data: { key: `grip-${column}` },
        onkeydown(event) {
          const by = { ArrowUp: -1, ArrowDown: 1 }[event.key];
          if (!by) return;
          event.preventDefault();
          follow = column;
          reorder(i, i + by);
        },
        onpointerdown: (event) => lift(event, column, i),
      },
      icon('drag'),
    );
    const row = h(
      'div',
      { class: 'column-line' + (shown ? '' : ' off') + (file && options.masks.has(column) ? ' masked' : ''), role: 'listitem', 'aria-setsize': order.length, 'aria-posinset': i + 1, data: { column } },
      grip,
      title,
      h('span', { class: 'select quiet' }, mask, icon('down')),
      box,
    );
    row.style.transform = `translateY(${i * LINE}px)`;
    return row;
  }

  function lift(event, column, from) {
    if (event.button) return;
    event.preventDefault();
    const row = live.get(from);
    const grip = event.currentTarget;
    grip.setPointerCapture(event.pointerId);
    grip.focus({ preventScroll: true });
    const start = event.clientY + own.body.scrollTop;
    const last = session.options.columns.length - 1;
    drag = { column, from, to: from };
    row.classList.add('lifted');
    let pointer = event.clientY;
    let timer = 0;
    const put = () => {
      const y = Math.max(0, Math.min(last * LINE, from * LINE + pointer + own.body.scrollTop - start));
      row.style.transform = `translateY(${y}px)`;
      drag.to = Math.round(y / LINE);
      for (const [i, other] of live) {
        if (i === from) continue;
        const shift = i > from && i <= drag.to ? -1 : i < from && i >= drag.to ? 1 : 0;
        other.style.transform = `translateY(${(i + shift) * LINE}px)`;
      }
    };
    // Near an edge the list scrolls along.
    const roll = () => {
      const box = own.body.getBoundingClientRect();
      const by = pointer < box.top + 40 ? -8 : pointer > box.bottom - 40 ? 8 : 0;
      if (by) {
        own.body.scrollTop += by;
        put();
      }
      timer = requestAnimationFrame(roll);
    };
    timer = requestAnimationFrame(roll);
    const follows = ({ clientY }) => {
      pointer = clientY;
      put();
    };
    grip.onpointermove = follows;
    grip.onpointerup = grip.onpointercancel = (end) => {
      cancelAnimationFrame(timer);
      grip.onpointermove = grip.onpointerup = grip.onpointercancel = null;
      // The last step of a quick hand may arrive only with the release.
      if (end.type === 'pointerup') follows(end);
      const { to } = drag;
      drag = null;
      row.classList.remove('lifted');
      row.style.transform = `translateY(${to * LINE}px)`;
      reorder(from, to);
    };
  }

  const topOfList = () => list.getBoundingClientRect().top - own.body.getBoundingClientRect().top + own.body.scrollTop;
  /** Only the lines in sight exist; a file may have thousands of columns. */
  function drawList(force) {
    if (drag) return;
    const offset = topOfList();
    const from = Math.max(0, Math.floor((own.body.scrollTop - offset) / LINE) - SPARE);
    const to = Math.min(order.length, Math.ceil((own.body.scrollTop - offset + own.body.clientHeight) / LINE) + SPARE);
    for (const [i, row] of live)
      if (force || i < from || i >= to) {
        row.remove();
        live.delete(i);
      }
    let before = null;
    for (let i = from; i < to; i++) {
      let row = live.get(i);
      if (!row) {
        row = line(order[i], i);
        live.set(i, row);
        if (before) before.after(row);
        else list.prepend(row);
      }
      before = row;
    }
  }
  own.body.addEventListener('scroll', () => drawList(false), { passive: true });

  function draw() {
    if (!session.table) return own.close();
    if (!drag) redraw(aside, fill);
  }
  function fill() {
    const { table, options } = session;
    order = arranged();
    own.intro.textContent =
      table.width === 1 ? 'Tek sütun çıktıda.' : options.columns.length === table.width ? `${num(table.width)} sütunun tümü çıktıda.` : `${num(table.width)} sütundan ${num(options.columns.length)} tanesi çıktıda.`;
    const headers = toggle({
      label: 'İlk satır başlık',
      note: table.sources
        ? 'Birleştirilen dosyalarda başlık satırı değişmez.'
        : table.startsWithData && !options.hasHeaders
          ? 'İlk satır veri gibi görünüyor, bu yüzden başlık sayılmadı.'
          : 'Başlıklar satır sayısına girmez.',
      on: options.hasHeaders,
      disabled: !!table.sources,
      change: (hasHeaders) => app.change({ patch: (before) => ({ ...before, hasHeaders }) }, { quiet: true }),
    });
    const unique = toggle({
      label: 'Tekrar eden satırları çıkar',
      note: 'Görünen sütunları aynı olan satırların ilki kalır.',
      on: options.unique,
      change: (on) => app.change({ patch: (before) => ({ ...before, unique: on, uniqueBy: null }) }, { quiet: true }),
    });
    top.replaceChildren(headers.element, unique.element);
    list.style.height = order.length * LINE + 'px';
    if (follow !== null) {
      const at = topOfList() + order.indexOf(follow) * LINE;
      own.body.scrollTop = Math.min(at, Math.max(own.body.scrollTop, at + LINE - own.body.clientHeight));
      follow = null;
    }
    drawList(true);
  }
  own.refresh = draw;
  draw();
  sizes.observe(own.body);
  return own;
}
