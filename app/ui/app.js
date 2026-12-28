// Puts the page together: every module does one thing, this file lets them know about each other.
import workerSource from 'bundle:../worker.js';
import { sizeText } from '../engine/files.js';
import { columnName, dataRows, offsetOf, wholeView } from '../engine/table.js';
import { answerPanel } from './answers.js';
import { auditPanel } from './audit.js';
import { createCells } from './cell.js';
import { careOf, headChart } from './charts.js';
import { createColumnMenu } from './column.js';
import { columnsPanel } from './columns.js';
import { createCommand } from './command.js';
import { rowNumber, whyNothing } from './difference.js';
import { $, choice, h, icon, isWriting, motionless, ring } from './dom.js';
import { createFiles } from './files.js';
import { createFind } from './find.js';
import { num } from './format.js';
import { createGrid } from './grid.js';
import { openGuide, openPrivacy, wipe } from './guide.js';
import { historyPanel } from './history.js';
import { createHost } from './host.js';
import { closePanel, closePopover, menuItems, narrow, openPanel, popover, tight, toast, wide } from './layers.js';
import { createOutput } from './output.js';
import { createPreview } from './preview.js';
import { createRecipes } from './recipes.js';
import { hand } from './save.js';
import { createSession } from './session.js';
import { createStage } from './stage.js';
import { createStatus } from './status.js';

const THEME = 'nihandar-tema';
const root = document.documentElement;
const { body } = document;
const host = createHost(workerSource);
const session = createSession(host);
const app = { host, session };
/** The last finished profile: headers keep their drawings while the next one is being worked out. */
let known = null;
let told = false;
/** Beside a panel the last step stands next to undo; only a single record has no room for them. */
const historyInSight = () => wide.matches && !body.classList.contains('expanded') && openPanel()?.key !== 'row';

const NO_FILE = 'Önce bir dosya açın';
const REASONS = {
  NotReadableError: 'Dosya artık okunamıyor. Taşınmadığından ve başka bir programda açık olmadığından emin olup yeniden seçin.',
  NotFoundError: 'Dosyaya ulaşılamıyor. Yerinde olup olmadığına bakıp yeniden seçin.',
};

