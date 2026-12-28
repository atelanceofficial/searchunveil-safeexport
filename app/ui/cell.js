// What can be done with a cell, a selection or a whole row.
import { formatCell, isRisky } from '../engine/csv.js';
import { DETECTORS } from '../engine/detect.js';
import { measured } from '../engine/infer.js';
import { HIDDEN, leading } from '../engine/mask.js';
import { GUARDED, MASKED, OPEN, columnName } from '../engine/table.js';
import { readOrdered } from '../engine/filter.js';
import { currencyOf } from '../engine/values.js';
import { maskFlags } from './advice.js';
import { askOpen } from './caution.js';
import { addsUp, withMask } from './columns.js';
import { $, h, iconButton, redraw, ring } from './dom.js';
import { rowNumber } from './difference.js';
import { amount, num, valueText } from './format.js';
import { menuItems, panel, popover, toast } from './layers.js';
import { NO_CLIPBOARD, copyText } from './save.js';

const MOST = 50000;
/** Headings stand among the first rows of a file. */
const HEADS = 40;
/** Thrown while a copy is being put together, when somebody has to be asked first. */
class Open extends Error {}
/** Said after copying: what went along although nobody has masked it. */
const stillOpen = (count) => (count ? `. ${num(count)} hücre maskelenmemiş` : '');
const short = (text) => (text.length > 28 ? text.slice(0, 27) + '…' : text);

/** A field knows only one kind of line break; a cell gets back the kind it had. */
export const keepBreaks = (text, before) => (before.includes('\r\n') ? text.replaceAll('\n', '\r\n') : text);

/** One cell on its own needs no quotes around it, unless they decide how a spreadsheet reads it. */
function alone(value) {
  const text = formatCell(value, '\t');
  return text.startsWith('"') && !/^"|[\t\r\n]/.test(value) ? text.slice(1, -1).replaceAll('""', '"') : text;
}
/** Text that is pasted line by line: none of the lines may start to calculate. */
const harmless = (text) =>
  text
    .split('\n')
    .map((line) => (isRisky(line) ? `'${line}` : line))
    .join('\n');

