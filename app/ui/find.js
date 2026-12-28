// Search inside the table. While it is open, it takes the place of the tools.
import { DETECTORS } from '../engine/detect.js';
import { columnName, wholeView } from '../engine/table.js';
import { $, choice, debounce, h, icon, iconButton, select, toggle } from './dom.js';
import { lower, num, percent } from './format.js';
import { popover } from './layers.js';

export function createFind(app) {
  const { session } = app;
  const tools = $('.tools');
  const box = $('#find');
  const input = $('#find-input');
  const count = $('#find-count');
  const open = iconButton('search', 'Tabloda ara ( / )', { id: 'find-open', onclick: () => show() });
  const settings = iconButton('filter', 'Arama ayarları', { id: 'find-settings', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', onclick: () => configure() });
  const take = h('button', { type: 'button', class: 'text-button take', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', onclick: () => app.output.results(take) }, icon('download'), h('span', null, 'Sonuçları aktar'));
  const close = iconButton('close', 'Aramayı kapat', { id: 'find-close', onclick: () => hide() });
  const expand = iconButton('expand', 'Tabloyu genişlet', { id: 'expand', 'aria-pressed': 'false', onclick: () => app.expand() });
  box.prepend(h('span', { class: 'find-icon', 'aria-hidden': 'true' }, icon('search')));
  box.append(count, take, settings, close, open, expand);

  const active = () => {
    const { find } = session;
    return !!find.query.trim() || find.onlyOpen || find.onlyGuarded || !!find.kind;
  };
  const search = debounce(() => session.search({ query: input.value }).catch(app.failed), 160);

  function show(query) {
    app.showTable();
    // Over the keyboard of a phone there is room for the field and what it finds, not for the picture as well.
    app.deepen?.(true);
    box.classList.add('on');
    tools.classList.add('finding');
    if (query !== undefined) {
      input.value = query;
      session.search({ query }).catch(app.failed);
    }
    input.focus();
    input.select();
    draw();
  }
  function hide(focus = true) {
    search.cancel();
    const was = active();
    input.value = '';
    box.classList.remove('on');
    tools.classList.remove('finding');
    if (was) session.search({ query: '', onlyOpen: false, onlyGuarded: false, column: null, exact: false, kind: 0 }).catch(app.failed);
    if (focus) app.grid.focus();
  }
  function configure() {
    const { table, find } = session;
    const columns = [['', 'Tüm sütunlar'], ...table.options.columns.map((column) => [String(column), columnName(table, column)])];
    const list = select({
      label: 'Aranacak sütun',
      options: columns,
      value: find.column === null ? '' : String(find.column),
      change: (value) => session.search({ column: value === '' ? null : Number(value) }).catch(app.failed),
    });
    const only = choice({
      label: 'Gösterilecek satırlar',
      options: [
        ['all', 'Tüm satırlar'],
        ['open', 'Maskelenmemiş'],
        ['guarded', 'Formül gibi başlayan'],
      ],
      value: find.onlyOpen ? 'open' : find.onlyGuarded ? 'guarded' : find.kind ? '' : 'all',
      change: (value) => session.search({ onlyOpen: value === 'open', onlyGuarded: value === 'guarded', kind: 0 }).catch(app.failed),
    });
    // The heading may hold such a cell too, but it is no row to show.
    only.buttons[1].disabled = !find.onlyOpen && !wholeView(table, { onlyOpen: true }).total;
    only.buttons[2].disabled = !find.onlyGuarded && !wholeView(table, { onlyGuarded: true }).total;
    popover(
      settings,
      [
        h('h3', { class: 'popover-title' }, 'Arama ayarları'),
        h('label', { class: 'field' }, h('span', null, 'Sütun'), h('span', { class: 'select' }, list, icon('down'))),
        toggle({
          label: 'Tam hücre eşleşmesi',
          note: 'Yalnızca hücrenin tamamı aranan metinse bulur.',
          on: find.exact,
          change: (exact) => session.search({ exact }).catch(app.failed),
        }).element,
        h('div', { class: 'field' }, h('span', null, 'Satırlar'), only.element),
      ],
      { label: 'Arama ayarları' },
    );
  }

  input.oninput = () => (session.table?.memory ? session.search({ query: input.value }).catch(app.failed) : search());
  input.onkeydown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      hide();
    } else if (event.key === 'Enter' || event.key === 'ArrowDown') {
      event.preventDefault();
      if (session.view?.total) {
        app.grid.focus();
        app.grid.activate(0, 0);
      }
    }
  };

  function draw() {
    const { find, view, table } = session;
    if (!table) return hide(false);
    const on = active();
    if (on && !box.classList.contains('on')) {
      box.classList.add('on');
      tools.classList.add('finding');
    }
    if (document.activeElement !== input) input.value = find.query;
    const kind = DETECTORS.find(({ flag }) => flag === find.kind);
    const what = kind ? `, ${lower(kind.title)}` : find.onlyOpen ? ', maskelenmemiş' : find.onlyGuarded ? ', formül gibi başlayan' : '';
    count.textContent = on && view ? (view.total ? `${num(view.total)} satır${what}` : 'Sonuç yok') : '';
    take.hidden = !on || !view?.total;
    settings.classList.toggle('configured', find.column !== null || find.exact || find.onlyOpen || find.onlyGuarded || !!find.kind);
  }

  return {
    open: show,
    hide,
    draw,
    active,
    searching(done) {
      count.textContent = `Aranıyor ${percent(done)}`;
    },
    /** Rows that need attention: 'open', 'guarded', or the flag of one kind of personal data. */
    only(which) {
      app.showTable();
      box.classList.add('on');
      tools.classList.add('finding');
      return session
        .search({ query: '', column: null, onlyOpen: which === 'open', onlyGuarded: which === 'guarded', kind: typeof which === 'number' ? which : 0 })
        .catch(app.failed);
    },
    expandButton: expand,
  };
}
