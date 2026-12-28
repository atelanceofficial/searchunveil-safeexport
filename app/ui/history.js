// Every step since the file was opened, the cells changed by hand, and the files a merged table came from.
import { columnName } from '../engine/table.js';
import { h, icon, iconButton, redraw } from './dom.js';
import { hiddenIn, hiddenText, withoutHidden } from './hidden.js';
import { rowNumber } from './difference.js';
import { num } from './format.js';
import { panel } from './layers.js';

const EDITS = 40;

export function historyPanel(app) {
  const { session } = app;
  const body = h('div');
  const own = panel({ key: 'history', title: 'Geçmiş', body, opener: document.getElementById('history') });

  function steps() {
    const { steps, at } = session;
    const line = (step, i) =>
      h(
        'li',
        { class: i === at ? 'here' : i > at ? 'later' : '' },
        h(
          'button',
          { type: 'button', data: { key: 'step-' + i }, 'aria-current': i === at ? 'step' : undefined, onclick: () => session.travel(i).catch(app.failed) },
          h('i'),
          h('span', null, step.label, step.merged && h('small', null, `Daha eski ${num(step.merged)} adımla birlikte`)),
        ),
      );
    return h('ol', { class: 'steps' }, ...steps.map(line).reverse());
  }
  function edits() {
    const { table, options } = session;
    const all = [...table.edits].flatMap(([id, cells]) => [...cells].map(([column, value]) => ({ id, column, value })));
    if (!all.length) return [];
    const line = ({ id, column, value }) =>
      h(
        'li',
        null,
        h(
          'button',
          { type: 'button', class: 'name', data: { key: `cell-${id}-${column}` }, onclick: () => app.goTo(id, options.columns.indexOf(column)) },
          h('span', null, value || 'Boş'),
          h('small', null, options.hasHeaders && !id ? `Başlık, ${column + 1}. sütun` : `${num(rowNumber(table, id))}. satır, ${columnName(table, column)}`),
        ),
        h('span'),
        iconButton('undo', 'Dosyadaki değere döndür', {
          data: { key: `back-${id}-${column}` },
          onclick: () => app.change({ changes: [{ id, column, value: undefined }], label: 'Dosyadaki değere dönüldü' }),
        }),
      );
    return [
      h('h3', null, 'Elle değiştirilen hücreler'),
      h(
        'ul',
        { class: 'lines edits' },
        ...all.slice(0, EDITS).map(line),
        all.length > EDITS && h('li', null, h('span', { class: 'quiet-note' }, `${num(all.length - EDITS)} hücre daha`)),
      ),
    ];
  }
  function sources() {
    const { table, file } = session;
    if (!table.sources) return [];
    const converted = file.converted ?? [];
    const line = ({ name, count }) =>
      h('li', null, h('div', { class: 'name' }, h('span', { title: name }, name)), h('span', { class: 'count' }, count === undefined ? '' : `${num(count)} satır`));
    return [
      h('h3', null, 'Kaynak dosyalar'),
      h('ul', { class: 'lines' }, ...table.sources.map(line)),
      ...(converted.length ? [h('h3', null, 'Ortak yazımla okunan sütunlar'), h('ul', { class: 'lines' }, ...converted.map((text) => h('li', null, h('span', null, text))))] : []),
    ];
  }

  function above() {
    const { above, startAt } = session.file;
    if (!above?.lines.length) return [];
    const line = (cells) => h('li', null, h('span', null, cells.join(', ')));
    return [
      h('h3', null, 'Başlığın üstündeki satırlar'),
      h('ul', { class: 'lines edits' }, ...above.lines.slice(0, EDITS).map(line)),
      h(
        'p',
        { class: 'heading-note quiet' },
        h('span', null, 'Tabloya alınmadı.'),
        startAt && h('button', { type: 'button', class: 'link', data: { key: 'above' }, onclick: () => startAt(1) }, 'Olduğu gibi aç'),
      ),
    ];
  }

  function hidden() {
    const left = hiddenIn(session.file, session.options);
    if (!left) return [];
    return [
      h('h3', null, 'Dosyada gizli olan satır ve sütunlar'),
      h(
        'p',
        { class: 'heading-note' },
        h('span', null, `${hiddenText(left)} tabloda duruyor.`),
        h('button', { type: 'button', class: 'link', data: { key: 'hidden' }, onclick: () => app.change(withoutHidden(left)) }, 'Gizlileri çıkar'),
      ),
    ];
  }

  function draw() {
    if (!session.table) return own.close();
    const back = session.at > 0;
    own.intro.textContent = session.steps.length > 1 ? 'Bir adıma dokunun, tablo o ana döner. Dosyanızın aslı hiç değişmez.' : 'Yaptığınız her değişiklik burada bir adım olur.';
    body.replaceChildren(
      steps(),
      ...edits(),
      ...above(),
      ...hidden(),
      ...sources(),
      ...(back ? [h('button', { type: 'button', class: 'line-button below', data: { key: 'first' }, onclick: () => session.travel(0).catch(app.failed) }, icon('undo'), 'Dosyanın ilk hâline dön')] : []),
    );
  }
  own.refresh = () => redraw(body, draw);
  draw();
  return own;
}
