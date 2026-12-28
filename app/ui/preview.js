// The output as text, exactly as it will be written.
import { csvSections } from '../engine/table.js';
import { maskAll } from './advice.js';
import { askPart } from './caution.js';
import { $, h, icon, select } from './dom.js';
import { num } from './format.js';
import { toast } from './layers.js';
import { NO_CLIPBOARD, copyText, formatOf } from './save.js';

const LIMIT = 256 * 1024;

export function createPreview(app) {
  const { host, session } = app;
  const view = $('#text-view');
  const note = h('span', { class: 'text-kind', role: 'status' });
  const parts = h('span', { class: 'select quiet' });
  const wrap = h('button', { type: 'button', class: 'text-button', 'aria-pressed': 'false' }, h('span', null, 'Uzun satırları alta geçir'));
  const all = h('button', { type: 'button', class: 'text-button text-all' }, h('span', null, 'Tümünü seç'));
  const text = h('div', { class: 'text-body', tabIndex: 0, role: 'region', 'aria-label': 'Çıktı metni' });
  const back = h('button', { type: 'button', class: 'text-button text-back', onclick: () => app.showTable() }, icon('left', 18), h('span', null, 'Tabloya dön'));
  view.append(h('div', { class: 'text-tools' }, back, note, parts, wrap, all), text);
  let wrapped = false;
  /** Whether the text on screen is the whole output. */
  let complete = false;
  let section = 0;
  let turn = 0;
  let current = null;

  wrap.onclick = () => {
    wrapped = !wrapped;
    wrap.setAttribute('aria-pressed', String(wrapped));
    text.classList.toggle('wrap', wrapped);
  };
  function selectAll() {
    text.focus({ preventScroll: true });
    getSelection().selectAllChildren(text);
  }
  all.onclick = selectAll;
  text.onkeydown = (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'a') return;
    event.preventDefault();
    selectAll();
  };

  // The colours split the text into pieces; what is copied has to be the file itself, line endings included.
  text.oncopy = (event) => {
    const chosen = getSelection();
    if (!chosen.rangeCount || chosen.isCollapsed) return;
    event.preventDefault();
    const part = chosen.getRangeAt(0).cloneContents().textContent;
    // The whole text is the copy itself, and it leaves the same way.
    if (complete && part === text.textContent) return app.output.copy();
    if (part.trim().includes('\n') && app.output.mustAsk())
      return askPart($('#copy'), {
        mask: () => app.change(maskAll(session.table)),
        leave: async () => toast((await copyText(part)) ? 'Seçilen metin kopyalandı' : NO_CLIPBOARD),
      });
    event.clipboardData.setData('text/plain', part);
  };

  /** Header bold, protected formulas and masks in their colours. */
  function paint(content, format, delimiter) {
    if (format !== 'csv') return text.replaceChildren(content);
    const out = [];
    let rest = 0;
    const headed = session.table.options.hasHeaders && !section;
    if (headed) {
      let quoted = false;
      let end = 0;
      for (; end < content.length; end++) {
        if (content[end] === '"') quoted = !quoted;
        else if (!quoted && content[end] === '\n') break;
      }
      out.push(h('b', null, content.slice(0, end + 1)));
      rest = end + 1;
    }
    const edge = delimiter === '\t' ? '\\t' : delimiter;
    const mark = new RegExp(`(?<=^|[${edge}\\n"])(?:'[^${edge}\\r\\n"]*|\\[GİZLİ\\])`, 'g');
    let count = 0;
    for (const { 0: found, index } of content.matchAll(mark)) {
      if (index < rest || ++count > 4000) continue;
      out.push(content.slice(rest, index), h('u', null, found));
      rest = index + found.length;
    }
    out.push(content.slice(rest));
    text.replaceChildren(...out);
  }

  async function draw() {
    if (view.hidden || !session.table) return;
    const own = ++turn;
    current?.abort();
    const controller = (current = new AbortController());
    const { table } = session;
    const { format, options } = app.output.plan();
    const { title } = formatOf(format);
    const csv = format === 'csv';
    const sections = csv ? csvSections(table) : [];
    section = Math.min(section, Math.max(0, sections.length - 1));
    parts.hidden = sections.length < 2;
    parts.replaceChildren(
      ...(sections.length < 2
        ? []
        : [
            select({
              label: 'Bölüm',
              options: sections.map((_, i) => [String(i), `Bölüm ${num(i + 1)} / ${num(sections.length)}`]),
              value: String(section),
              change: (value) => ((section = Number(value)), draw()),
            }),
            icon('down'),
          ]),
    );
    complete = false;
    if (format === 'xlsx') {
      note.textContent = 'Excel dosyası';
      wrap.hidden = all.hidden = true;
      text.replaceChildren(
        h(
          'p',
          { class: 'text-plain' },
          'Excel dosyası metin olarak gösterilemez. İçinde Tablo görünümündeki satırlar ve sütunlar bulunur: sayılar ve tarihler gerçek hücre türleriyle, formül gibi başlayan değerler metin olarak yazılır.',
        ),
      );
      return;
    }
    wrap.hidden = all.hidden = false;
    let content = '';
    let cut = false;
    let failed = false;
    const decoder = new TextDecoder('utf-8', { ignoreBOM: false });
    const part = csv && sections.length ? sections[section] : undefined;
    try {
      await host.run(
        'export',
        { table, format, options: { ...options, byteOrderMark: false }, part },
        {
          signal: controller.signal,
          write(bytes) {
            if (cut) return;
            content += decoder.decode(bytes, { stream: true });
            if (!csv && content.length > LIMIT) {
              cut = true;
              controller.abort();
            }
          },
        },
      );
    } catch (error) {
      if (!cut) {
        if (error?.name === 'AbortError') return;
        failed = true;
        content = error.message;
      }
    }
    if (own !== turn) return;
    if (cut) content = content.slice(0, content.lastIndexOf('\n', LIMIT) + 1 || LIMIT);
    note.classList.toggle('cut', cut);
    note.textContent = cut ? `${title} metninin başı` : options.byteOrderMark && csv ? `${title}, Türkçe karakter işaretiyle` : title;
    paint(content, format, options.delimiter);
    complete = !cut && !failed && sections.length < 2;
    text.scrollTop = 0;
  }

  /** The text and its sections belong to one file and leave with it. */
  function clear() {
    current?.abort();
    current = null;
    turn++;
    section = 0;
    note.textContent = '';
    parts.hidden = true;
    parts.replaceChildren();
    text.replaceChildren();
  }

  return { draw, clear, selectAll };
}
