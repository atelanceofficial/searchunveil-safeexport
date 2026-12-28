// The table on screen: only the rows and columns in view exist, however large the file is.
import { GUARDED, MASKED, OPEN, columnName, outputType } from '../engine/table.js';
import { readOrdered } from '../engine/filter.js';
import { keepBreaks } from './cell.js';
import { OPEN_HEADING } from './columns.js';
import { h, ring, uid } from './dom.js';
import { rowNumber } from './difference.js';
import { num, typeLabel } from './format.js';

const PAGE = 64;
const TALLEST = 15000000;
const SHOWN = 400;
const LEAST = 132;
/** In a column full of personal data the ring at the end matters more than the last letters. The first one names the row. */
const LEAST_DENSE = 84;
const LEAST_NAME = 120;
const DENSE = 0.3;
const FONT = '14px "Atelance Text", system-ui, sans-serif';
const TAGS = { [GUARDED]: 'etkisiz', [MASKED]: 'maskeli' };
const HINTS = { [GUARDED]: 'Çıktıda formül olarak çalışmaz', [MASKED]: 'Maskeli' };
/** What the title and the numbers of a two-line row share: less than this and a name cannot be recognised. */
const TITLE = 110;

const pen = document.createElement('canvas').getContext('2d');
const measure = (text, weight = 400) => {
  pen.font = `${weight} ${FONT}`;
  return pen.measureText(text).width;
};
/** Numbers are set in digits of equal width, which a canvas cannot do: a zero is at least as wide as each of them. */
const measureNumber = (text) => measure(text.replace(/\d/g, '0'));
const oneLine = (value) => (value.length > SHOWN ? value.slice(0, SHOWN) + '…' : value).replace(/\s*[\r\n]+\s*/g, ' ⏎ ');