Object.assign(app, {
  describe: (error) => REASONS[error?.name] ?? (error?.message || 'İşlem tamamlanamadı.'),
  failed(error) {
    if (!error || error.name === 'AbortError') return null;
    if (!(error instanceof Error) || error instanceof TypeError) console.error(error);
    toast(app.describe(error), { stay: 9000 });
    return null;
  },

  // Changing the table

  /** Resolves with the new table, or null when nothing came of it. A command without any effect says why. */
  async change(order, { quiet = false } = {}) {
    const { count, table } = session;
    try {
      const next = await session.change(order);
      if (session.count === count) order.kind === 'change' && toast(whyNothing(table, next));
      else if (!quiet) app.notice();
      return next;
    } catch (error) {
      return app.failed(error);
    }
  },
  /** Says what has just happened and offers the way back. The history does both wherever it is in sight. */
  notice() {
    const { brief } = session.steps[session.at];
    if (historyInSight()) app.command.say(brief);
    else toast([brief, app.status.unsaid()].filter(Boolean).join('. '), { action: 'Geri al', run: () => app.travel(-1) });
  },
  async travel(by) {
    // What is still being worked out goes first; the steps before it are another matter.
    if (by < 0 && session.working) {
      session.stop();
      toast('Durduruldu');
      return false;
    }
    try {
      const { steps, at } = session;
      const moved = await session.travel(at + by);
      if (!moved) return false;
      const text = by < 0 ? `Geri alındı: ${steps[at].brief}` : `Yinelendi: ${steps[session.at].brief}`;
      if (historyInSight()) app.command.say(text);
      else toast(text);
      return true;
    } catch (error) {
      return app.failed(error);
    }
  },
  edit: (cell) => app.grid.edit(cell.offset, cell.place),
  async edited({ id, column, value }) {
    if (value.includes('\0')) return toast('Hücrede geçersiz bir karakter var');
    const { table } = session;
    const name = columnName(table, column);
    await app.change({ changes: [{ id, column, value }], label: `${num(rowNumber(table, id))}. satır, ${name} değiştirildi` }, { quiet: true });
    if (told) return;
    told = true;
    toast('Değişiklik yalnızca bu tabloda. Dosyanızın aslı aynı kaldı.', { action: 'Geri al', run: () => app.travel(-1) });
  },

  // Finding the way

  offsetOf: (id) => offsetOf(session.table, session.view, id),
  /** `next` tells whether there is more to walk through; on small screens only a note can offer the way on. */
  async goTo(id, place = 0, { next } = {}) {
    const { table } = session;
    app.showTable();
    if (table.options.hasHeaders && !id) return app.columnMenuFor(table.options.columns[Math.max(0, place)]);
    let offset = app.offsetOf(id);
    if (offset < 0 && session.view.narrowed) {
      app.find.hide(false);
      await session.search({ query: '', onlyOpen: false, onlyGuarded: false, column: null, exact: false, kind: 0 });
      offset = app.offsetOf(id);
    }
    if (offset < 0) return toast('Bu satır çıktıda yer almıyor');
    if (openPanel() && !wide.matches) closePanel();
    deepen(true);
    app.grid.reveal(offset, Math.max(0, place), { center: true });
    app.grid.activate(offset, Math.max(0, place), { scroll: false });
    app.grid.focus();
    if (next === undefined || wide.matches) return;
    const where = `${num(rowNumber(table, id))}. satır, ${columnName(table, table.options.columns[Math.max(0, place)])}`;
    toast(where, next ? { action: 'Sıradakini göster', run: app.status.nextOpen } : {});
  },
  goToColumn(column) {
    app.showTable();
    if (openPanel() && !wide.matches) closePanel();
    // A list shows a few columns of each row; any other one can only be shown by its own menu.
    if (app.grid.list || !session.view.total) return app.columnMenuFor(column);
    const place = session.table.options.columns.indexOf(column);
    app.grid.activate(app.grid.active?.offset ?? app.grid.top, place);
    app.grid.focus();
  },
  columnMenuFor(column) {
    app.grid.reveal(0, session.table.options.columns.indexOf(column));
    // The list on small screens shows a head for its main columns only.
    app.columnMenu.show(column, $(`.head-cell[data-column="${column}"]`) ?? $('#grid'));
  },
  showTable: () => view('table'),
  showText: () => view('text'),
  deepen,
  expand(on = !body.classList.contains('expanded')) {
    if (on && openPanel()) closePanel();
    body.classList.toggle('expanded', on);
    const button = app.find.expandButton;
    button.setAttribute('aria-pressed', String(on));
    button.title = on ? 'Tabloyu daralt' : 'Tabloyu genişlet';
    button.setAttribute('aria-label', button.title);
    button.replaceChildren(icon(on ? 'collapse' : 'expand'));
    app.grid.relayout();
    app.command.hints();
    app.stage.hold();
  },
  outputChanged() {
    app.preview?.draw();
    if (session.table) app.status.draw();
    openPanel()?.outputChanged?.();
  },
  /** The id of the first row below the headings, as the table is shown now. */
  async firstRow() {
    const { table } = session;
    const [row] = await host.run('rows', { table, view: wholeView(table), offset: 0, limit: 1 });
    return row?.id;
  },
  /** The first rows as they leave the page, for the page that opens a locked file. */
  async firstRows(table, limit) {
    const rows = await host.run('rows', { table, view: wholeView(table), offset: 0, limit });
    return { header: table.options.columns.map((column) => columnName(table, column)), rows: rows.map(({ values }) => values) };
  },
  answer: (ask, result, remark) => answerPanel(app, ask, result, remark),
  act(action) {
    const { name } = action;
    if (!session.table && !['open', 'paste', 'merge', 'help', 'theme'].includes(name)) return toast(NO_FILE);
    return ACTIONS[name]?.(action);
  },
  wipe: () => wipe(app),
});

