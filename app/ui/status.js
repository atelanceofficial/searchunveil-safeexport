// What the state of the table is right now, and every step that led to it.
import { OPEN, wholeView } from '../engine/table.js';
import { sizeText } from '../engine/files.js';
import { likelyNamed, maskFlags, openKinds, readingText, toRead } from './advice.js';
import { keyText } from './command.js';
import { rowNumber } from './difference.js';
import { $, h, iconButton, redraw } from './dom.js';
import { listed, lower, num, percent } from './format.js';
import { capitalize } from './intent/turkish.js';
import { tight } from './layers.js';
import { isCalculated } from './save.js';

/** Up to four kinds are named in full; of more, the first three and how many of all the cells are left. */
function kindsText(kinds, all) {
  const named = (list) => list.map(({ title, count }) => `${num(count)} ${lower(title)}`);
  if (kinds.length < 5) return listed(named(kinds));
  // One cell may hold two kinds, so the counts of the kinds do not add up to the number of cells.
  const rest = kinds.slice(0, 3).reduce((left, { count }) => left - count, all);
  return listed([...named(kinds.slice(0, 3)), rest > 0 ? `başka türlerden ${num(rest)} hücre` : 'başka türler']);
}

export function createStatus(app) {
  const { host, session } = app;
  const title = h('h2');
  const line = h('p');
  const acts = h('div', { class: 'status-acts' });
  const text = h('div', { class: 'status-text' }, h('div', { role: 'status' }, title, line), acts);
  const slider = h('input', { type: 'range', min: 0, step: 1, 'aria-label': 'Geçmişte gezin' });
  const track = h('div', { class: 'track-line' });
  // A button that has just been pressed keeps the focus, so the two are never switched off for good.
  const step = (name, label, by) => {
    const button = iconButton(name, label, { onclick: () => button.getAttribute('aria-disabled') === 'true' || app.travel(by) });
    return button;
  };
  const undo = step('undo', `Geri al (${keyText('Z')})`, -1);
  const redo = step('redo', 'Yinele', 1);
  const last = h('b');
  const open = h('button', { type: 'button', id: 'history', 'aria-haspopup': 'dialog', onclick: () => app.panels.history() }, h('span', null, 'Geçmiş'), last);
  const history = h('div', { class: 'history' }, h('div', { class: 'history-line' }, h('div', { class: 'track' }, slider, track), undo, redo), open);
  const status = $('#status');
  status.append(text, history);
  let exported = null;
  let selection = null;
  let turn = 0;
  let links = [];
  /** The open cell shown last: its row among those with open cells, headings first, and its place in that row. */
  const START = { offset: 0, id: -1, place: -1 };
  let walk = START;
  let reading = 0;

  slider.oninput = () => session.travel(Number(slider.value)).catch(app.failed);

  const link = (label, run, warm) => ({ label, run, warm });
  function put(element, words) {
    if (element.textContent !== words) element.textContent = words;
  }
  function say(heading, detail, ...next) {
    put(title, heading);
    put(line, detail);
    title.title = heading;
    line.title = detail;
    const same = next.length === links.length && next.every(({ label, warm }, i) => label === links[i].label && warm === links[i].warm);
    links = next;
    // A button outlives the messages that come while it is being pressed.
    if (same) return;
    redraw(
      acts,
      () => acts.replaceChildren(...next.map(({ label, warm }, i) => h('button', { type: 'button', class: 'link' + (warm ? ' warm' : ''), data: { key: label }, onclick: () => links[i]?.run() }, label))),
      undo,
    );
  }

  /** Walks through the open cells one after the other, headings first. */
  async function nextOpen() {
    const { table } = session;
    const { openHeadings, options } = table;
    const view = wholeView(table, { onlyOpen: true });
    const total = openHeadings.length + view.total;
    // At most once to the end of this row, once around the end of the table and once into its first row.
    for (let i = 0; total && i < 3; i++) {
      let { offset, id, place } = walk;
      if (offset >= total) offset = 0;
      if (offset < openHeadings.length) {
        walk = { ...START, offset: offset + 1 };
        return app.goTo(0, options.columns.indexOf(openHeadings[offset]));
      }
      const [row] = await host.run('rows', { table, view, offset: offset - openHeadings.length, limit: 1 });
      place = row ? row.states.indexOf(OPEN, row.id === id ? place + 1 : 0) : -1;
      walk = place < 0 ? { ...START, offset: offset + 1 } : { offset, id: row.id, place };
      if (place >= 0) return app.goTo(row.id, place, { next: total > 1 || row.states.indexOf(OPEN, place + 1) > 0 });
    }
  }

  async function draw() {
    const own = ++turn;
    const { table, working, trial } = session;
    status.hidden = !table;
    if (!table) return say('', '');
    // Read out once, not with every step of the count.
    line.toggleAttribute('aria-hidden', !!working?.late);
    if (working?.late) return say(working.note, percent(working.done), link('Durdur', () => session.stop()));
    if (trial?.found?.length) {
      const [first, ...others] = trial.found;
      const more = [first.aside, ...others.map(({ will }) => will)].filter(Boolean).join(', ');
      return say(first.head, more || 'Önizleme, henüz uygulanmadı');
    }
    if (selection) {
      const { cells, sum, mean } = selection;
      return say(
        `${num(cells)} hücre seçili`,
        sum ? `Toplam ${sum}, ortalama ${mean}` : `${keyText('C')} ile kopyalayın`,
        link('Kopyala', () => app.cells.copy(selection.range)),
      );
    }
    if (exported?.table === table) {
      const { name, size } = exported;
      // The copy is on the device, but it has not been passed on yet: this is the last moment to say it.
      const hint = readingText(table, likelyNamed(table), tight.matches);
      return say(
        'İndirildi',
        `${hint && `${hint}. `}${name}, ${sizeText(size)}`,
        hint ? link('Metni göster', nextText) : link('Parmak izi', () => app.output.fingerprint()),
        link('Mühür belgesi', () => app.output.certificate()),
      );
    }
    const kinds = openKinds(table);
    if (kinds.length) {
      const count = table.pendingCount;
      const flags = kinds.reduce((sum, { flag }) => sum | flag, 0);
      const act = [
        link(count > 1 ? 'Tümünü maskele' : 'Maskele', () => app.change({ patch: maskFlags(flags) }), true),
        link(count > 1 ? 'Sıradakini göster' : 'Göster', () => nextOpen().catch(app.failed)),
      ];
      // Beside the picture on a phone there is no room for the longer sentence.
      const heading = tight.matches ? `${num(count)} açık hücre` : `${num(count)} hücre maskelenmemiş`;
      if (count > 1) return say(heading, tight.matches && kinds.length > 2 ? `${kinds.length} türde kişisel veri` : kindsText(kinds, count), ...act);
      const what = lower(kinds[0].title);
      const [column] = table.openHeadings;
      if (column !== undefined) return say(heading, `${table.options.columns.indexOf(column) + 1}. sütunun başlığında ${what}`, ...act);
      say(heading, what, ...act);
      const [row] = await host.run('rows', { table, view: wholeView(table, { onlyOpen: true }), offset: 0, limit: 1 });
      if (own === turn && row) say(heading, `${num(rowNumber(table, row.id))}. satırda ${what}`, ...act);
      return;
    }
    const done = [
      app.output.named && 'dosya adında kişisel veri olabilir',
      readingText(table, toRead(table).map(({ column }) => column), tight.matches),
      table.allowedCount && `${num(table.allowedCount)} hücreyi bilerek açık bıraktınız`,
      table.maskedCount && `${num(table.maskedCount)} hücre maskeli`,
      table.protectedCount && isCalculated(app.output.state.format) && `${num(table.protectedCount)} formül etkisiz yapıldı`,
    ].filter(Boolean);
    say(
      tight.matches ? 'Açık veri bulunmadı' : 'Açık kişisel veri bulunmadı',
      done.length ? capitalize(done.join(', ')) : 'Paylaşmadan önce tabloya bir kez de siz bakın',
      ...(toRead(table).length ? [link('Metni göster', nextText)] : []),
    );
  }
  /** Shows one column of running text after the other. */
  function nextText() {
    const { table } = session;
    const list = toRead(table);
    if (!list.length) return;
    const { id, column } = list[reading++ % list.length];
    app.goTo(id, table.options.columns.indexOf(column));
  }

  const inSight = () => text.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) ?? true;

  function drawHistory() {
    const { steps, at } = session;
    const count = steps.length;
    history.hidden = !count;
    if (!count) {
      last.textContent = open.title = '';
      return;
    }
    slider.max = Math.max(1, count - 1);
    slider.value = at;
    slider.disabled = count < 2;
    slider.setAttribute('aria-valuetext', `${at + 1}. adım, ${steps[at].label}`);
    const place = (i) => (count > 1 ? i / (count - 1) : 0);
    track.style.setProperty('--at', place(at).toFixed(4));
    const every = Math.ceil(count / 16);
    track.replaceChildren(
      ...steps.flatMap((_, i) => {
        if (i !== at && i % every && i !== count - 1) return [];
        return [h('i', { class: i === at ? 'here' : i > at ? 'later' : '', style: { left: place(i) * 100 + '%' } })];
      }),
    );
    undo.setAttribute('aria-disabled', String(at === 0));
    redo.setAttribute('aria-disabled', String(at === count - 1));
    last.textContent = steps[at].brief;
    open.title = steps[at].label;
  }

  return {
    draw: () => draw().catch(app.failed),
    history: drawHistory,
    nextOpen: () => nextOpen().catch(app.failed),
    nextText,
    /** Some layouts have no room for the words, and then a note has to say what they would. */
    inSight,
    /** What nobody could read here although it matters: with nothing open any more, the running text is left. */
    unsaid: () => (session.table.pendingCount || inSight() ? '' : readingText(session.table, likelyNamed(session.table))),
    /** Forgets where the walk through open cells stood. */
    rewind() {
      walk = START;
      reading = 0;
    },
    exported(next) {
      exported = next;
      draw().catch(app.failed);
    },
    selected(next) {
      if (!next && !selection) return;
      selection = next;
      draw().catch(app.failed);
    },
  };
}