export function createCells(app) {
  const { host, session, grid } = app;
  const kindOf = (flags) => DETECTORS.find(({ flag }) => flag === leading(flags));

  /** "Maskele" on one cell means its whole kind: a second open e-mail would give the first one away. */
  function mask(cell) {
    const kind = kindOf(cell.flags);
    if (kind) app.change({ patch: maskFlags(kind.flag) });
  }
  function unmask(cell) {
    const kind = kindOf(cell.flags);
    app.change({
      patch: (before) => {
        const next = before.masks.has(cell.column) ? withMask(before, cell.column, null) : before;
        return kind && next.personal & kind.flag ? { ...next, personal: next.personal & ~kind.flag } : next;
      },
    });
  }
  const remove = (id) => app.change({ patch: (before) => ({ ...before, removed: new Set(before.removed).add(id) }), label: '1 satır çıkarıldı' });
  const restore = (cell) => app.change({ changes: [{ id: cell.id, column: cell.column, value: undefined }], label: 'Dosyadaki değere dönüldü' });
  const hideOne = (cell) => app.change({ changes: [{ id: cell.id, column: cell.column, value: HIDDEN }], label: '1 hücre gizlendi' });
  const keepOpen = (kind) => app.change({ patch: (before) => ({ ...before, allowed: before.allowed | kind.flag }) });
  const askAgain = (flag) => app.change({ patch: (before) => ({ ...before, allowed: before.allowed & ~flag }) });
  function checkAgain(column) {
    app.change({
      patch: (before) => {
        const allowedColumns = new Set(before.allowedColumns);
        allowedColumns.delete(column);
        return { ...before, allowedColumns };
      },
    });
  }
  const isEdited = (cell) => !!session.table.edits.get(cell.id)?.has(cell.column);

  /** Why a cell cannot be written into, or null. */
  function locked(cell) {
    if (cell.state === MASKED) return 'Bu hücre maskeli. Değiştirmek için önce maskesini kaldırın.';
    if (session.options.transforms.has(cell.column)) return 'Bu sütunda bir dönüşüm var. Değiştirmek için önce dönüşümü kaldırın.';
    return cell.locked ? 'Bu hücre değiştirilemez.' : null;
  }

  /** `write` is how a place edits a cell itself; the panel of a row needs no way to that row. */
  function menu(cell, at, write) {
    if (!cell) return;
    const { options } = session;
    const kind = kindOf(cell.flags);
    const { value, column, id, state } = cell;
    const why = locked(cell);
    const left = state !== OPEN && state !== MASKED && DETECTORS.find(({ flag }) => flag & cell.flags & options.allowed);
    const only = (op) => app.change({ patch: (before) => ({ ...before, filters: [...before.filters, { column, op, values: [value] }] }) });
    popover(
      at,
      menuItems([
        state === MASKED && ['show', 'Maskeyi kaldır', () => unmask(cell)],
        state !== MASKED && ['edit', 'Düzenle', write ?? (() => (grid.list ? row(cell.row, cell.offset, column) : app.edit(cell))), { disabled: !!why, note: why?.split('. ')[0] }],
        ['copy', 'Kopyala', () => copy({ top: cell.offset, bottom: cell.offset, left: cell.place, right: cell.place })],
        isEdited(cell) && ['undo', 'Dosyadaki değere döndür', () => restore(cell)],
        null,
        state === OPEN && kind && ['lock', `Tüm ${kind.object} maskele`, () => mask(cell)],
        state === OPEN && ['hide', 'Yalnızca bu hücreyi maskele', () => hideOne(cell)],
        state === OPEN && kind && ['show', `Tüm ${kind.object} açık bırak`, () => keepOpen(kind)],
        left && ['audit', `${left.plural} için yeniden uyar`, () => askAgain(left.flag)],
        cell.flags > 0 && options.allowedColumns.has(column) && ['audit', 'Bu sütunu yeniden denetle', () => checkAgain(column)],
        null,
        value && state !== MASKED && ['filter', `Yalnızca “${short(value)}” satırları`, () => only('in')],
        value && state !== MASKED && ['close', `“${short(value)}” satırlarını çıkar`, () => only('out')],
        null,
        !write && ['rows', 'Satırın tümünü göster', () => row(cell.row, cell.offset)],
        !write && id <= HEADS && (id > 0 || !options.hasHeaders) && session.file.startAt && ['head', 'Bu satırı başlık yap', () => app.files.startAtRow(id)],
        !write && ['trash', 'Satırı çıkar', () => remove(id)],
      ]),
      { menu: true, label: 'Hücre işlemleri' },
    );
  }

  // Selections

  async function rowsOf({ top, bottom }, { table, view } = session) {
    const out = [];
    for (let offset = top; offset <= bottom; offset += 5000)
      out.push(...(await host.run('rows', { table, view, offset, limit: Math.min(5000, bottom - offset + 1) })));
    return out;
  }
  /** The open cells of some rows: how many there are, of which kinds, and where, as `openPlaces` counts them. */
  function openIn(rows, { left, right }, { options }) {
    const open = { count: 0, flags: 0, places: new Map() };
    for (const { states, flags } of rows)
      for (let place = left; place <= right; place++) {
        if (states[place] !== OPEN) continue;
        open.count++;
        for (const { flag } of DETECTORS) {
          if (!(flags[place] & flag & ~options.allowed)) continue;
          const key = options.columns[place] * 4096 + flag;
          open.flags |= flag;
          open.places.set(key, (open.places.get(key) ?? 0) + 1);
        }
      }
    return open;
  }
  /**
   * One row is copied right away, several are a list of people: while something in them is open, the question comes
   * first. `from` is what the rows were chosen in, and `personal` holds the kinds that have to be masked before.
   */
  async function copy(range, { from = { table: session.table, view: session.view }, personal = 0, agreed = false } = {}) {
    if (range.bottom - range.top >= MOST) return toast(`Bir seferde en çok ${num(MOST)} satır kopyalanabilir. Tamamı için dosyayı indirin.`);
    const cells = (range.bottom - range.top + 1) * (range.right - range.left + 1);
    const write = cells === 1 ? alone : (value) => formatCell(value, '\t');
    const { consent } = app.output;
    let open = null;
    async function text() {
      if (personal) {
        const table = await app.change({ patch: maskFlags(personal) }, { quiet: true });
        if (!table) throw new DOMException('Durduruldu', 'AbortError');
        // Masks never move a row, so the same places hold the same rows.
        from = { table, view: { ...from.view, order: undefined } };
      }
      const rows = await rowsOf(range, from);
      open = openIn(rows, range, from.table);
      if (range.bottom > range.top && !agreed && open.count && !consent.covers(open.places)) throw new Open();
      return rows
        .map(({ values }) =>
          values
            .slice(range.left, range.right + 1)
            .map(write)
            .join('\t'),
        )
        .join('\n');
    }
    try {
      toast((await copyText(text())) ? `${num(cells)} hücre kopyalandı${stillOpen(open.count)}` : NO_CLIPBOARD);
    } catch (error) {
      if (!(error instanceof Open)) return app.failed(error);
      askOpen(grid.spot() ?? $('#copy'), open.count, {
        act: 'kopyala',
        mask: () => copy(range, { from, personal: open.flags }),
        leave() {
          consent.give(open.places);
          copy(range, { from, agreed: true });
        },
      });
    }
  }
  let turn = 0;
  /** Counts what is selected, and adds it up when there are numbers. */
  async function measure(range) {
    const own = ++turn;
    if (!range) return app.status.selected(null);
    const cells = (range.bottom - range.top + 1) * (range.right - range.left + 1);
    app.status.selected({ cells, range });
    if (range.bottom - range.top >= MOST) return;
    const rows = await rowsOf(range).catch(() => null);
    if (own !== turn || !rows) return;
    let sum = 0;
    let count = 0;
    const currencies = new Set();
    const numbers = grid.layout
      .slice(range.left, range.right + 1)
      .map(({ type, name, place }) => ({ type: measured(type), name, place }))
      .filter(({ type, name }) => addsUp(type, name));
    for (const { type, place } of numbers) {
      for (const row_ of rows) {
        const value = readOrdered(row_.values[place] ?? '', type);
        if (Number.isNaN(value)) continue;
        sum += value;
        count++;
        if (currencyOf(row_.values[place])) currencies.add(currencyOf(row_.values[place]));
      }
    }
    const write = (value) => (numbers.length === 1 ? valueText({ ...numbers[0].type, plain: false }, value) : amount(value));
    app.status.selected({ cells, range, ...(count > 1 && currencies.size < 2 && { sum: write(Number(sum.toPrecision(14))), mean: write(sum / count) }) });
  }

  // One row with all its columns, also the way to read and edit on a phone

  /** Keeps what is being written in the open row, for the moments when nobody presses "Kaydet" first. */
  let finish = null;
  /** With a `column` its value is opened for writing right away. */
  function row(record, offset, column) {
    if (!record) return;
    let writing = null;
    finish = () => writing?.save();
    const body = h('div');
    const back = iconButton('up', 'Önceki satır', { onclick: () => step(-1) });
    const next = iconButton('down', 'Sonraki satır', { onclick: () => step(1) });
    const own = panel({
      key: 'row',
      title: '',
      body,
      foot: [
        h('button', { type: 'button', class: 'line-button', onclick: () => copyRow() }, 'Kopyala'),
        h('button', { type: 'button', class: 'link', onclick: () => (own.close(), remove(record.id)) }, 'Satırı çıkar'),
        h('span', { class: 'row-steps' }, back, next),
      ],
      opener: document.getElementById('grid'),
      onclose: () => (writing = null),
    });
    const aside = own.body.parentElement;

    async function copyRow() {
      const { table, options } = session;
      const text = harmless(options.columns.map((own_, i) => `${columnName(table, own_)}: ${record.values[i]}`).join('\n'));
      const open = record.states.filter((state) => state === OPEN).length + (table.openHeadings?.length ?? 0);
      toast((await copyText(text)) ? `Satır kopyalandı${stillOpen(open)}` : NO_CLIPBOARD);
    }
    async function step(by) {
      const { table, view } = session;
      const goal = offset + by;
      if (goal < 0 || goal >= view.total) return;
      finish();
      const [found] = await host.run('rows', { table, view, offset: goal, limit: 1 });
      if (!found) return;
      offset = goal;
      record = found;
      writing = null;
      grid.activate(offset, grid.active?.place ?? 0);
      draw();
    }
    const cellOf = (own_, place) => ({
      offset,
      place,
      id: record.id,
      column: own_,
      name: columnName(session.table, own_),
      value: record.values[place] ?? '',
      state: record.states[place],
      flags: record.flags[place],
      locked: record.locked.has(own_),
      row: record,
    });
    async function write(cell) {
      const { source, edit } = await host.run('source', { table: session.table, id: cell.id });
      writing = editor(cell, edit?.get(cell.column) ?? source[cell.column] ?? '');
      draw();
      writing.field.focus({ preventScroll: true });
      writing.element.scrollIntoView({ block: 'nearest' });
    }
    const draw = () => redraw(aside, fill);
    function fill() {
      const { table, options, view } = session;
      own.title.textContent = `${num(rowNumber(table, record.id))}. satır`;
      own.intro.textContent = `${num(view.total)} satırdan ${num(offset + 1)}. sırada`;
      back.disabled = offset <= 0;
      next.disabled = offset >= view.total - 1;
      body.replaceChildren(h('dl', { class: 'record' }, ...options.columns.map((own_, place) => line(cellOf(own_, place)))));
    }
    function line(cell) {
      const { state, name } = cell;
      const key = (what) => ({ key: `${what}-${cell.column}` });
      const label = h('dt', null, h('button', { type: 'button', title: 'Sütun menüsünü aç', 'aria-haspopup': 'dialog', data: key('name'), onclick: ({ currentTarget }) => app.columnMenu.show(cell.column, currentTarget) }, name));
      if (writing?.column === cell.column) return h('div', { class: 'writing' }, label, h('dd', null, writing.element));
      const more = iconButton('more', `${name}: hücre işlemleri`, { 'aria-haspopup': 'menu', 'aria-expanded': 'false', data: key('more'), onclick: () => menu(cell, more, () => write(cell)) });
      return h(
        'div',
        { class: state === OPEN ? 'open' : '' },
        label,
        h(
          'dd',
          null,
          // An address breaks before its @ if it has to, not in the middle of a word.
          h('span', null, cell.value ? cell.value.split(/(?=@)/).flatMap((part, i) => (i ? [h('wbr'), part] : part)) : h('i', null, 'boş')),
          state === OPEN && h('button', { type: 'button', class: 'link warm', data: key('mask'), onclick: () => mask(cell) }, 'Maskele'),
          state === MASKED && h('button', { type: 'button', class: 'tag', title: 'Maskeyi kaldır', data: key('mask'), onclick: () => unmask(cell) }, ring(), 'maskeli'),
          state === GUARDED && h('span', { class: 'tag', title: 'Çıktıda formül olarak çalışmaz' }, ring(), 'etkisiz'),
          !locked(cell) && iconButton('edit', `${name} değerini düzenle`, { data: key('edit'), onclick: () => write(cell) }),
          more,
        ),
      );
    }
    /** The field outlives the drawings around it, so nothing that has been typed gets lost. */
    function editor(cell, before) {
      const data = { key: `edit-${cell.column}` };
      const field = h('textarea', { class: 'input', rows: 2, spellcheck: false, 'aria-label': cell.name, data });
      field.value = before;
      const untouched = field.value;
      const leave = () => {
        writing = null;
        draw();
      };
      const save = () => {
        const { value } = field;
        leave();
        if (value !== untouched) app.edited({ ...cell, value: keepBreaks(value, before), before });
      };
      field.onkeydown = (event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          leave();
        } else if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
          event.preventDefault();
          save();
        }
      };
      const element = h('div', { class: 'stack' }, field, h('div', { class: 'field-row' }, h('button', { type: 'button', class: 'line-button', data, onclick: save }, 'Kaydet'), h('button', { type: 'button', class: 'link', data, onclick: leave }, 'Vazgeç')));
      return { column: cell.column, field, element, save };
    }
    own.refresh = async () => {
      const { table, view } = session;
      if (!table) return own.close();
      const { id } = record;
      const [found] = await host.run('byId', { table, ids: [id] });
      if (!found) return own.close();
      record = found;
      const at = app.offsetOf(id);
      if (at >= 0) offset = at;
      if (offset >= view.total) offset = Math.max(0, view.total - 1);
      draw();
    };
    draw();
    if (column !== undefined) {
      const cell = cellOf(column, session.options.columns.indexOf(column));
      if (!locked(cell)) write(cell).catch(app.failed);
    }
    return own;
  }

  return { mask, unmask, menu, copy, measure, row, locked, finish: () => finish?.() };
}
