// Joins tables with the same headers, or lists files that are not tables at all.
import { inventory, isDirect, sizeText, sniff, typeName } from '../engine/files.js';
import { fromHeadings } from '../engine/headings.js';
import { alignHeaders, joinFiles, probeHeader } from '../engine/merge.js';
import { columnName } from '../engine/table.js';
import { prepare } from '../readers/host.js';
import { aboveInJoined, aboveText, shifted } from './above.js';
import { choice, h, icon, iconButton, redraw, select, toggle } from './dom.js';
import { DELIMITERS } from './fields.js';
import { num } from './format.js';
import { hiddenInJoined, hiddenText } from './hidden.js';
import { busy, modal } from './layers.js';
import { samplePair } from './sample.js';
import { formatOf, suitable } from './save.js';

const NOTATIONS = { tr: '1.234,56', en: '1,234.56', dmy: '03.11.2025', mdy: '11/03/2025' };
/** Which columns of which file are shown in the notation all files share now. */
const unified = (table) => {
  const say = (list, done) => (list ?? []).map(({ source, column, to }) => `${table.sources[source].name}: ${columnName(table, column)} sütunu ${NOTATIONS[to]} ${done}`);
  return [...say(table.converted, 'yazımına çevrildi'), ...say(table.followed, 'yazımıyla okundu')];
};
/** The same for the certificate, which names neither a file nor a column. Only what was changed belongs there. */
const rewritten = ({ converted }) => {
  const count = new Set(converted?.map(({ column }) => column)).size;
  return count ? [`${num(count)} sütunun sayı ya da tarih yazımı ortak yazıma çevrildi`] : [];
};

/** Files that belong together mostly look alike; then the joined table goes out looking the same. */
const outputOf = (items) => {
  const [first, ...others] = items.map(({ output, info, prepared, probe }) => output ?? suitable(!prepared.archive && info, probe.delimiter));
  return others.every(({ format, delimiter }) => format === first.format && delimiter === first.delimiter) ? first : undefined;
};

