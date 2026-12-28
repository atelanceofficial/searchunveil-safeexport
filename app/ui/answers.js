// Questions about the table: how they are worded, and the panel that shows what came out.
import { formatCell } from '../engine/csv.js';
import { ALL, detectHeadings } from '../engine/detect.js';
import { measured } from '../engine/infer.js';
import { OPERATIONS, answerNotation, answerRows, answerTitle } from '../engine/profile.js';
import { columnName, outputType, wholeView } from '../engine/table.js';
import { askOpen, openAmong } from './caution.js';
import { h, icon, redraw, select } from './dom.js';
import { filterText } from './conditions.js';
import { rowNumber } from './difference.js';
import { listed, num, shareText, totalsText, valueText } from './format.js';
import { panel, toast } from './layers.js';
import { NO_CLIPBOARD, cleanName, collect, copyText, formatOf, hand } from './save.js';

const day = new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
const month = new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', month: 'long', year: 'numeric' });

/** "2025-03" reads better as "Mart 2025". */
function keyText({ dated, bucket }, key) {
  if (!key) return '(boş)';
  if (!dated || !/^\d{4}-\d{2}/.test(key)) return key;
  return (bucket === 'month' ? month : day).format(new Date(key.length === 7 ? key + '-01' : key));
}
const CURRENCIES = { '₺': 'Türk lirası', $: 'ABD doları', '€': 'Euro', '£': 'Sterlin', '': 'Para birimi yazılmamış' };
const purseText = (result, { sign, value }) => valueText({ ...result, unit: sign }, value);
/** The answer in one line, for the list of suggestions, with the rows it stands for. */
export function answerText(table, { filters = [] }, result) {
  const { totals, misfits, unread } = result;
  return [
    lineOf(result),
    totals.count && `${totalsText(totals.count)} hariç`,
    misfits && `okunamayan ${num(misfits)} değer hariç`,
    unread && `koşulu okunamayan ${num(unread)} satır hariç`,
    ...filters.map((filter) => filterText(table, filter)),
  ]
    .filter(Boolean)
    .join(', ');
}
function lineOf(result) {
  if (result.purses) return listed(result.purses.map((purse) => purseText(result, purse)));
  if (!result.groups) return (result.approximate ? 'yaklaşık ' : '') + valueText(result, result.value);
  const [first] = result.groups;
  if (!first) return 'Satır yok';
  return `${result.total > 1 ? `${num(result.total)} gruptan ilki ` : ''}${keyText(result, first.key)}: ${valueText(result, first.value)}`;
}

const NAMES = { sum: 'Toplam', avg: 'Ortalama', median: 'Ortanca', min: 'En küçük', max: 'En büyük', count: 'Satır sayısı', distinct: 'Farklı değer sayısı', top: 'Dağılım' };