const ACTIONS = {
  export({ format, delimiter }) {
    app.output.set({ ...(format && { format }), ...(delimiter && { delimiter }) });
    app.output.download();
  },
  undo: () => app.travel(-1),
  redo: () => app.travel(1),
  theme: ({ to }) => setTheme(to ?? (root.dataset.theme === 'light' ? 'dark' : 'light')),
  /** Without a row it is the first one that is shown. */
  async heading({ row }) {
    const id = row === undefined ? await app.firstRow().catch(app.failed) : row - 1 + Number(session.options.hasHeaders);
    if (id !== undefined && id !== null) await app.files.startAtRow(id);
  },
  goto: ({ row, column }) => (column === undefined ? app.goTo(row - 1 + Number(session.options.hasHeaders)) : app.goToColumn(column)),
  async search({ query, column }) {
    app.find.open(query);
    if (column !== undefined && column !== null) await session.search({ column }).catch(app.failed);
  },
  open: () => app.files.choose(),
  merge: () => app.files.merge(),
  paste: () => app.files.paste(),
  copy: () => app.output.copy(),
  audit: () => app.panels.audit(),
  columns: () => app.panels.columns(),
  help: openGuide,
  recipe: ({ id }) => app.recipes.apply(id),
  saveRecipe({ title }) {
    if (!title) return app.panels.recipes();
    try {
      return app.recipes.save(title);
    } catch (error) {
      return app.failed(error);
    }
  },
  reset: () => session.travel(0).then((moved) => moved && toast('Tablo ilk hâline döndü', { action: 'Yinele', run: () => session.travel(session.steps.length - 1).catch(app.failed) }), app.failed),
  vault: () => app.output.lock(),
  wipe: () => app.wipe(),
  fingerprint: () => (app.output.last ? app.output.fingerprint() : toast('Parmak izi, dosyayı indirdiğinizde oluşur')),
  history: () => app.panels.history(),
};

app.grid = createGrid({
  host,
  scroller: $('#grid'),
  rail: $('#rail'),
  events: {
    failed: (error) => app.failed(error),
    headed: (cells) => drawCharts(cells),
    drawn: () => app.stage?.threads(),
    active: (_, range) => app.cells.measure(range),
    editable(cell) {
      const why = app.cells.locked(cell);
      if (why) toast(why, cell.state === 3 ? { action: 'Maskeyi kaldır', run: () => app.cells.unmask(cell) } : {});
      return !why;
    },
    edit: (cell) => app.edited(cell),
    row: (row, offset) => app.cells.row(row, offset),
    mask: (cell) => app.cells.mask(cell),
    menu: (cell, at) => app.cells.menu(cell, at),
    column: (column, cell) => app.columnMenu.show(column, cell),
    copy: (range) => app.cells.copy(range),
    hover: (cell) => app.stage.hover(cell),
  },
});
app.stage = createStage({
  host,
  session,
  grid: app.grid,
  async onpick(offset, place) {
    const [row] = await host.run('rows', { table: session.table, view: wholeView(session.table), offset, limit: 1 });
    if (row) app.goTo(row.id, place);
  },
});
app.cells = createCells(app);
app.columnMenu = createColumnMenu(app);
app.output = createOutput(app);
app.preview = createPreview(app);
app.recipes = createRecipes(app);
app.status = createStatus(app);
app.find = createFind(app);
app.command = createCommand(app);
app.files = createFiles(app);