export function createMerge(app, { load }) {
  const { host, session } = app;
  return function merge(files, current) {
    let listing = false;
    let decided = false;
    let probing = false;
    let step = null;
    let items = [];
    const waiting = new Set();
    const closed = new AbortController();

    const chooser = h('input', { type: 'file', multiple: true, hidden: true });
    chooser.onchange = () => {
      add([...chooser.files]);
      chooser.value = '';
    };
    const mode = choice({
      label: 'Ne yapılsın',
      options: [
        ['join', 'Tabloları birleştir'],
        ['list', 'Dosya listesi'],
      ],
      value: 'join',
      change: (key) => setMode(key === 'list', true),
    });
    const intro = h('p');
    const list = h('ol', { class: 'lines files' });
    const state = h('p', { class: 'merge-state', role: 'status' });
    const more = h('button', { type: 'button', class: 'line-button', onclick: () => chooser.click() }, icon('plus'), 'Dosya ekle');
    const demo = h('button', { type: 'button', class: 'link', onclick: () => add(samplePair(), { example: true }) }, 'İki örnek dosyayla dene');
    const mine = h('button', { type: 'button', class: 'link', onclick: () => add([current.file], current) }, 'Açık dosyayı ekle');
    const source = toggle({ label: 'Dosya adlarını ayrı bir sütuna ekle', note: 'Her satırın hangi dosyadan geldiği görünür.' });
    const warning = h('p', { class: 'quiet-note' });
    const trouble = h('p', { class: 'issue', role: 'alert', hidden: true });
    const go = h('button', { type: 'button', class: 'solid-button', onclick: () => finish() }, 'Birleştir');

    const own = modal({
      title: 'Dosyaları birleştir',
      className: 'wide',
      body: [mode.element, intro, list, state, h('div', { class: 'merge-add' }, more, demo, mine), chooser, source.element, trouble, warning],
      foot: [go],
      onclose() {
        closed.abort();
        step?.abort();
      },
    });
    const { element } = own;
    element.addEventListener('dragover', (event) => {
      if (!event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      element.classList.add('dropping');
    });
    element.addEventListener('dragleave', (event) => {
      if (!element.contains(event.relatedTarget)) element.classList.remove('dropping');
    });
    element.addEventListener('drop', (event) => {
      event.preventDefault();
      element.classList.remove('dropping');
      if (event.dataTransfer.files.length) add([...event.dataTransfer.files]);
    });

    function setMode(next, chosen) {
      listing = next;
      decided ||= chosen;
      if (listing) step?.abort();
      mode.show(listing ? 'list' : 'join');
      draw();
    }

    function add(chosen, { example = false, delimiter, known, hidden, formulas, notes, above, original, output } = {}) {
      for (const file of chosen) {
        const item = {
          file,
          original: original ?? file,
          example,
          delimiter,
          output,
          // The table that is open begins with its headings already.
          prepared: delimiter ? { file, delimiter, known, hidden, formulas, notes, above, isSettled: true } : null,
          note: h('small'),
        };
        items.push(item);
        waiting.add(item);
      }
      draw();
    }
    function move(item, by) {
      const at = items.indexOf(item);
      items.splice(at, 1);
      if (by) items.splice(at + by, 0, item);
      else {
        item.cancel?.();
        waiting.delete(item);
      }
      draw();
      // The button that was pressed moves along with its file; at either end it is of no more use.
      const buttons = list.children[Math.min(at + by, items.length - 1)]?.querySelectorAll('.row-buttons button');
      const own = buttons?.[by < 0 ? 0 : by ? 1 : 2];
      (own?.disabled ? buttons[by < 0 ? 1 : 0] : (own ?? more)).focus();
    }

    /** Sheets and archive members to choose from, or the delimiter of a plain text file. */
    function chooserFor(item) {
      const { prepared } = item;
      const many = prepared?.choices?.length > (prepared?.archive ? 0 : 1);
      const again = (change) => {
        item.cancel?.();
        change();
        item.error = item.probe = null;
        waiting.add(item);
        trouble.hidden = true;
        draw();
      };
      if (many)
        return select({
          label: `${item.file.name} dosyasının bölümü`,
          options: [['', 'Bölüm seçin'], ...prepared.choices.map((title, i) => [String(i), title])],
          value: item.choice === undefined ? '' : String(item.choice),
          change: (value) =>
            again(() => {
              item.choice = value === '' ? undefined : Number(value);
              item.prepared = null;
            }),
        });
      if (prepared?.converted) return null;
      return select({
        label: `${item.file.name} dosyasının ayırıcısı`,
        options: DELIMITERS,
        value: item.delimiter ?? 'auto',
        change: (value) => again(() => (item.delimiter = value)),
      });
    }

    function draw() {
      if (closed.signal.aborted) return;
      redraw(own.body, drawList);
      probe();
    }
    function drawList() {
      list.hidden = !items.length;
      list.replaceChildren(
        ...items.map((item, i) => {
          const pick = !listing && chooserFor(item);
          return h(
            'li',
            null,
            h('div', { class: 'name' }, h('span', { title: item.file.name }, item.file.name), item.note),
            pick ? h('span', { class: 'select quiet' }, pick, icon('down')) : h('span'),
            h(
              'span',
              { class: 'row-buttons' },
              iconButton('up', `${item.file.name} dosyasını yukarı taşı`, { disabled: !i, onclick: () => move(item, -1) }),
              iconButton('down', `${item.file.name} dosyasını aşağı taşı`, { disabled: i === items.length - 1, onclick: () => move(item, 1) }),
              iconButton('close', `${item.file.name} dosyasını listeden çıkar`, { onclick: () => move(item, 0) }),
            ),
          );
        }),
      );
      demo.hidden = !!items.length || !!current;
      mine.hidden = !current || items.some(({ file }) => file === current.file);
      report();
    }

    function report() {
      own.title.textContent = listing ? 'Dosya listesi' : 'Dosyaları birleştir';
      go.textContent = listing ? 'Listeyi aç' : 'Birleştir';
      source.element.hidden = listing;
      intro.textContent = listing
        ? 'Dosyaların içi okunmaz. Her dosyanın adı, türü, boyutu ve tarihi bir satıra yazılır.'
        : 'Dosyaların sütun başlıkları aynı olmalı. Sütunların sırası farklıysa ilk dosyanın sırası kullanılır.';
      warning.hidden = !session.changed;
      warning.textContent = listing
        ? 'Liste açık tablonun yerini alacak.'
        : 'Birleşen tablo, açık tablonun yerini alacak. Yalnızca yukarıdaki dosyalar birleştirilecek.';
      const bytes = items.reduce((sum, { original }) => sum + original.size, 0);
      if (listing) {
        for (const { original, note, info } of items) {
          note.textContent = `${sizeText(original.size)}, ${typeName(original, info)}`;
          note.className = '';
        }
        go.disabled = !items.length;
        state.textContent = items.length ? `${num(items.length)} dosya, ${sizeText(bytes)}` : 'Dosyaları ekleyin veya buraya bırakın.';
        return;
      }
      let wrong = 0;
      let open = false;
      let aligned = 0;
      const base = items[0]?.probe;
      for (const { note, probe: found, error, info, original, output, prepared, above } of items) {
        let problem = error;
        let text = 'Başlıklar okunuyor…';
        if (!found && !problem) open = true;
        if (found) {
          const other = output ? output.format !== 'csv' && formatOf(output.format).title : info && !isDirect(info) && typeName(original, info);
          const how = found.delimiter === 'lines' ? 'her satır bir hücre' : DELIMITERS.find(([key]) => key === found.delimiter)?.[1].toLocaleLowerCase('tr');
          text = `${num(found.keys.length)} sütun, ${other || how || ''}`;
          for (const { done } of aboveText(above)) text += `, ${done}`;
          for (const { done } of prepared?.notes ?? []) text += `, ${done}`;
          if (prepared?.hidden) text += `, gizli ${hiddenText(prepared.hidden)} var`;
          if (base)
            try {
              if (alignHeaders(base.keys, found.keys)) {
                text += ', sütunları yeniden sıralanacak';
                aligned++;
              }
            } catch (issue) {
              problem = issue.message;
            }
        }
        if (problem) wrong++;
        note.textContent = problem || text;
        note.className = problem ? 'issue' : '';
      }
      go.disabled = items.length < 2 || open || !!wrong;
      state.textContent = open
        ? 'Başlıklar kontrol ediliyor…'
        : wrong
          ? `${num(wrong)} dosyayı kontrol edin.`
          : items.length < 2
            ? 'Sütun başlıkları aynı olan en az iki dosya ekleyin veya buraya bırakın.'
            : `${num(items.length)} dosya, ${sizeText(bytes)}${aligned ? `, ${num(aligned)} dosyanın sütunları yeniden sıralanacak` : ''}`;
    }

    /** Reads the headers one file after the other; a file that is no table turns the list into a file list. */
    async function probe() {
      if (probing || listing) return;
      probing = true;
      try {
        while (!closed.signal.aborted && waiting.size && !listing) {
          const item = waiting.values().next().value;
          waiting.delete(item);
          step = new AbortController();
          const { signal } = step;
          item.cancel = () => step?.abort();
          let changed = false;
          try {
            if (!item.prepared) item.info ??= await sniff(item.file, signal);
            const prepared = item.prepared ?? (await prepare(item.file, { signal }, item.info, item.choice));
            signal.throwIfAborted();
            changed = !item.prepared;
            item.prepared = prepared;
            item.info = prepared.info;
            if (prepared.converted && prepared.file) item.delimiter = prepared.delimiter;
            item.delimiter ??= prepared.delimiter ?? 'auto';
            if (!prepared.file) {
              if (prepared.choices?.length) throw new Error('Bölüm seçin.');
              item.error = prepared.issue || 'Bu dosyada tablo yok. Yukarıdan “Dosya listesi” seçeneğini kullanabilirsiniz.';
              if (!decided) setMode(true, false);
              continue;
            }
            const marked = prepared.mark || (item.info?.mark && prepared.file === item.file);
            item.input =
              item.delimiter === 'lines' ? new File(['Metin\r\n', marked ? prepared.file.slice(3) : prepared.file], item.file.name) : prepared.file;
            const own = prepared.isSettled ? null : await fromHeadings(item.input, item.delimiter, { signal });
            item.above = own ?? prepared.above;
            item.hidden = shifted(prepared.hidden, own?.count ?? 0);
            item.input = own?.file ?? item.input;
            const found = await probeHeader(item.input, own?.delimiter ?? item.delimiter, { signal, above: item.above?.count });
            if (!waiting.has(item)) item.probe = found;
          } catch (error) {
            if (closed.signal.aborted) return;
            if (signal.aborted) {
              if (items.includes(item)) waiting.add(item);
              continue;
            }
            if (!waiting.has(item)) {
              item.error = app.describe(error);
              if (!decided && !item.prepared) setMode(true, false);
            }
          } finally {
            item.cancel = null;
            step = null;
          }
          if (changed) draw();
          else report();
        }
      } finally {
        probing = false;
      }
      if (!closed.signal.aborted) report();
    }

    async function finish() {
      trouble.hidden = true;
      try {
        if (listing) {
          const originals = items.map(({ original }) => original);
          const table = await host.run('open', { data: inventory(originals) });
          own.close(true);
          const size = originals.reduce((sum, own) => sum + own.size, 0);
          return await load(table, { name: 'dosya-listesi.csv', size, files: originals.length, opened: 'Dosya listesi çıkarıldı' });
        }
        const parts = items.map(({ input, prepared, probe: found, above }) => ({
          file: input,
          delimiter: found.declared ? 'auto' : found.delimiter,
          known: prepared.known,
          above: above?.count,
        }));
        const joined = joinFiles(parts, source.box.checked);
        const example = items.every((item) => item.example);
        const table = await busy('Dosyalar birleştiriliyor', (run) => host.run('open', joined, run));
        own.close(true);
        const converted = unified(table);
        const hidden = hiddenInJoined(table.sources, items.map((item) => item.hidden));
        const above = aboveInJoined(items.map((item) => item.above));
        const formulas = items.reduce((sum, { prepared }) => sum + (prepared.formulas ?? 0), 0);
        const notes = items.flatMap(({ file, prepared }) => (prepared.notes ?? []).map(({ note, done }) => ({ note: note && `${file.name}: ${note}`, done: `${done} (${file.name})`, told: done })));
        const opened = `${num(items.length)} dosya birleştirildi`;
        await load(table, {
          name: 'birlesik.csv',
          size: joined.file.size,
          files: items.length,
          sample: example,
          opened,
          told: [opened, ...rewritten(table)],
          converted,
          output: outputOf(items),
          hidden,
          above,
          formulas,
          notes,
        });
      } catch (error) {
        if (error?.name === 'AbortError') return;
        trouble.textContent = app.describe(error);
        trouble.hidden = false;
      }
    }

    add(files);
  };
}