export function createGrid({ host, scroller, rail, events }) {
  const head = h('div', { class: 'grid-head', role: 'row', 'aria-rowindex': 1 });
  const space = h('div', { class: 'grid-space', role: 'rowgroup' });
  scroller.append(head, space);
  scroller.setAttribute('aria-multiselectable', 'true');
  const thumb = h('div', { class: 'rail-thumb' });
  const ticks = h('canvas', { class: 'rail-ticks' });
  rail.append(ticks, thumb);

  let table = null;
  let view = null;
  let trial = null;
  let trialRows = new Map();
  let pages = new Map();
  let generation = 0;
  let layout = [];
  let pinned = 0;
  let rowHeight = 30;
  let list = false;
  let summary = null;
  let live = new Map();
  let spare = [];
  let heads = new Map();
  let headGap = null;
  let headKey = '';
  let first = 0;
  let active = null;
  let anchor = null;
  let hovered = null;
  let editor = null;
  let opening = null;
  let peaks = new Map();
  let sized = new Map();
  /** Column widths as they were first shared out, so that masking or searching does not move anything. */
  let kept = null;
  let late = false;
  let frame = 0;
  let position = null;
  let quiet = false;
  const prefix = uid('cell');

  const total = () => view?.total ?? 0;
  const bodyHeight = () => Math.max(0, scroller.clientHeight - head.offsetHeight);
  const fullHeight = () => total() * rowHeight;
  const scaled = () => fullHeight() > TALLEST;

  // Rows

  function load(page) {
    const own = generation;
    const wanted = pages;
    const request = host
      .run('rows', { table, view, offset: page * PAGE, limit: PAGE })
      .then((rows) => {
        if (own !== generation) return;
        wanted.set(page, rows);
        if (wanted.size > 48) wanted.delete(wanted.keys().next().value);
        if (list && outgrown(rows)) relayout();
        else draw(true);
      })
      .catch((error) => {
        wanted.delete(page);
        if (own === generation && error?.name !== 'AbortError') events.failed?.(error);
      });
    wanted.set(page, request);
    return request;
  }
  function rowAt(offset) {
    if (offset < 0 || offset >= total()) return null;
    const page = Math.floor(offset / PAGE);
    const rows = pages.get(page);
    if (!rows) load(page);
    return Array.isArray(rows) ? (rows[offset % PAGE] ?? null) : null;
  }

  // Columns

  function naturalWidth(column, place, sample) {
    const type = outputType(table, column);
    const name = columnName(table, column);
    const wide = type.kind === 'number' ? measureNumber : measure;
    let widest = 0;
    let filled = 0;
    let personal = 0;
    let marked = table.options.masks.has(column);
    for (const { values, states } of sample) {
      if (!values[place]) continue;
      widest = Math.max(widest, wide(oneLine(values[place]).slice(0, 80)));
      filled++;
      if (states[place] >= MASKED) personal++;
      if (states[place] >= GUARDED) marked = true;
    }
    const dense = personal > filled * DENSE;
    const label = measure(name, 520) * 0.93 + 10;
    const named = label + measure(typeLabel(type)) * 0.86;
    return { type, name, marked, dense, named, want: Math.ceil(Math.max(dense ? label : named, widest + (dense ? 28 : marked ? 100 : 0)) + 25) };
  }
  function arrange(rows) {
    const { columns } = table.options;
    // Measuring text takes time: the more columns, the fewer rows are looked at.
    const sample = rows.slice(0, Math.max(12, Math.ceil(20000 / columns.length)));
    const width = scroller.clientWidth;
    list = width < 640;
    scroller.classList.toggle('list', list);
    rowHeight = parseFloat(getComputedStyle(scroller).getPropertyValue('--row')) || 30;
    // Rows keep the height they were laid out with until the next time, also while the window changes around an open editor.
    space.style.setProperty('--row', rowHeight + 'px');
    const numbers = Math.max(36, Math.ceil(measure(num(rowNumber(table, table.length)))) + 14);
    const all = columns.map((column, place) => ({ ...naturalWidth(column, place, sample), column, place }));
    const key = JSON.stringify([width, numbers, document.fonts?.check(FONT), all.map(({ column, name }) => [column, name])]);
    if (kept?.key !== key) kept = { key, widths: shareOut(all, width - numbers), reach: new Map() };
    for (const own of all) own.width = sized.get(own.column) ?? kept.widths.get(own.column);
    const rest = width - numbers - all.reduce((sum, own) => sum + own.width, 0);
    const last = all.findLast((own) => own.type.kind === 'text' && !sized.has(own.column)) ?? all.at(-1);
    if (rest > 0) last.width += rest;
    let left = numbers;
    for (const own of all) {
      own.left = left;
      left += own.width;
      // Without room for the value and the word beside it, a ring says the same.
      own.tight = own.width < 170 || (own.marked && own.width < own.want - 24);
      own.brief = own.width < own.named + 24;
      own.numeric = own.type.kind === 'number';
    }
    layout = all;
    layout.numbers = numbers;
    scroller.style.setProperty('--numbers', Math.max(28, numbers - 8) + 'px');
    layout.width = Math.max(width, left);
    // The first column stays in sight while scrolling sideways, if there is room for it.
    pinned = !list && left > width + 1 && all.length > 2 && all[0].width < width * 0.4 ? 1 : 0;
    summary = list ? summarize(sample, width) : null;
    scroller.classList.toggle('wide', left > width + 1);
    scroller.setAttribute('aria-colcount', all.length + 1);
  }
  /** The width of every column for this much room; what is left over goes to the last text while drawing. */
  function shareOut(all, width) {
    const widths = new Map(all.map(({ column, type, want }) => [column, sized.get(column) ?? Math.min(300, Math.max(type.kind === 'text' ? 88 : 80, want))]));
    const loose = all.filter(({ column }) => !sized.has(column));
    let room = width - [...widths.values()].reduce((sum, own) => sum + own, 0);
    const give = (column, more) => {
      widths.set(column, widths.get(column) + more);
      room -= more;
    };
    if (room < 0) {
      // A table that is only a little too wide shortens its longest texts, so that nothing hides behind the edge.
      const spare = ({ column, place, type, dense }, limit) =>
        type.kind === 'text' ? Math.max(0, widths.get(column) - Math.max(limit, !dense ? LEAST : place ? LEAST_DENSE : LEAST_NAME)) : 0;
      const saved = (limit) => loose.reduce((sum, own) => sum + spare(own, limit), 0);
      if (saved(0) >= -room) {
        let limit = 300;
        while (saved(limit) < -room) limit--;
        for (const own of loose) give(own.column, -spare(own, limit));
      }
    }
    if (room > 0) {
      for (const { column, want } of loose) give(column, Math.max(0, Math.min(room, want - widths.get(column))));
      const share = Math.min(28, Math.floor(room / Math.max(1, loose.length)));
      for (const { column } of loose) give(column, share);
    }
    return widths;
  }

  /** Room for the values of a column in the list. It only grows, so that nothing moves back and forth. */
  function reach({ column, place, name, numeric }, rows) {
    const wide = numeric ? measureNumber : measure;
    let widest = Math.max(kept.reach.get(column) ?? 0, Math.min(96, measure(name) * 0.86));
    for (const { values } of rows) widest = Math.max(widest, wide(oneLine(values[place] ?? '').slice(0, 60)));
    kept.reach.set(column, widest);
    return Math.ceil(widest);
  }
  const outgrown = (rows) => summary.numbers.some((own) => reach(own, rows) + 12 > own.wide);
  /** Two lines per row where a table has no room: who it is about, its numbers, and what needs attention. */
  function summarize(sample, width) {
    const texts = layout.filter(({ numeric }) => !numeric);
    const [title = layout[0], second] = texts;
    const room = width - Math.max(28, layout.numbers - 8);
    let left = room - TITLE;
    const numbers = [];
    for (const own of layout) {
      if (!own.numeric || own === title || numbers.length === 2) continue;
      const wide = reach(own, sample) + 12;
      // An amount that would be cut in half is better read in the row itself.
      if (wide > left) continue;
      numbers.push({ ...own, wide });
      left -= wide;
    }
    scroller.style.setProperty('--number-1', (numbers[0]?.wide ?? 0) + 'px');
    scroller.style.setProperty('--number-2', (numbers[1]?.wide ?? 0) + 'px');
    const most = Math.min(width * 0.36, left + TITLE);
    scroller.style.setProperty('--second', Math.floor(second ? Math.min(most, Math.max(72, reach(second, sample) + 16)) : 0) + 'px');
    return { title, numbers, second, texts };
  }

  function drawHead() {
    const held = head.contains(document.activeElement) && document.activeElement.closest('[data-column]')?.dataset.column;
    heads = new Map();
    head.style.width = list ? '' : layout.width + 'px';
    const corner = h('div', { class: 'head-cell corner', role: 'columnheader', 'aria-label': 'Satır numarası' });
    if (!list) corner.style.width = layout.numbers + 'px';
    headGap = h('div', { class: 'cell-gap' });
    head.replaceChildren(corner, headGap);
    fillHead(list ? [summary.title, ...summary.numbers] : visibleColumns());
    if (held) (head.querySelector(`[data-column="${held}"] button`) ?? scroller).focus({ preventScroll: true });
  }
  function headCell(own) {
    const { sort } = table.options;
    const sorted = sort?.column === own.column ? (sort.descending ? 'descending' : 'ascending') : null;
    const bare = table.openHeadings?.includes(own.column);
    const cell = h(
      'div',
      {
        class: 'head-cell' + (own.numeric ? ' numeric' : '') + (own.brief ? ' brief' : ''),
        role: 'columnheader',
        'aria-colindex': own.place + 2,
        'aria-sort': sorted,
        data: { place: own.place, column: own.column },
      },
      h(
        'button',
        { type: 'button', class: 'head-button', tabIndex: -1, title: bare ? OPEN_HEADING : own.name, 'aria-haspopup': 'dialog' },
        h('span', { class: 'head-name' }, own.name),
        bare && h('span', { class: 'head-mark' }, ring(), h('span', { class: 'sr-only' }, OPEN_HEADING)),
        h('small', null, sorted ? (sorted === 'ascending' ? '↑' : '↓') : typeLabel(own.type)),
      ),
      h('div', { class: 'head-chart' }),
      !list && h('i', { class: 'head-grip', 'aria-hidden': 'true' }),
    );
    if (list) cell.classList.add(own.place === summary.title.place ? 'at-title' : own.place === summary.numbers[0].place ? 'at-number-1' : 'at-number-2');
    else cell.style.width = own.width + 'px';
    if (own.place < pinned) {
      cell.classList.add('pinned');
      cell.style.left = layout.numbers + 'px';
    }
    if (trial?.table && !trial.places.has(own.column)) cell.classList.add('leaving');
    return cell;
  }
  /** Only the columns in view have a head, just like the cells below them. */
  function fillHead(columns) {
    const wanted = new Set(columns.map(({ place }) => place));
    for (const [place, cell] of heads)
      if (!wanted.has(place)) {
        if (cell.contains(document.activeElement)) scroller.focus({ preventScroll: true });
        cell.remove();
        heads.delete(place);
      }
    if (!list) headGap.style.width = gapBefore(columns) + 'px';
    const fresh = [];
    let before = head.firstChild;
    for (const [i, own] of columns.entries()) {
      let cell = heads.get(own.place);
      if (!cell) {
        cell = headCell(own);
        heads.set(own.place, cell);
        fresh.push(cell);
      }
      if (i === pinned) before = headGap;
      if (before.nextSibling !== cell) before.after(cell);
      before = cell;
    }
    headKey = [...wanted].join();
    if (fresh.length) events.headed?.(fresh);
  }
  /** What the columns to the left of the first one in view would take up. */
  const gapBefore = (columns) => (columns[pinned]?.left ?? 0) - layout.numbers - (pinned ? layout[0].width : 0);

  // Painting

  function newRow() {
    const element = h('div', { class: 'grid-row', role: 'row' });
    const number = h('div', { class: 'cell number', role: 'rowheader' });
    if (!list) number.style.width = layout.numbers + 'px';
    const gap = h('div', { class: 'cell-gap' });
    element.append(number, gap);
    return { element, number, gap, cells: new Map(), offset: -1, key: null };
  }

  function visibleColumns() {
    if (list) return layout;
    const from = scroller.scrollLeft + layout.numbers;
    const to = scroller.scrollLeft + scroller.clientWidth;
    let start = pinned;
    while (start < layout.length - 1 && layout[start].left + layout[start].width < from - 200) start++;
    let end = start;
    while (end < layout.length && layout[end].left < to + 200) end++;
    if (editor) {
      start = Math.min(start, Math.max(pinned, editor.place));
      end = Math.max(end, editor.place + 1);
    }
    return [...layout.slice(0, pinned), ...layout.slice(start, end)];
  }

  const inRange = (offset, place) => {
    if (!anchor || !active) return false;
    const [top, bottom] = [Math.min(anchor.offset, active.offset), Math.max(anchor.offset, active.offset)];
    const [left, right] = [Math.min(anchor.place, active.place), Math.max(anchor.place, active.place)];
    return offset >= top && offset <= bottom && place >= left && place <= right;
  };

  const isEditing = (offset, place) => editor?.offset === offset && editor.place === place;
  /** What every cell was last filled with. */
  const contents = new WeakMap();
  /**
   * Whether a cell has to be filled again. One that says the same keeps its nodes, because a browser drops the click, and
   * with it the double click, when the text that was pressed is no longer there at the release.
   */
  function refills(cell, content) {
    if (contents.get(cell)?.every((part, i) => part === content[i])) return false;
    contents.set(cell, content);
    cell.replaceChildren();
    return true;
  }

  function dress(cell, row, own, offset) {
    const { place, column } = own;
    if (isEditing(offset, place)) return;
    const value = row.values[place] ?? '';
    const state = row.states[place];
    const next = trial?.table ? trialRows.get(row.id) : undefined;
    const goal = next ? trial.places.get(column) : undefined;
    const after = next && goal !== undefined ? next.values[goal] : undefined;
    const changes = after !== undefined && after !== value;
    const name = ['cell'];
    if (own.numeric) name.push('numeric');
    if (own.dense) name.push('dense');
    if (place < pinned) name.push('pinned');
    if (state === OPEN && !changes) name.push('open');
    if (trial?.table && next !== undefined && (next === null || goal === undefined)) name.push('leaving');
    const here = active?.offset === offset && active.place === place;
    const chosen = inRange(offset, place);
    if (here) name.push('active');
    if (chosen) name.push('ranged');
    if (hovered?.offset === offset && hovered.place === place) name.push('hovered');
    cell.setAttribute('aria-selected', String(here || chosen));
    cell.className = name.join(' ');
    // Where a whole column is open, the word waits until somebody comes near, and until it fits beside the value.
    const roomy = state === OPEN && own.dense && !list && own.width - measure(oneLine(value)) > 104;
    const peak = own.numeric && peaks.get(column);
    if (!refills(cell, [value, changes && after, state, own.tight, own.dense, roomy, peak])) return;
    if (changes) {
      if (value) cell.append(h('del', null, oneLine(value)));
      cell.append(h('ins', null, oneLine(after) || 'boş'));
      cell.title = `${value} → ${after}`;
      return;
    }
    cell.append(h('span', { class: 'value' }, oneLine(value)));
    cell.title = own.tight || value.length > 24 ? value.slice(0, 600) : '';
    const small = own.tight || own.dense;
    const said = (text) => h('span', { class: 'sr-only' }, text);
    if (state === OPEN) {
      cell.append(
        said('maskelenmemiş'),
        small
          ? h('button', { type: 'button', class: 'mask small' + (roomy ? ' roomy' : ''), tabIndex: -1, data: { mask: '' }, 'aria-label': 'Maskele', title: 'Maskele' }, ring(), roomy && h('span', null, 'Maskele'))
          : h('button', { type: 'button', class: 'mask', tabIndex: -1, data: { mask: '' } }, 'Maskele'),
      );
    } else if (TAGS[state]) cell.append(h('span', { class: 'tag', title: HINTS[state] }, ring(), small ? said(TAGS[state]) : TAGS[state]));
    if (peak) {
      const share = readOrdered(value, own.type) / peak;
      if (share > 0) cell.append(h('i', { class: 'bar', style: { transform: `scaleX(${Math.min(1, share).toFixed(4)})` } }));
    }
  }

  function dressSummary(view_, row, offset) {
    const { element } = view_;
    for (const cell of view_.cells.values()) cell.remove();
    view_.cells.clear();
    const { title, numbers, second, texts } = summary;
    const flagged = layout
      .filter(({ place }) => place !== title.place && row.states[place] >= GUARDED)
      .sort((a, b) => row.states[b.place] - row.states[a.place])[0];
    const note = flagged ?? texts.find((own) => own !== title && own !== second);
    const add = (own, area) => {
      if (!own) return;
      const cell = h('div', { role: 'gridcell', id: `${prefix}-${offset}-${own.place}`, 'aria-colindex': own.place + 2, data: { place: own.place } });
      dress(cell, row, { ...own, tight: !area.startsWith('note') }, offset);
      cell.classList.add('at-' + area);
      view_.cells.set(own.place, cell);
      element.append(cell);
    };
    add(title, 'title');
    numbers.forEach((own, i) => own.place !== note?.place && add(own, i ? 'number-2' : 'number-1'));
    if (second && second !== note) add(second, 'second');
    add(note, second && second !== note ? 'note' : 'note-wide');
  }

  function fill(view_, offset, columns) {
    const { element, number, gap, cells } = view_;
    const row = rowAt(offset);
    view_.offset = offset;
    view_.row = row;
    element.setAttribute('aria-rowindex', offset + 2);
    element.dataset.offset = offset;
    element.id = `${prefix}-${offset}`;
    const next = row && trial?.table ? trialRows.get(row.id) : undefined;
    element.className =
      'grid-row' +
      (row ? '' : ' waiting') +
      (next === null ? ' leaving' : '') +
      (row && row.states.includes(OPEN) && !next ? ' has-open' : '') +
      (offset === active?.offset ? ' current' : '') +
      (offset === hovered?.offset ? ' lit' : '');
    const text = row ? num(rowNumber(table, row.id)) : '';
    if (number.textContent !== text) number.textContent = text;
    if (list) {
      if (row) dressSummary(view_, row, offset);
      return;
    }
    const wanted = new Set(columns.map(({ place }) => place));
    for (const [place, cell] of cells)
      if (!wanted.has(place)) {
        cell.remove();
        cells.delete(place);
      }
    gap.style.width = gapBefore(columns) + 'px';
    let before = number;
    for (const [i, own] of columns.entries()) {
      let cell = cells.get(own.place);
      if (!cell) {
        cell = h('div', { role: 'gridcell', id: `${prefix}-${own.place}`, 'aria-colindex': own.place + 2, data: { place: own.place } });
        cells.set(own.place, cell);
      }
      cell.style.width = own.width + 'px';
      cell.style.left = own.place < pinned ? layout.numbers + 'px' : '';
      if (i === pinned) before = gap;
      if (before.nextSibling !== cell) before.after(cell);
      before = cell;
      cell.id = `${prefix}-${offset}-${own.place}`;
      if (row) dress(cell, row, own, offset);
      else if (!isEditing(offset, own.place)) {
        contents.delete(cell);
        cell.className = 'cell' + (own.place < pinned ? ' pinned' : '');
        cell.title = '';
        cell.replaceChildren(h('i', { class: 'blank', style: { width: 28 + ((offset * 37 + own.place * 61) % 50) + '%' } }));
      }
    }
  }

  /** Index of the row at the top edge, with its fraction. */
  function topRow() {
    if (!scaled()) return scroller.scrollTop / rowHeight;
    if (position !== null) return position;
    const reach = space.offsetHeight + head.offsetHeight - scroller.clientHeight;
    return (scroller.scrollTop / Math.max(1, reach)) * Math.max(0, total() - bodyHeight() / rowHeight);
  }

  function draw(force) {
    if (!table || !layout.length || !scroller.clientHeight) return;
    const top = topRow();
    const count = Math.ceil(bodyHeight() / rowHeight) + 1;
    const from = Math.max(0, Math.floor(top) - 4);
    const to = Math.min(total(), Math.floor(top) + count + 4);
    const columns = visibleColumns();
    const key = columns.map(({ place }) => place).join();
    if (!list && headKey !== key) fillHead(columns);
    first = Math.floor(top);
    for (const [offset, row] of live)
      if ((offset < from || offset >= to) && offset !== editor?.offset) {
        live.delete(offset);
        spare.push(row);
      }
    const shift = scaled() ? scroller.scrollTop - top * rowHeight : 0;
    let before = null;
    for (let offset = from; offset < to; offset++) {
      let row = live.get(offset);
      const fresh = !row;
      if (fresh) {
        row = spare.pop() ?? newRow();
        row.element.hidden = false;
        live.set(offset, row);
        // Rows are read out in the order of the page, wherever they are drawn.
        if (before) before.after(row.element);
        else space.prepend(row.element);
      }
      before = row.element;
      if (fresh || force || row.key !== key || !row.row) {
        fill(row, offset, columns);
        row.key = key;
      }
      row.element.style.transform = `translateY(${offset * rowHeight + shift}px)`;
    }
    for (const row of spare) row.element.hidden = true;
    point();
    drawRail();
    const end = Math.round(top + bodyHeight() / rowHeight) >= total();
    scroller.classList.toggle('at-end', end);
    scroller.classList.toggle('shifted', scroller.scrollLeft > 2);
    if (trial?.table) loadTrial();
    events.drawn?.();
  }
  /** Names the active cell for a screen reader; in the list a value may be missing, then it is the row. */
  function point() {
    const row = active && live.get(active.offset);
    const target = row && (row.cells.get(active.place) ?? (list ? row.element : null));
    if (target) scroller.setAttribute('aria-activedescendant', target.id);
    else scroller.removeAttribute('aria-activedescendant');
  }
  function soon() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      draw(false);
    });
  }

  // Trial: what a pending command would do to the rows on screen

  let trialRun = 0;
  async function loadTrial() {
    const ids = [...live.values()].map(({ row }) => row?.id).filter((id) => id !== undefined && !trialRows.has(id));
    if (!ids.length || !trial?.table) return;
    for (const id of ids) trialRows.set(id, undefined);
    const run = trialRun;
    const rows = await host.run('byId', { table: trial.table, ids }).catch(() => null);
    if (run !== trialRun || !rows) return;
    ids.forEach((id, i) => trialRows.set(id, rows[i]));
    draw(true);
  }

  // Rail: a scrollbar that also shows where the marked rows are

  function drawRail() {
    const height = rail.clientHeight;
    const shown = bodyHeight() / rowHeight;
    const needed = total() > shown + 0.5;
    rail.classList.toggle('on', needed);
    if (!needed) return;
    const size = Math.max(28, (shown / total()) * height);
    thumb.style.height = size + 'px';
    thumb.style.transform = `translateY(${(topRow() / Math.max(1, total() - shown)) * (height - size)}px)`;
  }
  /** The strongest state per step of the rail. Walking through every row takes time, so it happens once per view. */
  let marks = { key: '', states: null };
  function marksFor(steps) {
    const key = [table.uid, view.uid, steps].join();
    if (marks.key === key) return marks.states;
    const states = new Uint8Array(steps);
    const all = total();
    const note = (offset, state) => {
      const at = Math.min(steps - 1, Math.floor((offset * steps) / all));
      if (states[at] < state) states[at] = state;
    };
    const has = (set, i) => !!(set && set[i >> 3] & (1 << (i & 7)));
    if (table.order && !view.narrowed) {
      const rows = new Uint8Array(table.length);
      let found = false;
      for (const { first: start, sensitive, guarded, length } of table.blocks) {
        if (!sensitive && !guarded) continue;
        found = true;
        for (let i = 0; i < length; i++) rows[start + i] = has(sensitive, i) ? 2 : has(guarded, i) ? 1 : 0;
      }
      const { order } = table;
      if (found) for (let offset = 0; offset < order.length; offset++) if (rows[order[offset]]) note(offset, rows[order[offset]]);
    } else if (!table.order) {
      let offset = 0;
      for (const [index, block] of table.blocks.entries()) {
        const { mask, count } = view.parts[index];
        if (!count) continue;
        if (!block.sensitive && !block.guarded) {
          offset += count;
          continue;
        }
        for (let i = 0; i < block.length; i++) {
          if ((!block.first && !i && table.options.hasHeaders) || (block.kept && !has(block.kept, i)) || (mask && !has(mask, i))) continue;
          if (has(block.sensitive, i)) note(offset, 2);
          else if (has(block.guarded, i)) note(offset, 1);
          offset++;
        }
      }
    }
    marks = { key, states };
    return states;
  }
  function drawTicks() {
    const height = rail.clientHeight;
    const scale = Math.min(2, devicePixelRatio || 1);
    ticks.width = 6 * scale;
    ticks.height = Math.max(1, height * scale);
    if (!table || !height || !total()) return;
    const steps = Math.min(total(), Math.floor(height / 2));
    const paint = ticks.getContext('2d');
    const style = getComputedStyle(rail);
    const colors = [null, style.getPropertyValue('--mint'), style.getPropertyValue('--ember')];
    const step = ticks.height / steps;
    marksFor(steps).forEach((state, i) => {
      if (!state) return;
      paint.fillStyle = colors[state];
      paint.globalAlpha = state === 2 ? 1 : 0.75;
      paint.fillRect(0, Math.floor(i * step), ticks.width, Math.max(1.5 * scale, step - scale));
    });
  }

  // Moving about

  function scrollToRow(top) {
    const most = Math.max(0, total() - bodyHeight() / rowHeight);
    const next = Math.max(0, Math.min(most, top));
    if (scaled()) {
      position = next;
      quiet = true;
      scroller.scrollTop = (next / Math.max(1, most)) * (space.offsetHeight + head.offsetHeight - scroller.clientHeight);
    } else scroller.scrollTop = next * rowHeight;
    draw(false);
  }
  function reveal(offset, place, { center = false } = {}) {
    const top = topRow();
    const shown = bodyHeight() / rowHeight;
    if (center && (offset < top || offset > top + shown - 1.5)) scrollToRow(offset - shown / 2 + 0.5);
    else if (offset < top) scrollToRow(offset);
    else if (offset > top + shown - 1.6) scrollToRow(offset - shown + 1.6);
    const own = layout[place];
    if (!own || list || place < pinned) return;
    const left = own.left - layout.numbers - (pinned ? layout[0].width : 0);
    const right = own.left + own.width - scroller.clientWidth;
    const before = scroller.scrollLeft;
    if (before > left) scroller.scrollLeft = left;
    else if (before < right) scroller.scrollLeft = right;
    // Whoever asked for the cell wants to use it right away.
    if (scroller.scrollLeft !== before) draw(false);
  }

  /** The columns that a row of the list shows, in reading order. */
  const drawnIn = (offset) => [...(live.get(offset)?.cells.keys() ?? [])];
  function beside({ offset, place }, by) {
    const drawn = drawnIn(offset);
    const at = drawn.indexOf(place);
    return drawn[at < 0 ? 0 : Math.max(0, Math.min(drawn.length - 1, at + by))] ?? place;
  }

  function info(offset, place) {
    const row = rowAt(offset);
    const own = layout[place];
    if (!row || !own) return null;
    return {
      offset,
      place,
      id: row.id,
      column: own.column,
      name: own.name,
      type: own.type,
      value: row.values[place] ?? '',
      state: row.states[place],
      flags: row.flags[place],
      locked: row.locked.has(own.column),
      row,
    };
  }
  function activate(offset, place, { extend = false, scroll = true } = {}) {
    if (!total()) return;
    const next = {
      offset: Math.max(0, Math.min(total() - 1, offset)),
      place: Math.max(0, Math.min(layout.length - 1, place)),
    };
    if (extend) anchor ??= active ?? next;
    else anchor = null;
    active = next;
    if (scroll) reveal(next.offset, next.place);
    draw(true);
    events.active?.(info(next.offset, next.place), range());
  }
  function range() {
    if (!anchor || !active || (anchor.offset === active.offset && anchor.place === active.place)) return null;
    return {
      top: Math.min(anchor.offset, active.offset),
      bottom: Math.max(anchor.offset, active.offset),
      left: Math.min(anchor.place, active.place),
      right: Math.max(anchor.place, active.place),
    };
  }

  // Editing in place

  async function edit(offset, place, typed) {
    const cell = info(offset, place);
    // Whoever types fast is ahead of the first letter.
    if (opening) return void (typed && (opening.typed = (opening.typed ?? '') + typed));
    if (!cell || editor || trial) return;
    // Two lines have no room for a field; the row itself has.
    if (list) return events.row?.(cell.row, offset);
    if (events.editable && !events.editable(cell)) return;
    const own = (opening = { typed });
    const { source, edit: over } = await host.run('source', { table, id: cell.id }).finally(() => (opening = null));
    const before = over?.get(cell.column) ?? source[cell.column] ?? '';
    const element = live.get(offset)?.cells.get(place);
    if (!element || editor) return;
    const field = h('textarea', {
      class: 'editor',
      rows: 1,
      spellcheck: false,
      'aria-label': `${cell.name}, ${num(rowNumber(table, cell.id))}. satır`,
    });
    field.value = before;
    // The browser writes line breaks its own way, so what counts is what the field said at first.
    const untouched = field.value;
    if (own.typed !== undefined) field.value = own.typed;
    const box = h('div', { class: 'editor-box' + (cell.type.kind === 'number' ? ' numeric' : '') }, field);
    const fit = () => {
      field.style.height = '0';
      field.style.height = Math.min(180, field.scrollHeight) + 'px';
    };
    element.classList.add('editing');
    element.append(box);
    fit();
    let over_ = false;
    const finish = (keep, move) => {
      if (over_) return;
      over_ = true;
      editor = null;
      box.remove();
      element.classList.remove('editing');
      if (keep && field.value !== untouched) events.edit?.({ ...cell, value: keepBreaks(field.value, before), before });
      if (late) relayout();
      else draw(true);
      if (move) activate(offset + move[0], place + move[1]);
      if (keep !== 'blur') scroller.focus({ preventScroll: true });
      else setTimeout(() => document.activeElement === document.body && scroller.focus({ preventScroll: true }));
    };
    editor = { offset, place, id: cell.id, finish };
    field.oninput = fit;
    field.onblur = () => finish('blur');
    field.onkeydown = (event) => {
      // Saving the copy takes along what has just been written.
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 's') return void finish(true);
      event.stopPropagation();
      if (event.isComposing) return;
      if (event.key === 'Escape') finish(false);
      else if (event.key === 'Enter' && !event.shiftKey) finish(true, [1, 0]);
      else if (event.key === 'Tab') finish(true, [0, event.shiftKey ? -1 : 1]);
      else return;
      event.preventDefault();
    };
    field.focus();
    if (own.typed === undefined) field.select();
  }

  // Events

  scroller.addEventListener(
    'scroll',
    () => {
      if (quiet) quiet = false;
      else position = null;
      soon();
    },
    { passive: true },
  );
  scroller.addEventListener(
    'wheel',
    (event) => {
      if (!scaled() || event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      event.preventDefault();
      const unit = event.deltaMode === 1 ? rowHeight : event.deltaMode === 2 ? bodyHeight() : 1;
      scrollToRow(topRow() + (event.deltaY * unit) / rowHeight);
    },
    { passive: false },
  );
  const placeFrom = (event) => {
    const cell = event.target.closest?.('[data-place]');
    const row = event.target.closest?.('.grid-row');
    return row ? { offset: Number(row.dataset.offset), place: cell ? Number(cell.dataset.place) : null } : null;
  };
  let dragging = false;
  space.addEventListener('pointerdown', (event) => {
    const at = placeFrom(event);
    if (!at || at.place === null || event.button || list || event.target.closest('button, textarea')) return;
    activate(at.offset, at.place, { extend: event.shiftKey, scroll: false });
    dragging = event.pointerType === 'mouse';
  });
  space.addEventListener('pointerover', (event) => {
    if (event.pointerType === 'touch') return;
    const at = placeFrom(event);
    if (dragging && at && at.place !== null && event.buttons & 1) {
      if (at.offset !== active.offset || at.place !== active.place) activate(at.offset, at.place, { extend: true });
      return;
    }
    hover(at && at.place !== null ? at : null);
  });
  space.addEventListener('pointerleave', () => hover(null));
  addEventListener('pointerup', () => (dragging = false));
  space.addEventListener('dblclick', (event) => {
    const at = placeFrom(event);
    if (!at || event.target.closest('button, textarea')) return;
    if (at.place === null) events.row?.(rowAt(at.offset), at.offset);
    else edit(at.offset, at.place);
  });
  space.addEventListener('click', (event) => {
    const at = placeFrom(event);
    if (!at || event.target.closest('textarea')) return;
    if (event.target.closest('[data-mask]')) {
      const cell = info(at.offset, at.place);
      // The button goes away with its row.
      scroller.focus({ preventScroll: true });
      if (cell) events.mask?.(cell);
    } else if (list || at.place === null) {
      const row = rowAt(at.offset);
      if (row) events.row?.(row, at.offset);
    }
  });
  scroller.addEventListener('contextmenu', (event) => {
    if (event.target.closest('textarea')) return;
    // Without a pointer the question is about the active cell.
    if (event.target === scroller && !event.pointerType && active) {
      event.preventDefault();
      return menuHere();
    }
    const at = placeFrom(event);
    if (!at || at.place === null) return;
    event.preventDefault();
    activate(at.offset, at.place, { scroll: false });
    events.menu?.(info(at.offset, at.place), { x: event.clientX, y: event.clientY });
  });
  function menuHere() {
    if (!active) activate(first, 0);
    const drawn = list && drawnIn(active.offset);
    if (drawn && !drawn.includes(active.place)) activate(active.offset, drawn[0]);
    else reveal(active.offset, active.place);
    const cell = info(active.offset, active.place);
    const at = spot();
    if (at && cell) events.menu?.(cell, at);
  }
  /** Right under the active cell, or null while it is not drawn. */
  function spot() {
    const box = active && live.get(active.offset)?.cells.get(active.place)?.getBoundingClientRect();
    return box ? { x: box.left + 12, y: box.bottom + 4 } : null;
  }
  head.addEventListener('click', (event) => {
    const cell = event.target.closest('[data-column]');
    if (cell && !event.target.closest('.head-grip')) events.column?.(Number(cell.dataset.column), cell);
  });
  head.addEventListener('pointerdown', (event) => {
    if (!event.target.closest('.head-grip')) return;
    event.preventDefault();
    const own = layout[Number(event.target.closest('[data-place]').dataset.place)];
    const from = event.clientX - own.width;
    let dragged = false;
    let waiting = 0;
    const move = ({ clientX }) => {
      if (!dragged) {
        // A press that stays in its place may become a double click.
        if (Math.abs(clientX - event.clientX) < 3) return;
        dragged = true;
        // The heads are drawn anew while they are dragged, so the pointer belongs to their row.
        head.setPointerCapture(event.pointerId);
      }
      sized.set(own.column, Math.max(56, Math.min(900, clientX - from)));
      waiting ||= requestAnimationFrame(() => {
        waiting = 0;
        relayout({ rail: false });
      });
    };
    const done = new AbortController();
    addEventListener('pointermove', move, { signal: done.signal });
    for (const end of ['pointerup', 'pointercancel']) addEventListener(end, () => done.abort(), { signal: done.signal });
  });
  head.addEventListener('dblclick', (event) => {
    const cell = event.target.closest('.head-grip')?.closest('[data-column]');
    if (!cell) return;
    sized.delete(Number(cell.dataset.column));
    kept = null;
    relayout();
  });
  rail.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    rail.setPointerCapture(event.pointerId);
    const box = rail.getBoundingClientRect();
    const size = thumb.offsetHeight;
    const own = thumb.getBoundingClientRect();
    const grip = event.clientY >= own.top && event.clientY <= own.bottom ? event.clientY - own.top : size / 2;
    const most = total() - bodyHeight() / rowHeight;
    const move = ({ clientY }) => scrollToRow(((clientY - box.top - grip) / Math.max(1, box.height - size)) * most);
    move(event);
    rail.onpointermove = move;
    rail.onpointerup = rail.onpointercancel = () => (rail.onpointermove = null);
  });

  function selectAll() {
    if (!total()) return;
    scroller.focus({ preventScroll: true });
    anchor = { offset: 0, place: 0 };
    active = { offset: total() - 1, place: layout.length - 1 };
    draw(true);
    events.active?.(info(active.offset, active.place), range());
  }
  scroller.addEventListener('keydown', (event) => {
    if (event.target !== scroller || !total()) return;
    const { key, shiftKey } = event;
    const command = event.ctrlKey || event.metaKey;
    const jump = Math.max(1, Math.floor(bodyHeight() / rowHeight) - 1);
    const at = active ?? { offset: first, place: 0 };
    if (key === 'ContextMenu' || (shiftKey && key === 'F10')) {
      event.preventDefault();
      // Some systems ask a second time through the browser, which would lay its own menu over ours.
      const refuse = (own) => own.preventDefault();
      addEventListener('contextmenu', refuse, true);
      addEventListener('keyup', () => setTimeout(() => removeEventListener('contextmenu', refuse, true)), { once: true, capture: true });
      return menuHere();
    }
    const moves = {
      ArrowDown: [active ? 1 : 0, 0],
      ArrowUp: [active ? -1 : 0, 0],
      ArrowLeft: [0, active ? -1 : 0],
      ArrowRight: [0, active ? 1 : 0],
      PageDown: [jump, 0],
      PageUp: [-jump, 0],
      Home: command ? [-Infinity, -Infinity] : [0, -Infinity],
      End: command ? [Infinity, Infinity] : [0, Infinity],
    };
    if (moves[key]) {
      event.preventDefault();
      let [down, across] = moves[key];
      if (command && key === 'ArrowDown') down = Infinity;
      if (command && key === 'ArrowUp') down = -Infinity;
      if (key === 'ArrowUp' && active?.offset === 0 && !shiftKey) {
        head.querySelector(`[data-place="${active.place}"] button`)?.focus();
        return;
      }
      activate(at.offset + down, across && list ? beside(at, across) : at.place + across, { extend: shiftKey && !list });
      return;
    }
    if (command && key.toLowerCase() === 'a') {
      event.preventDefault();
      return selectAll();
    }
    if (command && key.toLowerCase() === 'c' && active) {
      event.preventDefault();
      events.copy?.(range() ?? { top: active.offset, bottom: active.offset, left: active.place, right: active.place });
      return;
    }
    if (command || event.altKey || !active) return;
    if (key === 'Enter' || key === 'F2') {
      event.preventDefault();
      edit(active.offset, active.place);
    } else if (key === ' ') {
      event.preventDefault();
      const row = rowAt(active.offset);
      if (row) events.row?.(row, active.offset);
    } else if (key === 'Escape') {
      if (anchor) {
        anchor = null;
        draw(true);
        events.active?.(info(active.offset, active.place), null);
      } else {
        active = null;
        draw(true);
        events.active?.(null, null);
      }
    } else if (key.length === 1 && key !== '/' && key !== '?' && !list) {
      event.preventDefault();
      edit(active.offset, active.place, key);
    }
  });
  head.addEventListener('keydown', (event) => {
    const cell = event.target.closest('[data-place]');
    if (!cell) return;
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (step) {
      event.preventDefault();
      const place = Number(cell.dataset.place) + step;
      reveal(first, place);
      const next = list ? (step < 0 ? cell.previousElementSibling : cell.nextElementSibling) : head.querySelector(`[data-place="${place}"]`);
      next?.querySelector('button')?.focus();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      scroller.focus({ preventScroll: true });
      activate(first, Number(cell.dataset.place));
    }
  });

  function hover(at) {
    if (at?.offset === hovered?.offset && at?.place === hovered?.place) return;
    if (hovered) live.get(hovered.offset)?.element.classList.remove('lit');
    if (hovered) live.get(hovered.offset)?.cells.get(hovered.place)?.classList.remove('hovered');
    hovered = at;
    if (at) live.get(at.offset)?.element.classList.add('lit');
    if (at) live.get(at.offset)?.cells.get(at.place)?.classList.add('hovered');
    events.hover?.(at ? info(at.offset, at.place) : null);
  }

  function resizeSpace() {
    space.style.height = Math.min(TALLEST, fullHeight()) + 'px';
    space.style.width = list ? '' : layout.width + 'px';
  }
  function clearRows() {
    const held = editor && live.get(editor.offset);
    if (!held && space.contains(document.activeElement)) scroller.focus({ preventScroll: true });
    for (const row of [...live.values(), ...spare]) if (row !== held) row.element.remove();
    live = new Map(held ? [[editor.offset, held]] : []);
    spare = [];
  }
  /** Measures again after a change of size or column widths. */
  function relayout({ rail: withRail = true } = {}) {
    if (!table) return;
    // The keyboard of a phone or tablet changes the window as well; whoever is writing must not lose the field.
    late = !!editor;
    if (late) return reveal(editor.offset, editor.place);
    const top = topRow();
    const before = rowHeight;
    arrange(sampleRows());
    drawHead();
    resizeSpace();
    clearRows();
    if (before !== rowHeight) scrollToRow(top);
    draw(true);
    if (withRail) drawTicks();
  }
  const sampleRows = () => [...pages.values()].filter(Array.isArray).flat().slice(0, 200);

  return {
    get layout() {
      return layout;
    },
    get list() {
      return list;
    },
    /** The first row that is wholly on screen. */
    get top() {
      return Math.max(0, Math.ceil(topRow() - 0.3));
    },
    get active() {
      return active && info(active.offset, active.place);
    },
    get editing() {
      return !!editor;
    },
    range,
    activate,
    selectAll,
    edit,
    info,
    relayout,
    rowAt,
    /** Shows another state of the table; what is on screen stays until the new rows have arrived. */
    async show(nextTable, nextView, { reset = false } = {}) {
      const own = ++generation;
      const top = reset || !table ? 0 : topRow();
      const page = Math.max(0, Math.floor(Math.min(top, Math.max(0, nextView.total - 1)) / PAGE));
      const fresh = new Map();
      if (nextView.total) {
        const rows = await host.run('rows', { table: nextTable, view: nextView, offset: page * PAGE, limit: PAGE });
        if (own !== generation) return;
        fresh.set(page, rows);
        if (page) {
          const start = await host.run('rows', { table: nextTable, view: nextView, offset: 0, limit: PAGE });
          if (own !== generation) return;
          fresh.set(0, start);
        }
      }
      const same = table && table.options.columns.join() === nextTable.options.columns.join() && !reset;
      // Whoever goes on to the next cell while the last one is still being worked in keeps the field.
      const row = same && fresh.get(Math.floor(editor?.offset / PAGE))?.[editor.offset % PAGE];
      if (editor && row?.id !== editor.id) editor.finish(reset ? false : 'blur');
      if (reset) {
        sized = new Map();
        kept = null;
        active = anchor = null;
      }
      table = nextTable;
      view = nextView;
      pages = fresh;
      peaks = same ? peaks : new Map();
      trial = null;
      trialRows = new Map();
      trialRun++;
      hovered = null;
      arrange(sampleRows());
      drawHead();
      resizeSpace();
      clearRows();
      if (active) {
        active.offset = Math.min(active.offset, Math.max(0, total() - 1));
        active.place = Math.min(active.place, layout.length - 1);
        anchor = null;
      }
      scroller.setAttribute('aria-rowcount', total() + 1);
      scrollToRow(reset ? 0 : top);
      if (reset) scroller.scrollLeft = 0;
      draw(true);
      drawTicks();
    },
    /** Shows what would change, inside the current rows. */
    tryOut(next) {
      trialRun++;
      trialRows = new Map();
      trial = next?.table ? { table: next.table, places: new Map(next.table.options.columns.map((column, i) => [column, i])) } : null;
      for (const cell of heads.values())
        cell.classList.toggle('leaving', !!trial && !trial.places.has(Number(cell.dataset.column)));
      draw(true);
    },
    reveal,
    /** Largest value per numeric column, for the bars under the numbers. */
    peaks(next) {
      peaks = next;
      draw(true);
    },
    /** Where the line of a row meets the right edge of the table; null when it is out of sight. */
    edgeOf(offset) {
      const row = live.get(offset);
      if (!row?.row || row.element.hidden) return null;
      const box = scroller.getBoundingClientRect();
      const y = row.element.getBoundingClientRect().bottom - 0.5;
      return y < box.top + head.offsetHeight + 8 || y > box.bottom - 6 ? null : { x: box.right, y };
    },
    /** Rows on screen that still hold open data. */
    openInView() {
      const out = [];
      for (const [offset, { row }] of live) {
        const place = row ? row.states.indexOf(OPEN) : -1;
        if (place >= 0) out.push({ offset, place });
      }
      return out.sort((a, b) => a.offset - b.offset);
    },
    hover,
    spot,
    focus: () => scroller.focus({ preventScroll: true }),
    recolor: drawTicks,
    clear() {
      generation++;
      editor?.finish(false);
      table = view = trial = active = anchor = null;
      pages = new Map();
      layout = [];
      heads = new Map();
      headKey = '';
      head.replaceChildren();
      clearRows();
    },
  };
}
