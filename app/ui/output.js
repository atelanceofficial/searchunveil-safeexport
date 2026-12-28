// The bottom strip: name, format, and the one button that takes the copy out.
import { detect } from '../engine/detect.js';
import { FORMATS, SQL_DIALECTS } from '../engine/formats/index.js';
import { controlReport } from '../engine/report.js';
import { dataRows, openHeading, openRows, subsetTable } from '../engine/table.js';
import { formatCsv } from '../engine/csv.js';
import { utf8 } from '../engine/hash.js';
import { certificatePage } from '../pages/certificate.js';
import { vaultPage } from '../pages/vault.js';
import { likelyNamed, maskAll, maskFlags, openPlaces, readingText } from './advice.js';
import { sealSvg } from './body/seal.js';
import { askOpen, askRows, askToRead, createConsent, openWhere, textSwitch } from './caution.js';
import { $, choice, h, icon, iconButton, isShown } from './dom.js';
import { listed, num } from './format.js';
import { busy, closePopover, menuItems, modal, popover, toast, wide } from './layers.js';
import { askPassword } from './lock.js';
import * as save from './save.js';

const MAIN = ['csv', 'xlsx', 'json'];
const DELIMITERS = [
  [',', 'Virgül', 'Çoğu yazılım ve web servisi bunu bekler.'],
  [';', 'Noktalı virgül', 'Türkçe Excel, CSV dosyasını bununla sütunlara ayırır.'],
  ['\t', 'Sekme', 'Metinlerin içinde virgül ve noktalı virgül çok geçiyorsa.'],
];
const LETTERS = 'Excel’de Türkçe';
const INSIDE = 'Bu özet, parolayla kilitlenen dosyanın içindeki tabloya aittir. Doğrulamak için önce kilidi açıp dosyayı indirin.';
const LOCKED = 'Kilitli dosya indirildi. Parolayı ayrı bir yoldan gönderin.';
const PLAIN = Object.freeze({ format: 'csv', delimiter: ',', byteOrderMark: true, dialect: 'standard', name: null, lock: null });
/** Settings also arrive from recipes and commands; a choice that does not exist is left out. */
const CHOICES = {
  format: FORMATS.map(({ key }) => key),
  delimiter: DELIMITERS.map(([key]) => key),
  dialect: SQL_DIALECTS.map(({ key }) => key),
};
const possible = (change) => Object.fromEntries(Object.entries(change).filter(([name, value]) => !CHOICES[name] || CHOICES[name].includes(value)));
/** The table is no longer the one that the answer was about. */
class Unsettled extends Error {}