/** Pressing the button of the open panel closes it again. */
const panelOf = (key, open) => () => (openPanel()?.key === key ? closePanel() : session.table ? open() : toast(NO_FILE));
app.panels = {
  audit: panelOf('audit', () => auditPanel(app)),
  columns: panelOf('columns', () => columnsPanel(app)),
  history: panelOf('history', () => historyPanel(app)),
  recipes: panelOf('recipes', () => app.recipes.open()),
};

// The parts of the page that only need words

const fill = (id, onclick, ...content) => {
  const button = $('#' + id);
  button.onclick = onclick;
  button.replaceChildren(...content);
  return button;
};
const label = (text) => h('span', null, text);
fill('open-file', () => app.files.choose(), label('Dosya aç'));
fill('paste', () => app.files.paste(), label('Veri yapıştır'));
fill('privacy', () => openPrivacy(app, $('#privacy')), ring(), label('Bu cihazda işlenir'));
fill('help', openGuide, label('Kılavuz'));
const counter = h('em', { hidden: true });
fill('audit', app.panels.audit, h('span', null, h('span', { class: 'full' }, 'Veri kontrolü'), h('span', { class: 'brief' }, 'Kontrol')), counter);
const shownColumns = h('small', { hidden: true });
fill('columns', app.panels.columns, label('Sütunlar'), shownColumns);
fill('merge', () => app.files.merge(), h('span', null, h('span', { class: 'long' }, 'Dosyaları birleştir'), h('span', { class: 'short' }, 'Birleştir')));
fill('recipes', app.panels.recipes, label('Tarifler'));
for (const id of ['audit', 'columns', 'merge', 'recipes']) $('#' + id).setAttribute('aria-haspopup', 'dialog');

const views = choice({
  label: 'Görünüm',
  options: [
    ['table', 'Tablo'],
    ['text', 'Çıktı önizleme'],
  ],
  value: 'table',
  change: (key) => view(key),
});
$('#view-choice').append(views.element);
function view(key) {
  const text = key === 'text';
  if (body.classList.contains('reading') === text) return;
  body.classList.toggle('reading', text);
  views.show(key);
  $('#table').hidden = text;
  $('#text-view').hidden = !text;
  if (text) app.preview.draw();
  else app.grid.relayout();
  app.stage.hold();
}

function drawIdentity() {
  const { file, table } = session;
  const name = $('#file-name');
  const facts = $('#file-facts');
  if (!table) {
    name.replaceChildren('Açık dosya yok');
    facts.replaceChildren();
    document.title = 'Nihandar';
    return;
  }
  const button = h('button', { type: 'button', title: file.name, 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => fileMenu(button) }, h('span', null, file.name), icon('down', 18));
  name.replaceChildren(button);
  const parts = [
    file.sample && 'Örnek veri',
    file.files && `${num(file.files)} dosyadan`,
    `${num(dataRows(table))} satır`,
    `${num(table.options.columns.length)} sütun`,
    sizeText(file.size),
  ].filter(Boolean);
  facts.replaceChildren(...parts.map((part, i) => h('span', null, i > 0 && h('i', { class: 'dot', 'aria-hidden': 'true' }), part)));
  document.title = `${file.name} · Nihandar`;
}
function fileMenu(button) {
  const { file } = session;
  popover(
    button,
    menuItems([
      file.reopen && ['file', 'Başka biçimde oku', () => file.reopen(), { note: 'Sayfa, ayırıcı veya kodlama seçin' }],
      file.original && ['download', 'Özgün dosyayı indir', () => hand([file.original], file.original.name, 'application/octet-stream')],
      null,
      ['upload', 'Başka dosya aç', () => app.files.choose()],
      ['paste', 'Veri yapıştır', () => app.files.paste()],
      ['rows', 'Örnek veriyi aç', () => app.files.restoreSample().catch(app.failed), { disabled: !!file.sample && !session.changed }],
      null,
      // Small screens have no room for these elsewhere.
      (tight.matches || innerHeight < 600) && (body.classList.contains('reading') ? ['rows', 'Tabloya dön', app.showTable] : ['show', 'Çıktıyı metin olarak gör', app.showText]),
      !wide.matches && ['undo', 'Geçmiş', () => app.panels.history()],
      tight.matches && ['help', 'Kılavuz', openGuide],
      tight.matches && ['lock', 'Gizlilik', () => openPrivacy(app, $('#file-name button'))],
      null,
      ['trash', 'Tabloyu bellekten sil', () => app.wipe()],
    ]),
    { menu: true, label: 'Dosya işlemleri' },
  );
}

