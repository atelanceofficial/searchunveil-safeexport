// The last questions before anything leaves the page: which rows, what is still open, and what no list can find.
import { detect, detectHeadings } from '../engine/detect.js';
import { contextOfRows } from '../engine/table.js';
import { readingText, textColumns } from './advice.js';
import { h, toggle, uid } from './dom.js';
import { num } from './format.js';
import { closePopover, popover } from './layers.js';

/** `act` is what was asked for, as in "Maskele ve indir"; this is what comes of it. */
const OUTCOME = { indir: 'dosyayı alan herkese açık olur', kopyala: 'yapıştırdığınız yerde açıkça görünür' };

/**
 * What somebody has agreed to let out: a number of cells for every kind in every column. More of them, another kind or
 * another column is asked about again.
 */
export function createConsent() {
  const given = new Map();
  return {
    covers: (open) => open.size > 0 && [...open].every(([key, count]) => count <= (given.get(key) ?? 0)),
    give: (open) => open.forEach((count, key) => given.set(key, Math.max(count, given.get(key) ?? 0))),
    clear: () => given.clear(),
  };
}

/** `ways` are the answers as `[words, run]`; the careful one comes first and has the focus. */
function ask(anchor, { title, text, more = [], ways }) {
  const heading = uid('ask');
  const detail = text && uid('ask');
  const button = ([words, run], i) =>
    h('button', { type: 'button', class: i ? 'line-button full' : 'solid-button full', data: i ? undefined : { focus: '' }, onclick: () => (closePopover(), run()) }, words);
  popover(
    anchor,
    h('div', { class: 'stack' }, h('h3', { class: 'popover-title', id: heading }, title), text && h('p', { class: 'quiet-note', id: detail }, text), ...more, ...ways.map(button)),
    { labelledby: heading, describedby: detail, className: 'guard' },
  );
}
const nameLine = ({ change }) =>
  h(
    'p',
    { class: 'quieted' },
    h('span', null, 'Dosya adında kişisel veri olabilir.'),
    h('button', { type: 'button', class: 'link', onclick: () => (closePopover(), change()) }, 'Adı değiştir'),
  );

/** Lets columns of text be hidden along with the rest; `change` gets them, or none. */
export const textSwitch = (table, columns, change) =>
  toggle({ label: `${textColumns(table, columns)} da maskele`, note: 'Metindeki adların hepsi tanınmaz.', change: (on) => change(on ? columns : []) }).element;

/** "Başlıkta ve 3 satırda maskelenmemiş veri var" */
export const openWhere = (rows, heading) => `${[heading && 'başlıkta', rows > 0 && `${num(rows)} satırda`].filter(Boolean).join(' ve ')} maskelenmemiş veri var`.replace(/^b/, 'B');

/** A search hides rows, so the button could mean either: what is on screen, or everything. */
export function askRows(anchor, { act, found, all, some, every }) {
  ask(anchor, {
    title: `${found ? `${num(found)} satır görünüyor` : 'Hiçbir satır görünmüyor'}, tabloda ${num(all)} satır var`,
    ways: [found > 0 && [`Bulunan ${num(found)} satırı ${act}`, some], [`Tüm ${num(all)} satırı ${act}`, every]].filter(Boolean),
  });
}

/**
 * Asks about open cells, or about `rows` that have some; `heading` tells that the headings do as well. `texts` are columns of `table` that only a person can check;
 * `mask` is told which of them go along. `name` is `{ text, change }` when the name of the file tells something itself.
 */
export function askOpen(anchor, count, { act = 'indir', rows = false, heading = false, table, texts = [], name, mask, leave }) {
  let along = [];
  ask(anchor, {
    title: rows ? openWhere(count, heading) : `${num(count)} hücre maskelenmemiş`,
    text: `Bu değerler ${OUTCOME[act]}.`,
    more: [
      texts.length > 0 && textSwitch(table, texts, (columns) => (along = columns)),
      name && nameLine(name),
    ],
    ways: [
      [`Maskele ve ${act}`, () => mask(along)],
      [`Maskelemeden ${act}`, leave],
    ],
  });
}

/** Nothing is open any more, but there is something that only a person can judge. */
export function askToRead(anchor, { act, table, texts, name, show, mask, leave }) {
  if (!texts.length)
    return ask(anchor, {
      title: 'Dosya adında kişisel veri olabilir',
      text: `“${name.text}” adını dosyayı alan herkes görür.`,
      ways: [
        ['Adı değiştir', name.change],
        ['Bu adla indir', leave],
      ],
    });
  ask(anchor, {
    title: readingText(table, texts),
    text: `Metindeki adların hepsi tanınmaz. Gözden kaçan bir ad ${OUTCOME[act]}.`,
    more: [name && nameLine(name)],
    ways: [
      ['Metni göster', show],
      [`${texts.length > 1 ? 'Sütunları' : 'Sütunu'} maskele ve ${act}`, () => mask(texts)],
      [`Olduğu gibi ${act}`, leave],
    ],
  });
}

/** For a part of the text that nobody has counted. */
export function askPart(anchor, { mask, leave }) {
  ask(anchor, {
    title: 'Seçtiğiniz metinde maskelenmemiş veri olabilir',
    text: `Bu değerler ${OUTCOME.kopyala}.`,
    ways: [
      ['Tümünü maskele', mask],
      ['Maskelemeden kopyala', leave],
    ],
  });
}

/**
 * Counts the open cells among a few rows that begin with their headings. What was left open on purpose does not count:
 * `allowed` holds the categories for each column. `given` and `people` are known beforehand, as for `openTable`.
 */
export function openAmong(all, allowed, { given, people }) {
  const context = contextOfRows(all, given);
  let count = 0;
  let flags = 0;
  const add = (found, column) => {
    const own = found & ~allowed[column];
    if (own) count++;
    flags |= own;
  };
  detectHeadings(all[0], people).forEach((heading, column) => add(heading.flags, column));
  for (const row of all.slice(1)) row.forEach((value, column) => add(detect(value, context.get(column) ?? 0), column));
  return { count, flags };
}
