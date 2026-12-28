// "Veri kontrolü": what was found, where it is, and what should happen to it.
import { DETECTORS, EMAIL } from '../engine/detect.js';
import { FULL, MASK_MODES, createMasker } from '../engine/mask.js';
import { columnName, countHits, dataRows, placesOf, wholeView } from '../engine/table.js';
import { maskAll, maskFlags } from './advice.js';
import { choice, h, icon, redraw, toggle } from './dom.js';
import { rowNumber } from './difference.js';
import { listed, lower, num } from './format.js';
import { panel } from './layers.js';
import { guardText } from './save.js';

const EXAMPLE = 'ayse@example.com';

export function auditPanel(app) {
  const { session } = app;
  const body = h('div');
  const mask = h('button', { type: 'button', class: 'line-button', onclick: () => app.change({ patch: maskAll(session.table).patch }) }, 'Tümünü maskele');
  const report = h('button', { type: 'button', class: 'link', onclick: () => app.output.report() }, 'Raporu indir');
  const own = panel({ key: 'audit', title: 'Veri kontrolü', body, foot: [mask, report], opener: document.getElementById('audit') });

  function line({ flag, title }, count) {
    const { table, options } = session;
    const places = placesOf(table.audit, flag);
    const on = !!(options.personal & flag);
    const left = !on && !!(options.allowed & flag);
    const { box, element } = toggle({
      label: title,
      on,
      change: (next) =>
        app.change({ patch: next ? maskFlags(flag) : (before) => ({ ...before, personal: before.personal & ~flag }) }, { quiet: true }),
    });
    element.querySelector('label').append(
      h('small', null, places.length ? listed(places.slice(0, 3).map(({ column }) => columnName(table, column))) + (places.length > 3 ? ` ve ${num(places.length - 3)} sütun` : '') : 'Bu tabloda yok'),
    );
    box.setAttribute('aria-label', `${title}: maskele`);
    const tally = count
      ? h('button', { type: 'button', class: 'count link' + (on || left ? '' : ' warm'), title: 'Tabloda göster', 'aria-label': `${title}, ${num(count)} hücre, tabloda göster`, data: { key: 'show ' + title }, onclick: () => app.find.only(flag) }, num(count))
      : h('span', { class: 'count' }, '0');
    return h('li', { class: 'switch-line' }, element, tally, left && quieted('Açık bırakıldı.', title, (before) => ({ ...before, allowed: before.allowed & ~flag })));
  }

  /** Something that nobody is warned about any more, with the way to be warned again. */
  const quieted = (text, about, patch) =>
    h(
      'p',
      { class: 'quieted' },
      h('span', null, text),
      h('button', { type: 'button', class: 'link', 'aria-label': `${about}: yeniden uyar`, data: { key: 'warn ' + about }, onclick: () => app.change({ patch }, { quiet: true }) }, 'Yeniden uyar'),
    );

  /** What the chosen way makes of an address. An alias depends on the key of the table, so it comes from there. */
  function example(mode, key) {
    return [' Örnek: ', h('code', null, EXAMPLE), ' yerine ', h('code', null, createMasker(key)(EXAMPLE, EMAIL, mode)), '.'];
  }

  function draw() {
    if (!session.table) return own.close();
    const leaving = document.activeElement === mask && !session.table.pendingCount;
    redraw(body, drawBody);
    mask.hidden = !session.table.pendingCount;
    if (leaving) own.title.focus({ preventScroll: true });
  }
  function drawBody() {
    const { table, options } = session;
    const { audit } = table;
    const counts = DETECTORS.map((kind) => [kind, countHits(audit, kind.flag)]);
    const found = counts.filter(([kind, count]) => count || options.personal & kind.flag);
    const none = counts.filter(([kind, count]) => !count && !(options.personal & kind.flag)).map(([{ title }]) => lower(title));
    const { pendingCount, allowedCount, openHeadings } = table;
    const state = pendingCount ? `${num(pendingCount)} hücre maskelenmemiş.` : `Maskelenmemiş hücre yok${allowedCount ? `, ${num(allowedCount)} hücreyi açık bıraktınız` : ''}.`;
    own.intro.textContent = `${num(dataRows(table))} satır ve ${num(options.columns.length)} sütun tarandı. ${state}`;
    const modes = choice({
      label: 'Maskeleme biçimi',
      options: MASK_MODES.map(({ key, title, note }) => [key, title, note]),
      value: options.mode,
      change: (mode) => app.change({ patch: (before) => ({ ...before, mode }) }, { quiet: true }),
    });
    const { note } = MASK_MODES.find(({ key }) => key === options.mode);
    const clean = [
      ['trim', 'Kenar boşluklarını kırp', audit.spaces ? `${num(audit.spaces)} hücrenin başında veya sonunda boşluk var.` : 'Hücrelerin başında ve sonunda boşluk yok.'],
      ['dropEmpty', 'Boş satırları çıkar', audit.blank ? `${num(audit.blank)} satırda görünen sütunların tümü boş.` : 'Tamamen boş satır yok.'],
      [
        'unique',
        'Tekrar eden satırları çıkar',
        session.repeats
          ? `${num(session.repeats)} satır, daha yukarıdaki bir satırın aynısı.`
          : options.unique
            ? 'Aynı satırlardan yalnızca ilki kaldı.'
            : 'Aynı satırlardan yalnızca ilki kalır.',
      ],
    ].map(
      ([key, label, text]) =>
        toggle({ label, note: text, on: options[key], change: (on) => app.change({ patch: (before) => ({ ...before, [key]: on, ...(key === 'unique' && !on && { uniqueBy: null }) }) }, { quiet: true }) }).element,
    );
    const guards = table.protectedCount;
    const guardRows = wholeView(table, { onlyGuarded: true }).total;
    const left = options.columns.filter((column) => options.allowedColumns.has(column));
    body.replaceChildren(
      ...[
        h('h3', null, 'Kişisel veriler'),
        found.length ? h('ul', { class: 'lines kinds' }, ...found.map(([kind, count]) => line(kind, count))) : h('p', { class: 'quiet-note' }, 'Kişisel veriye rastlanmadı.'),
        found.length && none.length ? h('p', { class: 'quiet-note below' }, `Bulunmayanlar: ${listed(none)}.`) : null,
        ...table.prose.slice(0, 4).map(({ column, count, id }) => {
          const name = columnName(table, column);
          return h(
            'p',
            { class: 'quieted' },
            h('span', null, `${name} sütununda ${num(count)} hücre serbest metin.`),
            h('button', { type: 'button', class: 'link', 'aria-label': `${name}: metni göster`, data: { key: 'prose ' + column }, onclick: () => app.goTo(id, options.columns.indexOf(column)) }, 'Göster'),
          );
        }),
        table.prose.length > 0 && h('p', { class: 'quiet-note below' }, 'Metinlerde geçen adların hepsi tanınmaz. Bu sütunları siz de okuyun.'),
        ...left.map((column) => {
          const name = columnName(table, column);
          return quieted(`${name} sütununda uyarı kapalı.`, name, (before) => ({ ...before, allowedColumns: new Set([...before.allowedColumns].filter((other) => other !== column)) }));
        }),
        openHeadings.length &&
          h(
            'p',
            { class: 'quieted' },
            h('span', null, `${num(openHeadings.length)} sütunun başlığında kişisel veri olabilir.`),
            h('button', { type: 'button', class: 'link', data: { key: 'heading' }, onclick: () => app.goTo(0, options.columns.indexOf(openHeadings[0])) }, 'Başlığı göster'),
          ),
        h('h3', null, 'Maskeleme biçimi'),
        modes.element,
        h('p', { class: 'quiet-note' }, note, ...(options.mode === FULL ? [] : example(options.mode, options.key))),
        h('h3', null, 'Tabloyu temizle'),
        ...clean,
        h('h3', null, 'Formüller'),
        guards
          ? h('p', { class: 'quiet-note' }, `${num(guards)} hücre formül gibi başlıyor. ${guardText(app.output.state.format)}`)
          : h('p', { class: 'quiet-note' }, 'Formül gibi başlayan hücre yok.'),
        guards
          ? h(
              'ul',
              { class: 'lines guards' },
              ...table.report.slice(0, 12).map(({ id, column, value }) =>
                h(
                  'li',
                  null,
                  h(
                    'button',
                    { type: 'button', class: 'guard-line', data: { key: `${id} ${column}` }, onclick: () => app.goTo(id, options.columns.indexOf(column)) },
                    h('code', null, (app.output.state.format === 'csv' ? "'" : '') + value.slice(0, 60)),
                    h('small', null, options.hasHeaders && !id ? `Başlık, ${columnName(table, column)}` : `${num(rowNumber(table, id))}. satır, ${columnName(table, column)}`),
                  ),
                ),
              ),
              guards > table.report.length ? h('li', null, h('span', { class: 'quiet-note' }, `${num(guards - table.report.length)} hücre daha`)) : null,
            )
          : null,
        guardRows > 0 && h('button', { type: 'button', class: 'link below', data: { key: 'guards' }, onclick: () => app.find.only('guarded') }, 'Bu satırları tabloda göster'),
        h('p', { class: 'quiet-note end' }, icon('help', 18), h('span', null, 'Tarama hatalı veya eksik olabilir. Paylaşmadan önce tabloya bir kez de siz bakın.')),
      ].filter(Boolean),
    );
  }
  own.refresh = own.outputChanged = draw;
  draw();
  return own;
}