function drawTools() {
  const { table } = session;
  const pending = table?.pendingCount ?? 0;
  body.classList.toggle('burning', pending > 0);
  counter.hidden = !pending;
  counter.textContent = num(pending);
  $('#audit').setAttribute('aria-label', pending ? `Veri kontrolü, ${num(pending)} hücre maskelenmemiş` : 'Veri kontrolü');
  const partly = !!table && table.options.columns.length < table.width;
  shownColumns.hidden = !partly;
  if (partly) shownColumns.textContent = `${num(table.options.columns.length)}/${num(table.width)}`;
}

let care = { of: null, columns: null };
function drawCharts(cells = document.querySelectorAll('.head-cell[data-column]')) {
  const { table } = session;
  if (!known || !table) return;
  if (care.of !== table) care = { of: table, columns: careOf(table) };
  for (const cell of cells) {
    const column = Number(cell.dataset.column);
    const own = known.get(column);
    const room = cell.clientWidth - 24;
    cell.querySelector('.head-chart').replaceChildren(...(own && room > 16 ? [headChart(own, care.columns.get(column), room)] : []));
  }
}

/** What stands in the place of the rows when there are none. */
function drawEmpty() {
  const { table, view: found, find } = session;
  const box = $('#grid-empty');
  const none = !table || !found?.total;
  box.hidden = !none;
  $('#grid').classList.toggle('bare', !table);
  if (!none) return;
  const press = (text, run, solid) => h('button', { type: 'button', class: solid ? 'solid-button' : 'line-button', onclick: run }, text);
  if (!table)
    return box.replaceChildren(
      h('p', { class: 'empty-title' }, 'Bir dosya bırakın ya da seçin'),
      h('p', null, 'Excel, CSV, JSON, XML, PDF ve Word belgeleri açılır.'),
      h('div', { class: 'field-row' }, press('Dosya aç', () => app.files.choose(), true), press('Örnek veriyle dene', () => app.files.sample().catch(app.failed))),
    );
  if (found.narrowed && !find.query.trim() && (find.onlyOpen || find.onlyGuarded))
    // The filter stays when its last row is gone: jumping back to every row would widen what is exported from here.
    return box.replaceChildren(
      h('p', { class: 'empty-title' }, find.onlyOpen ? 'Maskelenmemiş hücre kalmadı' : 'Formül gibi başlayan hücre kalmadı'),
      h('div', { class: 'field-row' }, press('Tüm satırları göster', () => app.find.hide())),
    );
  if (found.narrowed)
    return box.replaceChildren(
      h('p', { class: 'empty-title' }, find.query.trim() ? `“${find.query.trim().slice(0, 60)}” bulunamadı` : 'Böyle bir satır yok'),
      h(
        'p',
        null,
        find.column !== null || find.exact || find.onlyOpen || find.onlyGuarded || find.kind
          ? 'Arama ayarlarını gevşetmeyi deneyin.'
          : table.count < table.length || table.options.columns.length < table.width
            ? 'Çıkarılan satırlarda ve gizlenen sütunlarda arama yapılmaz.'
            : 'Tablonun tamamına bakıldı. Daha kısa ya da farklı yazmayı deneyin.',
      ),
      h('div', { class: 'field-row' }, press('Aramayı temizle', () => app.find.hide())),
    );
  return box.replaceChildren(h('p', { class: 'empty-title' }, 'Tabloda yalnızca başlıklar var'), h('p', null, 'Bu dosyada hiç satır yok.'));
}