/** `remark` says what was passed over in the question. It holds until another one is put in the panel. */
export function answerPanel(app, ask, result, remark = '') {
  const { host, session } = app;
  const body = h('div');
  const save = h('button', { type: 'button', class: 'link', onclick: () => guard(save, 'indir', saveRows) });
  const copy = h('button', { type: 'button', class: 'link', onclick: () => guard(copy, 'kopyala', copyRows) }, 'Kopyala');
  const actions = [
    h('button', { type: 'button', class: 'line-button', onclick: () => app.files.openRows(rows(), fileName() + '.csv', { known: notation(), ...inherited() }) }, 'Tablo olarak aç'),
    save,
    copy,
  ];
  const own = panel({ key: 'answer', title: 'Yanıt', body, foot: actions, opener: document.getElementById('command-input') });
  let running = null;
  const typeOf = (column) => measured(outputType(session.table, column));

  /** "The highest 3" means three lines, on screen and in every copy that is taken from it. */
  function shown() {
    const { groups, latest } = result;
    if (!groups || !ask.limit || groups.length <= ask.limit) return result;
    return { ...result, groups: latest ? groups.slice(-ask.limit) : groups.slice(0, ask.limit) };
  }

  const rows = () => answerRows(session.table, shown());
  const notation = () => answerNotation(session.table, shown());
  /**
   * What the table that was asked knows about its columns, and the people in their headings: a few names on their own
   * would not be recognised.
   */
  function inherited() {
    const { table } = session;
    const headings = table.options.hasHeaders ? session.headers.map((own, column) => table.edits.get(0)?.get(column) ?? own) : [];
    const people = detectHeadings(headings, table.people).flatMap(({ names }, column) =>
      column === result.by || column === result.column ? names.map(({ start, end }) => headings[column].slice(start, end)) : [],
    );
    if (result.purses) return { people };
    const of = (column) => table.context.get(column) ?? 0;
    const value = ['min', 'max'].includes(result.op) ? of(result.column) : 0;
    return { people, given: new Map(result.groups ? [[0, of(result.by)], [1, value]] : [[0, value]]) };
  }
  const fileName = () => cleanName(answerTitle(session.table, result), '') || 'yanit';
  /** With `personal` the name keeps nobody either. */
  const quietName = (personal) => (detectHeadings([fileName()], inherited().people)[0].flags & personal ? 'yanit' : fileName());
  /** Open personal data is asked about here as well. `run` gets the categories that have to be masked first. */
  function guard(anchor, act, run) {
    const { allowed, allowedColumns } = session.options;
    const free = (column) => (allowedColumns.has(column) ? ALL : allowed);
    const amount = free(result.column);
    const { count, flags } = openAmong(rows(), result.purses ? [allowed, amount] : result.groups ? [free(result.by), amount] : [amount], inherited());
    if (!count) return run(0);
    askOpen(anchor, count, { act, mask: () => run(flags), leave: () => run(0) });
  }
  /** The answer as a table of its own, under the rules of the table that was asked. */
  async function answerTable(personal) {
    const table = await host.run('open', { data: rows(), known: notation(), ...inherited() });
    const { mode, key } = session.options;
    return personal ? host.run('revise', { table, options: { ...table.options, personal, mode, key } }) : table;
  }
  /** An answer leaves in the format that is chosen for the table. */
  async function saveRows(personal) {
    const name = quietName(personal);
    const { format, options } = app.output.plan();
    const { extension, mime } = formatOf(format);
    try {
      const table = await answerTable(personal);
      const { parts } = await collect(host, table, { format, options: { ...options, tableName: name, sheetName: name, title: name } });
      hand(parts, `${name}.${extension}`, mime);
      toast('Yanıt indirildi');
    } catch (error) {
      app.failed(error);
    }
  }
  async function copyRows(personal) {
    const text = async () => {
      let lines = rows();
      if (personal) {
        const table = await answerTable(personal);
        const masked = await host.run('rows', { table, view: wholeView(table), offset: 0, limit: lines.length });
        lines = [table.labels, ...masked.map(({ values }) => values)];
      }
      return lines.map((line) => line.map((value) => formatCell(value, '\t')).join('\t')).join('\n');
    };
    try {
      toast((await copyText(text())) ? 'Yanıt kopyalandı' : NO_CLIPBOARD);
    } catch (error) {
      app.failed(error);
    }
  }

  async function put(change) {
    ask = { ...ask, ...change };
    if (ask.op !== 'count' && (ask.column === null || ask.column === undefined)) {
      const { columns } = session.options;
      ask.column = (ask.op === 'sum' || ask.op === 'avg' || ask.op === 'median' ? columns.find((column) => typeOf(column).kind === 'number' && !typeOf(column).years) : null) ?? columns[0];
    }
    if (ask.op === 'top') ask.by = undefined;
    running?.abort();
    const { signal } = (running = new AbortController());
    try {
      const next = await host.run('answer', { table: session.table, ask }, { signal });
      result = next;
      remark = '';
      draw();
    } catch (error) {
      if (error?.name === 'AbortError') return;
      draw(error.message);
    }
  }

  const isDated = () => ask.column !== null && ask.column !== undefined && typeOf(ask.column).kind === 'date';
  function controls() {
    const { table, options } = session;
    const columns = options.columns.map((column) => [String(column), columnName(table, column)]);
    const quiet = (list) => h('span', { class: 'select quiet' }, list, icon('down'));
    const names = isDated() ? { ...NAMES, min: 'En eski', max: 'En yeni' } : NAMES;
    const op = select({ label: 'Hesap', options: OPERATIONS.map((key) => [key, names[key]]), value: ask.op, change: (next) => put({ op: next }) });
    const about = select({
      label: 'Sütun',
      options: ask.op === 'count' ? [['', 'Tüm satırlar'], ...columns] : columns,
      value: ask.column === null || ask.column === undefined ? '' : String(ask.column),
      change: (next) => put({ column: next === '' ? null : Number(next) }),
    });
    const by = select({
      label: 'Gruplama',
      options: [['', 'Gruplama yok'], ...columns.map(([key, name]) => [key, `${name} sütununa göre`])],
      value: ask.by === null || ask.by === undefined ? '' : String(ask.by),
      change: (next) => put({ by: next === '' ? undefined : Number(next), bucket: undefined, ranked: undefined }),
    });
    return h('div', { class: 'ask-line' }, quiet(op), quiet(about), ask.op !== 'top' && quiet(by));
  }

  const draw = (problem) => redraw(body, () => drawBody(problem));
  function drawBody(problem) {
    const { table } = session;
    own.title.textContent = answerTitle(table, ask);
    const conditions = (ask.filters ?? []).map((filter) => filterText(table, filter));
    own.intro.textContent = `${remark && `${remark} `}${num(result.rows)} satırdan hesaplandı${conditions.length ? `. ${conditions.join(', ')}` : ''}`;
    if (problem) {
      body.replaceChildren(controls(), h('p', { class: 'issue' }, problem));
      return;
    }
    const { groups } = shown();
    const { purses } = result;
    const notes = [
      purses && 'Bu sütunda farklı para birimleri var. Birbirine eklenemedikleri için ayrı ayrı hesaplandı.',
      result.empty && `${num(result.empty)} boş hücre atlandı.`,
      result.misfits && `${num(result.misfits)} değer okunamadığı için atlandı.`,
      result.unread && `${num(result.unread)} satır, koşuldaki değeri okunamadığı için sayılmadı.`,
      result.hidden && `${num(result.hidden)} maskeli hücre hesaba katılmadı.`,
      result.approximate && 'Çok fazla farklı değer olduğu için sayı yaklaşıktır.',
      ask.op === 'median' && 'Ortanca, değerler sıraya dizildiğinde ortada kalandır.',
      groups && result.total > groups.length && `${num(result.total)} gruptan ${num(groups.length)} tanesi gösteriliyor.`,
      totalsNote(),
    ].filter(Boolean);
    const main = [];
    if (groups?.length) {
      const most = Math.max(...groups.map(({ value }) => Math.abs(value)), 0) || 1;
      if (ask.op !== 'top' && !['min', 'max'].includes(ask.op) && ask.op !== 'distinct')
        main.push(h('p', { class: 'answer-total' }, 'Tüm satırlarda ', h('b', null, valueText(result, result.value))));
      main.push(
        h(
          'ol',
          { class: 'bars' },
          ...groups.map((group) =>
            h(
              'li',
              null,
              h('span', { class: 'bar-name', title: group.key }, keyText(result, group.key)),
              h('span', { class: 'bar-value' }, valueText(result, group.value), group.share !== undefined && h('small', null, shareText(group.share))),
              h('i', { style: { transform: `scaleX(${(result.kind === 'date' ? 0 : Math.max(0, group.value) / most).toFixed(4)})` } }),
            ),
          ),
        ),
      );
      if (groups.length < result.groups.length)
        main.push(
          h(
            'button',
            {
              type: 'button',
              class: 'link below',
              onclick() {
                ask = { ...ask, limit: undefined };
                draw();
              },
            },
            `${num(result.groups.length)} grubun tümünü göster`,
          ),
        );
    } else if (groups) main.push(h('p', null, 'Bu koşullara uyan satır yok.'));
    else if (purses)
      main.push(
        h(
          'ol',
          { class: 'bars' },
          ...purses.map((purse) => h('li', null, h('span', { class: 'bar-name' }, CURRENCIES[purse.sign]), h('span', { class: 'bar-value' }, purseText(result, purse)))),
        ),
      );
    else
      main.push(
        h('p', { class: 'answer-value' }, valueText(result, result.value)),
        result.id >= 0 && h('button', { type: 'button', class: 'link', onclick: () => app.goTo(result.id, session.options.columns.indexOf(result.column)) }, 'Satırı göster'),
      );
    body.replaceChildren(controls(), ...main.filter(Boolean), ...notes.map((note) => h('p', { class: 'quiet-note' }, ...[note].flat())));
  }
  /** "TOPLAM" at the bottom would count everything twice. The person has the last word on whether it is one. */
  function totalsNote() {
    const { count, id } = result.totals;
    if (!count && !(ask.totals && session.table.totalRows)) return null;
    const own = count > 1 ? `${num(count)} toplam satırı` : `${num(rowNumber(session.table, id))}. satır toplam satırı olduğu için`;
    return [
      `${count ? `${own} hesaba katılmadı` : 'Toplam satırları da hesaba katıldı'}. `,
      h('button', { type: 'button', class: 'link', onclick: () => put({ totals: !!count }) }, count ? 'Hesaba kat' : 'Hesaba katma'),
    ];
  }
  own.refresh = () => (session.table ? put({}) : own.close());
  own.outputChanged = () => (save.textContent = `${formatOf(app.output.state.format).title} indir`);
  own.outputChanged();
  draw();
  return own;
}