export function createOutput(app) {
  const { host, session, stage } = app;
  /** How the copy of this file goes out as long as nobody asks for something else. */
  let usual = PLAIN;
  let state = { ...usual };
  const consent = createConsent();
  /** Columns of text and file names that somebody has been told about. */
  const shown = new Set();
  let last = null;
  let taken = null;
  let working = false;
  let note = null;
  let sheet = null;
  /** Changes with every file, so that an export that is still under way cannot leave its traces with the next one. */
  let life = {};

  const say = (...args) => (note = toast(...args));

  const defaultName = () => {
    const base = (session.file?.name ?? 'veri').replace(/\.[^.\\/]{1,8}$/, '');
    return (save.cleanName(base, '').slice(0, 100) || 'veri') + '-nihandar';
  };
  const extension = () => (state.lock ? 'html' : save.formatOf(state.format).extension);
  /** "Mehmet Yılmaz bordro" tells more than its table does. */
  const isTelling = (own) => (detect(own) | detect(own.replace(/[-_.]+/g, ' '))) !== 0 || !!session.table?.people?.some((name) => own.includes(name));
  /** `title` stands inside of some formats, so a copy with a name of its own must not carry another one along. */
  const plan = (format = state.format, title = (state.name ?? defaultName()).trim() || 'Veri') => {
    return {
      format,
      options: {
        delimiter: state.delimiter,
        byteOrderMark: state.byteOrderMark,
        dialect: state.dialect,
        tableName: title,
        sheetName: title,
        title,
      },
    };
  };

  // The strip

  const name = h('input', { type: 'text', maxlength: 110, autocomplete: 'off', spellcheck: false, 'aria-label': 'Dosya adı' });
  const suffix = h('span');
  const more = h('button', { type: 'button', class: 'more', 'aria-haspopup': 'menu', 'aria-expanded': 'false', data: { key: 'more' }, onclick: () => pickFormat() });
  const formats = choice({
    label: 'Biçim',
    options: MAIN.map((key) => [key, save.formatOf(key).title, save.formatOf(key).note]),
    value: state.format,
    change: (format) => set({ format }),
  });
  const delimiters = choice({ label: 'Ayırıcı', options: DELIMITERS, value: state.delimiter, change: (delimiter) => set({ delimiter }) });
  const dialects = choice({
    label: 'Veritabanı',
    options: SQL_DIALECTS.map(({ key, title }) => [key, title]),
    value: state.dialect,
    change: (dialect) => set({ dialect }),
  });
  const mark = (label, title, onclick) => h('button', { type: 'button', role: 'switch', class: 'mark', 'aria-checked': 'false', title, data: { key: label }, onclick }, h('i'), label);
  const bom = mark(
    LETTERS,
    'Dosyanın başına görünmez bir işaret (BOM) eklenir, Excel ç, ğ, ı, ö, ş ve ü harflerini doğru okur. Başka bir yazılım bu işareti istemiyorsa kapatın.',
    () => set({ byteOrderMark: !state.byteOrderMark }),
  );
  const locked = mark('Parola ile kilitle', 'Dosyayı yalnızca parolayı bilenin açabileceği bir sayfaya dönüştürür.', () => toggleLock());
  const reset = h('button', { type: 'button', class: 'mark quiet', onclick: () => (restore(), say('Dosya adı, ayırıcı ve seçenekler sıfırlandı')) }, 'Sıfırla');
  const summary = h('button', { type: 'button', class: 'export-summary', title: 'Çıktı ayarları', 'aria-haspopup': 'dialog', onclick: () => openSheet() });
  const copy = iconButton('copy', 'Çıktıyı panoya kopyala', { id: 'copy', onclick: () => copyAll() });
  const verb = h('span', null, 'İndir');
  const go = h('button', { type: 'button', class: 'solid-button', id: 'download', onclick: () => download() }, verb, h('i', { class: 'spin', 'aria-hidden': 'true' }));

  const part = (label, content, id) => h('div', { class: 'export-part', id }, h('span', { 'aria-hidden': 'true' }, label), h('div', { class: 'export-value' }, content));
  const nameLabel = h('label', { class: 'export-part name' }, h('span', { 'aria-hidden': 'true' }, 'Dosya adı'), h('span', { class: 'export-value' }, h('span', { class: 'export-name' }, name, suffix)));
  const delimiterPart = part('Ayırıcı', delimiters.element);
  const dialectPart = part('Veritabanı', dialects.element);
  const marks = h('div', { class: 'export-marks' }, bom, locked, reset);
  const folded = h('button', { type: 'button', class: 'folded', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', onclick: () => unfold() });
  const settings = h('div', { class: 'export-parts' }, nameLabel, part('Biçim', [formats.element, more]), delimiterPart, dialectPart, part('Seçenekler', [marks, folded]));
  const strip = $('#export');
  const end = h('div', { class: 'export-end' }, copy, go);
  strip.append(settings, summary, end);

  /** The strip stays one line: with too little room the name gets shorter first, then the options fold into one word. */
  function fit() {
    if (!wide.matches || !strip.contains(marks)) return;
    const held = marks.contains(document.activeElement);
    const { hidden } = reset;
    // Its place is kept free, so that no switch moves away under the pointer.
    reset.hidden = false;
    for (const room of ['', 'close', 'folded']) {
      strip.dataset.room = room;
      if (settings.scrollWidth <= settings.clientWidth) break;
    }
    reset.hidden = hidden;
    if (held && strip.dataset.room === 'folded') folded.focus({ preventScroll: true });
  }
  function unfold() {
    note?.close();
    popover(folded, marks, { label: 'Seçenekler', className: 'marks', onclose: () => (folded.before(marks), fit()) });
  }
  addEventListener('resize', fit);
  document.fonts?.ready.then(fit);

  name.oninput = () => set({ name: name.value });
  name.onkeydown = (event) => {
    if (event.key === 'Enter') {
      sheet?.close();
      download();
    }
    if (event.key === 'Escape') {
      event.stopPropagation();
      set({ name: null });
      name.blur();
    }
  };
  name.onblur = () => !name.value.trim() && set({ name: null });

  function set(change) {
    state = { ...state, ...possible(change) };
    draw();
    app.outputChanged();
  }
  function restore() {
    set(usual);
  }
  function draw() {
    // Once nothing is open any more, an earlier agreement has nothing left to stand for.
    if (!session.table?.pendingCount) consent.clear();
    const { format } = state;
    formats.show(MAIN.includes(format) ? format : 'more');
    const others = !MAIN.includes(format);
    const { title } = save.formatOf(format);
    more.classList.toggle('chosen', others);
    more.setAttribute('aria-label', others ? `Diğer biçimler, ${title} seçili` : 'Diğer biçimler');
    more.replaceChildren(others ? title : 'Diğer', icon('down'));
    delimiters.show(state.delimiter);
    dialects.show(state.dialect);
    delimiterPart.hidden = format !== 'csv';
    dialectPart.hidden = format !== 'sql';
    bom.hidden = format !== 'csv';
    bom.setAttribute('aria-checked', String(state.byteOrderMark));
    locked.setAttribute('aria-checked', String(!!state.lock));
    reset.hidden = Object.keys(usual).every((name) => state[name] === usual[name]);
    if (document.activeElement !== name || state.name === null) name.value = state.name ?? defaultName();
    suffix.textContent = '.' + extension();
    strip.classList.toggle('working', working);
    settings.inert = working;
    go.disabled = copy.disabled = !session.table;
    for (const button of [go, copy]) button.setAttribute('aria-disabled', String(working));
    go.setAttribute('aria-busy', String(working));
    verb.textContent = state.lock ? 'Kilitle ve indir' : 'İndir';
    summary.replaceChildren(
      h('b', null, h('span', null, `${state.name?.trim() || defaultName()}.${extension()}`), icon('up', 18)),
      h('small', null, [title, format === 'csv' && DELIMITERS.find(([key]) => key === state.delimiter)[1].toLocaleLowerCase('tr'), state.lock && 'parolalı'].filter(Boolean).join(', ')),
    );
    const on = [!bom.hidden && state.byteOrderMark && LETTERS, state.lock && 'Parola'].filter(Boolean);
    const chosen = listed(on.map((word, i) => (i ? word.toLocaleLowerCase('tr') : word))) || 'Yok';
    folded.setAttribute('aria-label', `Seçenekler: ${chosen}`);
    folded.replaceChildren(chosen, icon('down'));
    fit();
  }

  // Notes appear above the strip, right where these open.
  function pickFormat() {
    note?.close();
    popover(
      more,
      menuItems(FORMATS.filter(({ key }) => !MAIN.includes(key)).map(({ key, title, note: small }) => [null, title, () => set({ format: key }), { note: small, checked: key === state.format }])),
      { menu: true, label: 'Diğer biçimler', className: 'formats' },
    );
  }
  function toggleLock() {
    if (state.lock) return set({ lock: null });
    if (!globalThis.crypto?.subtle) return say('Parolayla kilitleme yalnızca diskten ya da https ile açılan sayfada çalışır.');
    note?.close();
    // The folded options may be open right now; they go first, and their word is what the question opens from.
    if (isShown(folded)) closePopover(false);
    askPassword([locked, folded, summary].find(isShown), { done: (lock) => set({ lock }) });
  }
  /** Without room the whole strip folds into one line and opens as a sheet. */
  function openSheet() {
    sheet = modal({
      title: 'Çıktı ayarları',
      className: 'export-sheet',
      body: settings,
      foot: [h('button', { type: 'button', class: 'line-button', onclick: () => sheet.close() }, 'Tamam')],
      onclose() {
        sheet = null;
        strip.prepend(settings);
        fit();
      },
    });
  }
  wide.addEventListener('change', () => sheet?.close());

  // Taking it out

  /** Everything an export needs to know, taken when the button is pressed: later changes belong to the next copy. */
  const orderFor = (own) => ({ file: `${own}.${extension()}`, ...plan(state.format, own), lock: state.lock });
  function finalOrder(tail = '') {
    const own = save.cleanName(state.name ?? defaultName(), extension());
    if (own) return orderFor(own + tail);
    say('Bir dosya adı girin');
    rename();
    return null;
  }
  /** Puts the cursor into the name of the file, wherever this layout keeps it. */
  function rename() {
    if (!isShown(name)) openSheet();
    name.focus();
    name.select();
  }

  // What has to be settled before anything leaves. In all of this `from` is `{ table, view, mask }`: without a view the
  // whole table is meant, without a mask it goes out as it is.

  /**
   * What is pressed while a change is still being worked out, or written, waits for it: the table from before must not
   * leave. If the change is stopped or fails, nothing leaves at all.
   */
  async function atRest(act) {
    if (working) return;
    app.cells.finish();
    const own = life;
    if (!session.resting && !(await during(() => session.rest()))) return;
    if (session.table && own === life) act();
  }

  /** Something is open, and nobody has agreed to that yet. */
  const mustAsk = (table) => table.pendingCount > 0 && !consent.covers(openPlaces(table));
  /** A search hides rows, and then nobody can tell which ones the button means. The text shows all of them. */
  function guard(run, how) {
    const { table, view } = session;
    if (!view?.narrowed || document.body.classList.contains('reading')) return check(run, { table, view: null }, how);
    askRows(how.anchor, {
      act: how.act,
      found: view.total,
      all: dataRows(table),
      some: () => check(run, { table, view }, how),
      every: () => check(run, { table, view: null }, how),
    });
  }
  /** Asks about open personal data until somebody agrees, and once about what no list can find. */
  function check(run, { table, view }, { anchor, act }) {
    const { texts, name: telling, seen } = unread(table, act);
    const answer = (mask) => {
      seen();
      run({ table, view, mask });
    };
    const common = { act, table, texts, name: telling };
    const count = mustAsk(table) ? (view ? openRows(table, view) : table.pendingCount) : 0;
    const heading = !!view && !!count && openHeading(table);
    if (count)
      return askOpen(anchor, count - Number(heading), {
        ...common,
        rows: !!view,
        heading,
        mask: (columns) => answer(maskAll(table, columns)),
        leave() {
          if (!view) consent.give(openPlaces(table));
          answer(null);
        },
      });
    if (!texts.length && !telling) return run({ table, view, mask: null });
    askToRead(anchor, { ...common, show: () => app.status.nextText(), mask: (columns) => answer({ patch: maskFlags(0, columns) }), leave: () => answer(null) });
  }
  /** What only a person can judge and nobody has been told about yet: running text, and a person in the name of the file. */
  function unread(table, act) {
    const texts = likelyNamed(table).filter((column) => !shown.has(column));
    const own = save.cleanName(state.name ?? defaultName(), extension());
    const telling = act === 'indir' && isTelling(own) && !shown.has(own);
    return {
      texts,
      name: telling && { text: `${own}.${extension()}`, change: rename },
      seen: () => [...texts, ...(telling ? [own] : [])].forEach((one) => shown.add(one)),
    };
  }
  /** Masks first if that was the answer. `out` is the part of `table` that leaves: masks never move a row. */
  async function settled({ table, view, mask }) {
    // Whoever takes something back right after the press still gets the table that was on the screen.
    const next = mask ? await app.change({ patch: mask.patch }, { quiet: true }) : (session.resting || (await session.rest())) && session.table;
    if (!next) throw new DOMException('Durduruldu', 'AbortError');
    // Another command may have joined the one that masks, or come in before the answer.
    if (mask ? mustAsk(next) : next !== table) throw new Unsettled();
    return { table: next, out: view ? subsetTable(next, mask ? { ...view, order: undefined } : view) : next };
  }

  /** One copy at a time; the settings rest until it is out. Resolves with what `run` returns. */
  async function during(run) {
    if (working) return;
    working = true;
    const held = settings.contains(document.activeElement) && document.activeElement;
    draw();
    try {
      return await run();
    } finally {
      working = false;
      draw();
      if (held && document.activeElement === document.body) held.focus({ preventScroll: true });
    }
  }

  /**
   * Exports `table` as ordered. `name`, `size` and `sha256` belong to the file with the table in it, `file` is what was
   * handed over: the same file, or the page that holds it under lock.
   */
  async function deliver(table, { file, format, options, lock }) {
    const own = save.formatOf(format);
    const through = save.isLarge(table) || lock ? (run) => busy(lock ? 'Dosya kilitleniyor' : `${own.title} hazırlanıyor`, run) : (run) => run({});
    return through(async (run) => {
      const result = await save.collect(host, table, { format, options }, run);
      const { size, sha256 } = result;
      if (!lock) {
        save.hand(result.parts, file, own.mime);
        return { name: file, size, sha256, file: { name: file, size } };
      }
      const name = file.replace(/\.html$/, '.' + own.extension);
      const about = { name, type: own.mime, rows: dataRows(table), columns: table.options.columns.length, preview: await sample(table) };
      const sealed = await save.lock(result, { password: lock.password, about }, run);
      // The page can be read without the password, so its drawing is the plain one that knows nothing about the table.
      const page = vaultPage({ sealed, hint: lock.hint, size, svg: sealSvg({ sha256: null, size: 640 }), fontCss: save.fontCss() });
      return { name, size, sha256, file: { name: file, size: save.hand(page, file, 'text/html') }, locked: true };
    });
  }
  /** The first rows, shown to the receiver after the password was accepted. */
  async function sample(table) {
    const { rows, header } = await app.firstRows(table, 8);
    return { columns: header.slice(0, 12), rows: rows.map((row) => row.slice(0, 12).map((value) => value.slice(0, 120))) };
  }

  async function send(from, order = finalOrder(from.view ? '-sonuclar' : '')) {
    if (!order) return;
    const again = await during(async () => {
      note?.close();
      const own = life;
      try {
        const { table, out } = await settled(from);
        if (own !== life) return;
        const told = session.steps.slice(0, session.at + 1).flatMap((step) => step.told);
        const result = await deliver(out, order);
        if (own !== life) return;
        if (from.view) return void say(result.locked ? LOCKED : `${num(from.view.total)} satır indirildi`);
        last = { ...result, format: order.format, table, told, when: new Date() };
        taken = table;
        app.status.exported({ table, ...result.file, sha256: result.sha256 });
        const same = session.table === table;
        if (same) stage.seal(result.sha256);
        if (result.locked) say(LOCKED);
        else if (!same || !app.status.inSight()) announce(table, result.file.name);
      } catch (error) {
        if (error instanceof Unsettled) return own === life;
        app.failed(error);
      }
    });
    if (again) download();
  }
  /** Where the status is out of sight, a note says that the copy is out and what is left to do with it. */
  function announce(table, file) {
    const hint = table === session.table && readingText(table, likelyNamed(table));
    say(`İndirildi: ${file}${hint ? `. ${hint}` : ''}`, hint ? { action: 'Metni göster', run: app.status.nextText } : { action: 'Mühür belgesi', run: certificate });
  }
  const download = () => atRest(() => guard(send, { anchor: go, act: 'indir' }));
  const copyAll = () => atRest(() => guard(copyOut, { anchor: copy, act: 'kopyala' }));
  async function copyOut(from) {
    // A copied text has no file name, so nobody expects to find one in it.
    const own = save.cleanName(state.name ?? defaultName(), extension());
    const quiet = isTelling(own) && !shown.has(own);
    const isTitled = ['html', 'sql'].includes(state.format);
    // A spreadsheet takes tab separated text; everything else is copied as it would be saved.
    const how = state.format === 'xlsx' ? plan('csv') : quiet ? plan(state.format, 'Tablo') : plan();
    if (state.format === 'xlsx') how.options.delimiter = '\t';
    how.options.byteOrderMark = false;
    let copied = null;
    const text = async () => {
      copied = await settled(from);
      const collect = async (runner) => {
        const { parts } = await save.collect(host, copied.out, how, runner);
        return new Blob(parts).text();
      };
      return save.isLarge(copied.out) ? busy('Kopyalama hazırlanıyor', collect) : collect({});
    };
    const again = await during(async () => {
      const own = life;
      try {
        if (await save.copyText(text())) {
          if (!from.view) taken = copied.table;
          return void say(`${num(dataRows(copied.out))} satır panoya kopyalandı${quiet && isTitled ? '. Kişisel veri olabileceği için dosya adı yazılmadı.' : ''}`);
        }
        app.showText();
        say(save.NO_CLIPBOARD);
      } catch (error) {
        if (error instanceof Unsettled) return own === life;
        app.failed(error);
      }
    });
    if (again) copyAll();
  }

  /** Saves only the rows a search has found, under a name of their own and with the same rules, settings and password. */
  const results = (anchor) => atRest(() => anchor.isConnected && takeResults(anchor));
  function takeResults(anchor) {
    const { table, view } = session;
    if (!view?.total) return say('Aktarılacak satır yok');
    const open = mustAsk(table) ? openRows(table, view) : 0;
    const heading = open > 0 && openHeading(table);
    const { texts, seen } = unread(table);
    let along = [];
    const act = () => (open || along.length ? 'Maskele ve indir' : state.lock ? 'Kilitle ve indir' : `${save.formatOf(state.format).title} indir`);
    const field = h('input', { type: 'text', class: 'input', maxlength: 110, 'aria-label': 'Dosya adı', data: { focus: '' } });
    field.value = save.cleanName(state.name ?? defaultName(), extension()) + '-sonuclar';
    const telling = h('p', { class: 'quiet-note' }, 'Dosya adında kişisel veri olabilir.');
    field.oninput = () => (telling.hidden = !isTelling(field.value));
    field.oninput();
    const button = h('button', { class: open ? 'solid-button full' : 'line-button full' }, act());
    const hide = texts.length > 0 && textSwitch(table, texts, (columns) => ((along = columns), (button.textContent = act())));

    function leave(masked) {
      const file = save.cleanName(field.value, extension());
      if (!file) {
        say('Bir dosya adı girin');
        return field.focus();
      }
      layer.close();
      seen();
      const mask = masked && (open ? maskAll(table, along) : along.length > 0 && { patch: maskFlags(0, along) });
      send({ table, view, mask }, orderFor(file));
    }
    const layer = popover(
      anchor,
      h(
        'form',
        {
          class: 'stack',
          onsubmit(event) {
            event.preventDefault();
            leave(true);
          },
        },
        h('h3', { class: 'popover-title' }, `${num(view.total)} satırı aktar`),
        h('p', { class: 'quiet-note' }, open ? `${openWhere(open - Number(heading), heading)}.` : 'Maskeler ve çıktı ayarları aynen uygulanır.'),
        h('div', { class: 'field-row' }, field, h('span', { class: 'suffix' }, '.' + extension())),
        telling,
        hide,
        button,
        open > 0 && h('button', { type: 'button', class: 'line-button full', onclick: () => leave(false) }, 'Maskelemeden indir'),
      ),
      { label: 'Sonuçları aktar' },
    );
  }

  // What stays after a download

  function fingerprint() {
    if (!last) return;
    const groups = last.sha256.match(/.{1,8}/g);
    modal({
      title: 'Parmak izi',
      className: 'small',
      body: [
        h(
          'p',
          null,
          last.locked
            ? `“${last.name}” dosyasının SHA-256 özeti. Alıcı kilitli dosyayı açınca aynı özeti görür. İki özet aynıysa dosya yolda değişmemiştir.`
            : `“${last.name}” dosyasının SHA-256 özeti. Alıcının dosyasındaki özet bununla aynıysa dosya yolda değişmemiştir.`,
        ),
        h('p', { class: 'digest' }, ...groups.map((group) => h('span', null, group))),
      ],
      foot: [
        h('button', { type: 'button', class: 'line-button', onclick: async () => say((await save.copyText(groups.join(''))) ? 'Parmak izi kopyalandı' : save.NO_CLIPBOARD) }, 'Kopyala'),
      ],
    });
  }
  function certificate() {
    if (!last) return;
    const { table, told, format } = last;
    const open = table.pendingCount + table.allowedCount;
    // The steps tell what was done one after the other. The notes tell what the copy is like in the end.
    const masked = told.filter((line) => line.endsWith('maskelendi'));
    const isTold = masked.length === 1 && masked[0].startsWith(num(table.maskedCount) + ' ');
    const parts = certificatePage({
      file: { name: last.name, size: last.size, sha256: last.sha256, format: save.formatOf(format).title },
      table: { rows: dataRows(table), columns: table.options.columns.length },
      steps: told,
      notes: [
        table.maskedCount && !isTold && `Bu kopyada ${num(table.maskedCount)} hücre maskeli.`,
        table.protectedCount && save.isCalculated(format) && `Bu kopyada ${num(table.protectedCount)} hücrenin formülü etkisiz.`,
        open && `Bu kopyada ${num(open)} olası kişisel veri bilerek maskelenmeden bırakıldı.`,
        last.locked && INSIDE,
      ].filter(Boolean),
      when: last.when,
      svg: sealSvg({ model: session.table === table ? stage.model : undefined, sha256: last.sha256, size: 640 }),
      fontCss: save.fontCss(),
    });
    save.hand(parts, last.name.replace(/\.[^.]+$/, '') + '-muhur.html', 'text/html');
    say('Mühür belgesi indirildi');
  }
  const report = () => atRest(takeReport);
  function takeReport() {
    // Excel set to Turkish splits a CSV file at the semicolon.
    const text = formatCsv(controlReport(session.table).map((row) => row.map(String)), { delimiter: state.format === 'xlsx' ? ';' : state.delimiter });
    save.hand([utf8(text)], 'nihandar-kontrol.csv', 'text/csv');
    say('Kontrol raporu indirildi. İçinde hücre değeri yok.');
  }

  return {
    plan,
    draw,
    set,
    download,
    copy: copyAll,
    results,
    fingerprint,
    certificate,
    report,
    lock: () => (state.lock ? null : toggleLock()),
    pickFormat,
    get state() {
      return state;
    },
    get usual() {
      return usual;
    },
    get named() {
      return isTelling(state.name ?? defaultName());
    },
    consent,
    mustAsk: () => !!session.table && mustAsk(session.table),
    /** The table that was last downloaded or copied as a whole. */
    get taken() {
      return taken;
    },
    get last() {
      return last;
    },
    /** Nothing of a file outlives it: every new one starts with the settings that suit it and asks again about open cells. */
    fresh(suitable = {}) {
      life = {};
      usual = { ...PLAIN, ...possible(suitable) };
      state = { ...usual };
      consent.clear();
      shown.clear();
      last = taken = null;
      closePopover();
      sheet?.close();
      note?.close();
      note = null;
      if (!session.table) save.letGo();
      draw();
    },
  };
}