// Theme

const theme = $('#theme');
function drawTheme(name) {
  root.dataset.theme = name;
  $('meta[name="theme-color"]').content = name === 'light' ? '#f8fafb' : '#07090b';
  theme.title = name === 'light' ? 'Koyu temaya geç' : 'Açık temaya geç';
  theme.setAttribute('aria-label', theme.title);
  app.stage.theme(name);
  app.grid.recolor();
}
function setTheme(name) {
  if (root.dataset.theme === name) return;
  try {
    localStorage.setItem(THEME, name);
  } catch {
    // The choice lasts as long as the page.
  }
  if (!document.startViewTransition || motionless.matches) return drawTheme(name);
  const box = theme.getBoundingClientRect();
  root.style.setProperty('--from', `${Math.round(box.left + box.width / 2)}px ${Math.round(box.top + box.height / 2)}px`);
  document.startViewTransition(() => drawTheme(name));
}
theme.replaceChildren(icon('theme'));
theme.onclick = () => ACTIONS.theme({});

// Keeping everything in step

session.on(async (what) => {
  const { table } = session;
  if (what.has('file')) {
    // Nothing of the file before stays behind, on the screen or in memory.
    known = null;
    care = { of: null, columns: null };
    told = false;
    closePopover();
    if (openPanel()) closePanel();
    app.output.fresh(session.file?.output);
    app.preview.clear();
    app.command.clear();
    app.status.exported(null);
    app.status.rewind();
    app.stage.seal(null);
    app.showTable();
    if (body.classList.contains('expanded')) app.expand(false);
    body.classList.toggle('empty', !table);
  }
  if (what.has('table') || what.has('view')) {
    try {
      if (table) await app.grid.show(table, session.view, { reset: what.has('file') });
      else app.grid.clear();
    } catch (error) {
      app.failed(error);
    }
    if (table !== session.table) return;
    drawEmpty();
    app.find.draw();
  }
  if (what.has('table')) {
    app.stage.sync();
    // A changed table is no longer the one that was sealed.
    if (app.stage.sha && app.output.last?.table !== table) app.stage.seal(null);
    drawIdentity();
    drawTools();
    app.output.draw();
    app.command.hints();
    app.command.refresh();
    app.preview.draw();
    openPanel()?.refresh?.();
    app.columnMenu.refresh();
  } else if (what.has('view')) app.stage.threads();
  if (what.has('trial')) {
    const { trial } = session;
    app.grid.tryOut(trial);
    app.stage.tryOut(trial);
    app.command.outcome();
  }
  if (what.has('trying')) app.command.outcome();
  if (what.has('steps')) app.status.history();
  if (what.has('profile')) {
    const { profile } = session;
    known = new Map(profile.map((own) => [own.column, own]));
    app.grid.peaks(new Map(profile.filter(({ kind, min, max }) => kind === 'number' && min >= 0 && max > 0).map(({ column, max }) => [column, max])));
    drawCharts();
    app.columnMenu.refresh();
  }
  if (what.has('repeats')) {
    app.command.hints();
    if (openPanel()?.key === 'audit') openPanel().refresh();
  }
  if (what.has('options') && ['audit', 'columns'].includes(openPanel()?.key)) openPanel().refresh();
  if (what.has('searching')) app.find.searching(session.searched);
  if (what.has('table') || what.has('trial') || what.has('working')) app.status.draw();
});

