// Everything about one column, opened from its header: what it holds and what should happen to it.
import { ALL } from '../engine/detect.js';
import { OPERATORS, columnsOf, readOperand, settleOperand } from '../engine/filter.js';
import { isOrdered, measured } from '../engine/infer.js';
import { columnName, outputType } from '../engine/table.js';
import { TRANSFORMS } from '../engine/text.js';
import { wideChart } from './charts.js';
import { OPEN_HEADING, SHORT_MODES, addsUp, isName, withMask, withoutColumn } from './columns.js';
import { conditionChoices, filterText, wayTitles } from './conditions.js';
import { $, choice, h, icon, iconButton, redraw, select, uid } from './dom.js';
import { num, shareText, totalsText, typeLabel, valueText } from './format.js';
import { popover, toast } from './layers.js';
import { readAs, readingOf } from './reading.js';

export function createColumnMenu(app) {
  const { session } = app;
  let open = null;
  let left = { column: null, at: 0 };

  /** `cell` is the head of the column, or a button elsewhere that carries its name. */
  function show(column, cell) {
    // The press that closed this popover must not open it again.
    if (left.column === column && performance.now() - left.at < 400) return;
    const box = cell.getBoundingClientRect();
    const content = h('div', { class: 'column-menu' });
    const layer = popover({ x: box.left + 12, y: box.bottom - 6 }, content, {
      label: columnName(session.table, column),
      className: 'column-popover',
      onclose() {
        open = null;
        left = { column, at: performance.now() };
        mark(null);
        // The popover gives the focus to the table; it belongs to what opened the popover, drawn anew or not.
        queueMicrotask(() => [document.body, $('#grid')].includes(document.activeElement) && openerOf(column, cell)?.focus({ preventScroll: true }));
      },
    });
    open = { column, layer, content, drafted: null };
    mark(column);
    draw();
    layer.place();
  }
  function openerOf(column, cell) {
    if (!cell.dataset.key) return $(`.head-cell[data-column="${column}"] .head-button`);
    return cell.isConnected ? cell : $(`#panel [data-key="${cell.dataset.key}"]`);
  }
  function mark(column) {
    for (const cell of document.querySelectorAll('.head-cell[data-column]')) cell.classList.toggle('opened', Number(cell.dataset.column) === column);
  }
  const change = (patch) => app.change({ patch }, { quiet: true });

  const draw = () => open && redraw(open.content, fill);
  function fill() {
    const { column, content, layer } = open;
    const { table, options, profile } = session;
    if (!table || !table.options.columns.includes(column)) return layer.close();
    mark(column);
    const type = outputType(table, column);
    const own = profile?.find((found) => found.column === column);
    const typed = content.querySelector('[data-key="value"]')?.value ?? '';
    const typedTo = content.querySelector('[data-key="to"]')?.value ?? '';
    content.replaceChildren(
      ...[title(column), heading(column), facts(own, type), reading(column, options), shape(own, type, column), sorting(column, type, options), filtering(column, type, options, typed, typedTo), masking(column, options), more(column, type, options)].filter(Boolean),
    );
  }

  function title(column) {
    const { table, options } = session;
    if (!options.hasHeaders) return h('h3', { class: 'popover-title' }, columnName(table, column));
    const field = h('input', { type: 'text', class: 'column-name', maxlength: 200, 'aria-label': 'Sütun adı', data: { key: 'name', focus: '' }, spellcheck: false });
    const now = columnName(table, column);
    field.value = now;
    const keep = () => {
      const value = field.value.trim();
      if (!value || value === now) return (field.value = now);
      if (value.includes('\0')) return toast('Sütun adında geçersiz bir karakter var');
      app.change({ changes: [{ id: 0, column, value }], label: `${now}, ${value} oldu` }, { quiet: true });
    };
    field.onchange = keep;
    field.onkeydown = (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      field.blur();
    };
    return h('label', { class: 'column-title' }, field, icon('edit', 18));
  }

  /** A heading may be a person as well, and it leaves with the copy. */
  function heading(column) {
    if (!session.table.openHeadings?.includes(column)) return null;
    return h(
      'p',
      { class: 'heading-note' },
      h('span', null, OPEN_HEADING),
      h('button', { type: 'button', class: 'link', data: { key: 'heading' }, onclick: () => app.change({ changes: [{ id: 0, column, value: `Sütun ${column + 1}` }], label: 'Başlık gizlendi' }, { quiet: true }) }, 'Başlığı gizle'),
    );
  }

  function facts(own, type) {
    if (!own) return h('p', { class: 'quiet-note' }, 'Hesaplanıyor…');
    const list = [
      typeLabel(type),
      type.torn && 'gün ve ay sırası karışık',
      type.loose && `bazı değerler ${type.loose.kind === 'date' ? 'tarih' : 'sayı'} değil`,
      `${num(own.filled)} dolu`,
      own.empty && `${num(own.empty)} boş`,
      own.hidden && `${num(own.hidden)} maskeli`,
      own.filled && `${own.exact ? '' : 'yaklaşık '}${num(own.distinct)} farklı değer`,
      own.totals && `${totalsText(own.totals)} hariç`,
      own.misfits && !type.loose && `${num(own.misfits)} ${type.kind === 'date' ? 'tarih' : 'sayı'} okunamadı`,
      own.currencies && `farklı para birimleri (${own.currencies.join('\u00a0')})`,
    ].filter(Boolean);
    return h('p', { class: 'column-facts' }, list.join(', '));
  }

  /** The file does not tell what 12,500 means, so the page does, and lets the person decide. */
  function reading(column, options) {
    const own = options.masks.has(column) ? null : readingOf(session.table.types[column]);
    if (!own) return null;
    return h(
      'p',
      { class: 'heading-note' },
      h('span', null, `${own.text} değeri ${own.now} olarak okundu.`),
      h('button', { type: 'button', class: 'link', data: { key: 'reading' }, onclick: () => change(readAs([column], own.to)) }, `${own.other} olarak oku`),
    );
  }

  /** Numbers and dates as a histogram with their landmarks, words as their most frequent values. */
  function shape(own, type, column) {
    if (!own?.filled) return null;
    // Lira and dollars have no common average, and no highest value either.
    if (own.bins && own.count && !own.currencies) {
      const seen = measured(type);
      const name = columnName(session.table, column);
      const text = (value) => valueText(seen, value);
      const middle = (own.medianExact === false ? '≈ ' : '') + text(own.median);
      const pairs =
        seen.kind === 'date'
          ? [['En eski', text(own.min)], ['Ortadaki tarih', middle], ['En yeni', text(own.max)]]
          : [
              ['En küçük', text(own.min)],
              ['Ortanca', middle, 'Sıraya dizilince ortada kalan değer'],
              ['En büyük', text(own.max)],
              ...(isName(seen, name) ? [] : [['Ortalama', text(own.mean)]]),
              ...(addsUp(seen, name) ? [['Toplam', valueText({ ...seen, plain: false }, own.sum)]] : []),
            ];
      const shape_ = pairs.some(([, value]) => value.length > 15) ? ' lined' : pairs.length === 4 ? ' paired' : '';
      return h(
        'div',
        { class: 'column-shape' },
        wideChart(own.bins, 304),
        h('dl', { class: 'landmarks' + shape_ }, ...pairs.map(([label, value, title]) => h('div', { title }, h('dt', null, label), h('dd', { title: value }, value)))),
      );
    }
    const repeated = own.top?.filter(({ count }) => count > 1).slice(0, 5) ?? [];
    if (!repeated.length) return null;
    const most = repeated[0].count;
    return h(
      'ul',
      { class: 'tops' },
      ...repeated.map(({ value, count }) =>
        h(
          'li',
          null,
          h(
            'button',
            { type: 'button', title: `Yalnızca ${value} olan satırları göster`, data: { key: 'top-' + value }, onclick: () => add({ column, op: 'in', values: [value] }) },
            h('span', null, value),
            h('small', null, `${num(count)}, ${shareText(count / own.filled)}`),
            h('i', { style: { transform: `scaleX(${(count / most).toFixed(4)})` } }),
          ),
        ),
      ),
    );
  }

  function sorting(column, type, options) {
    const own = options.sort?.column === column ? options.sort : null;
    const [up, down] = wayTitles(type);
    const press = (descending, label) =>
      h(
        'button',
        {
          type: 'button',
          class: 'pill',
          'aria-pressed': String(!!own && !!own.descending === descending),
          data: { key: descending ? 'down' : 'up' },
          onclick: () => change((before) => ({ ...before, sort: own && !!own.descending === descending ? null : { column, descending } })),
        },
        icon(descending ? 'descending' : 'ascending', 18),
        label,
      );
    return h('div', { class: 'pair', role: 'group', 'aria-label': 'Sırala' }, press(false, up), press(true, down));
  }

  const add = (filter) => change((before) => ({ ...before, filters: [...before.filters, filter] }));
  function filtering(column, type, options, typed, typedTo) {
    const seen = measured(type);
    const mine = options.filters.map((filter, i) => ({ filter, i })).filter(({ filter }) => columnsOf(filter).includes(column));
    const choices = conditionChoices(type);
    if (!choices.some(([key]) => key === open.drafted)) open.drafted = isOrdered(type) ? 'gte' : 'contains';
    const chosen = open.drafted;
    const ordered = !!OPERATORS[chosen].ordered;
    const op = select({ label: 'Koşul', options: choices, value: chosen, change: (next) => ((open.drafted = next), draw()) });
    const bare = chosen === 'empty' || chosen === 'filled';
    const range = chosen === 'between';
    const example = isOrdered(seen) && (ordered || isOrdered(type)) ? (seen.kind === 'date' ? '03.11.2025' : seen.years ? '2025' : seen.unit === '%' ? '25' : '1.500') : 'Aranan metin';
    const complaint = h('p', { class: 'field-error', id: uid('error'), role: 'alert' });
    const field = (key, label, hint, text) => {
      const own = h('input', { type: 'text', class: 'input', placeholder: hint, 'aria-label': label, 'aria-describedby': complaint.id, autocomplete: 'off', spellcheck: false, data: { key }, inputMode: ordered && seen.kind === 'number' ? 'decimal' : 'text' });
      own.value = text;
      own.oninput = () => {
        own.removeAttribute('aria-invalid');
        complaint.textContent = '';
      };
      return own;
    };
    const value = bare ? null : field('value', range ? 'Alt sınır' : 'Değer', range ? 'en az' : example, typed);
    const to = range ? field('to', 'Üst sınır', 'en çok', typedTo) : null;
    const fields = [value, to].filter(Boolean);
    const form = h(
      'form',
      {
        class: 'filter-form',
        onsubmit(event) {
          event.preventDefault();
          const missing = fields.find((own) => !own.value.trim());
          if (missing) return missing.focus();
          const unread = ordered && fields.find((own) => Number.isNaN(readOperand(own.value, seen)));
          if (unread) {
            complaint.textContent = seen.kind === 'date' ? 'Bu değer tarih olarak okunamadı. Örnek: 03.11.2025' : 'Bu değer sayı olarak okunamadı. Örnek: 1.500,50';
            unread.setAttribute('aria-invalid', 'true');
            return unread.focus();
          }
          const [text, until] = fields.map((own) => own.value.trim());
          const next = { column, op: chosen };
          if (chosen === 'in' || chosen === 'out') next.values = [text];
          else if (!bare) next.value = ordered ? settleOperand(text, type) : text;
          if (to) next.to = settleOperand(until, type);
          for (const own of fields) own.value = '';
          add(next);
        },
      },
      h('span', { class: 'select' }, op, icon('down')),
      value,
      to,
      iconButton('plus', 'Koşulu ekle', { type: 'submit', class: 'icon-button lined' }),
    );
    return h(
      'div',
      { class: 'column-part' },
      h('h4', null, 'Yalnızca şu satırlar kalsın'),
      ...mine.map(({ filter, i }) =>
        h(
          'p',
          { class: 'applied' },
          h('span', { title: filterText(session.table, filter) }, filterText(session.table, filter)),
          iconButton('close', 'Koşulu kaldır', { data: { key: 'drop-' + i }, onclick: () => change((before) => ({ ...before, filters: before.filters.filter((_, at) => at !== i) })) }),
        ),
      ),
      form,
      complaint,
    );
  }

  function masking(column, options) {
    const modes = choice({
      label: 'Sütunu maskele',
      options: SHORT_MODES,
      value: options.masks.get(column) ?? '',
      change: (mode) => change((before) => withMask(before, column, mode)),
    });
    const { audit } = session.table;
    let flags = 0;
    for (const key of audit.places.keys()) if (Math.floor(key / 4096) === column) flags |= key % 4096;
    const found = flags & ALL;
    const left_ = options.allowedColumns.has(column);
    return h(
      'div',
      { class: 'column-part' },
      h('h4', null, 'Sütunu maskele'),
      modes.element,
      found && !options.masks.has(column)
        ? h(
            'button',
            {
              type: 'button',
              class: 'link',
              data: { key: 'allow' },
              onclick: () =>
                change((before) => {
                  const allowedColumns = new Set(before.allowedColumns);
                  if (left_) allowedColumns.delete(column);
                  else allowedColumns.add(column);
                  return { ...before, allowedColumns };
                }),
            },
            left_ ? 'Bu sütunu yeniden denetle' : 'Bu sütunu açık bırak',
          )
        : null,
    );
  }

  function more(column, type, options) {
    const steps = options.transforms.get(column) ?? [];
    const useful = Object.entries(TRANSFORMS).filter(([key]) =>
      key.startsWith('number') ? type.kind === 'number' : key.startsWith('date') ? type.kind === 'date' : key === 'digits' || type.kind === 'text',
    );
    const list = select({
      label: 'Yazımı değiştir',
      options: [['', 'Yazımı değiştir'], ...useful.map(([key, { title: name }]) => [key, name])],
      value: '',
      change: (key) =>
        key &&
        change((before) => {
          const transforms = new Map(before.transforms);
          // Two ways of writing the same thing replace each other; everything else adds up.
          const group = key.split('-')[0];
          const kept = steps.filter((step) => step !== key && (group === key ? !['upper', 'lower', 'title'].includes(step) || !['upper', 'lower', 'title'].includes(key) : step.split('-')[0] !== group));
          transforms.set(column, [...kept, key]);
          return { ...before, transforms };
        }),
    });
    return h(
      'div',
      { class: 'column-part last' },
      ...steps.map((step, i) =>
        h(
          'p',
          { class: 'applied' },
          h('span', null, TRANSFORMS[step].title),
          iconButton('close', 'Dönüşümü kaldır', {
            data: { key: 'step-' + i },
            onclick: () =>
              change((before) => {
                const transforms = new Map(before.transforms);
                const rest = steps.filter((_, at) => at !== i);
                if (rest.length) transforms.set(column, rest);
                else transforms.delete(column);
                return { ...before, transforms };
              }),
          }),
        ),
      ),
      h(
        'div',
        { class: 'between' },
        h('span', { class: 'select quiet' }, list, icon('down')),
        h(
          'button',
          {
            type: 'button',
            class: 'text-button',
            disabled: options.columns.length < 2,
            data: { key: 'hide' },
            onclick() {
              open.layer.close();
              app.change({ patch: (before) => withoutColumn(before, column) });
            },
          },
          icon('hide'),
          h('span', null, 'Sütunu gizle'),
        ),
      ),
    );
  }

  return {
    show,
    refresh: draw,
    get column() {
      return open?.column ?? null;
    },
  };
}