addEventListener('panel', () => {
  const key = openPanel()?.key;
  for (const id of ['audit', 'columns', 'recipes']) $('#' + id).setAttribute('aria-expanded', String(key === id));
  app.stage.hold();
});
let sizing = 0;
addEventListener('resize', () => {
  cancelAnimationFrame(sizing);
  sizing = requestAnimationFrame(() => {
    if (!wide.matches && body.classList.contains('expanded')) app.expand(false);
    app.stage.fit();
    app.grid.relayout();
    app.command.hints();
    app.status.draw();
    keepInSight();
  });
});
/** Changes live in this tab only, so the browser asks before it closes one whose copy nobody has taken yet. */
addEventListener('beforeunload', (event) => {
  if (!session.table || !session.changed || app.output.taken === session.table) return;
  event.preventDefault();
  event.returnValue = true;
});
/** The keyboard of a phone takes half of the screen; what is being written has to stay above it. */
function keepInSight() {
  const field = document.activeElement;
  if (isWriting(field) && field.closest('#panel, dialog, .popover')) field.scrollIntoView({ block: 'nearest' });
}
visualViewport?.addEventListener('resize', keepInSight);
document.fonts?.ready.then(() => session.table && (app.grid.relayout(), app.command.hints()));

/** On small screens the table slides over the picture as soon as somebody reads on. */
function deepen(on) {
  body.classList.toggle('deep', on && !wide.matches && !!session.table);
}
{
  let from = null;
  const deep = deepen;
  $('#grid').addEventListener('scroll', ({ target }) => target.scrollTop > 12 && deep(true), { passive: true });
  $('#grid').addEventListener('keydown', ({ key }) => /^(Arrow|Page|End|Enter)/.test(key) && deep(true));
  $('#main').addEventListener('touchstart', ({ touches }) => (from = touches[0].clientY), { passive: true });
  $('#main').addEventListener(
    'touchmove',
    ({ touches, target }) => {
      if (from === null) return;
      const by = touches[0].clientY - from;
      if (by < -14) deep(true);
      else if (by > 14 && !($('#grid').contains(target) && $('#grid').scrollTop > 0)) deep(false);
    },
    { passive: true },
  );
  $('#main').addEventListener('wheel', ({ deltaY }) => (deltaY > 0 ? deep(true) : $('#grid').scrollTop <= 0 && deep(false)), { passive: true });
  $('#command-input').addEventListener('focus', () => deep(false));
  session.on((what) => what.has('file') && deep(false));
}

document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.isComposing || document.querySelector('dialog[open]')) return;
  const key = event.key.toLowerCase();
  const command = event.ctrlKey || event.metaKey;
  const press = (run) => {
    event.preventDefault();
    run();
  };
  if (command && !event.altKey) {
    if (key === 'k') press(() => app.command.focus());
    else if (key === 's') press(() => app.output.download());
    else if (isWriting(event.target)) return;
    else if (key === 'z') press(() => app.travel(event.shiftKey ? 1 : -1));
    else if (key === 'y') press(() => app.travel(1));
    else if (key === 'f' && session.table) press(() => app.find.open());
    // "Everything" is the table and never the words of the page, which would take open cells along unasked.
    else if (key === 'a' && session.table && !$('#main').inert) press(() => (body.classList.contains('reading') ? app.preview : app.grid).selectAll());
    return;
  }
  // A list of choices takes letters to find an entry.
  if (isWriting(event.target) || event.target.matches?.('select') || event.altKey) return;
  if (key === '/' && session.table) press(() => app.find.open());
  else if (key === '?') press(openGuide);
  else if (key === 'escape') {
    if (openPanel()) press(closePanel);
    else if (body.classList.contains('expanded')) press(() => app.expand(false));
    else if (app.find.active()) press(() => app.find.hide());
  }
});

drawTheme(root.dataset.theme);
drawIdentity();
app.output.draw();
app.stage.start();
root.dataset.ready = '';
app.files
  .sample()
  .catch(app.failed)
  .finally(() => body.classList.remove('starting'));
narrow.addEventListener('change', () => app.stage.hold());
wide.addEventListener('change', () => (body.classList.remove('deep'), app.stage.hold()));
