import { $, button, check, element, fieldName, icon, number } from './ui.js';
import { categories, matchingCells } from './inspection.js';
import { headerOrder, mergeInput, probeSource } from './merge.js';
import { compute } from './compute.js';
import { fileSize, task } from './tasks.js';
import { READ_SIZE } from './import.js';
import { mergeExamples } from './sample.js';
import { delimiters, fileFormat, inspectFile, inventory } from './intake.js';
import { prepareSource } from './readers.js';

function heading(text, trailing) {
  const row = element('div');
  row.className = 'tool-heading';
  row.append(element('h3', text), trailing);
  return row;
}

function rule(name, title, note, selected, key) {
  const entry = check(!!selected, title);
  const { box, wrapper } = entry;
  box.id = key;
  const label = wrapper.querySelector('span');
  label.append(element('small', note));
  wrapper.prepend(icon(name));
  wrapper.append(box);
  return entry;
}

export function openInspection(table, modal, { apply, review, report }) {
  const { options, audit } = table;
  const summary = element('div');
  summary.className = 'audit-summary';
  const value = element('strong');
  value.setAttribute('aria-live', 'polite');
  const scanned =
    number(table.length - Number(options.hasHeaders)) +
    ' kaynak satırı · ' +
    number(options.columns.length - options.masked.size) +
    ' sütun tarandı';
  const details = element('div');
  details.append(value, element('small', scanned));
  summary.append(icon('scan-line'), details);
  const actions = element('div');
  actions.className = 'audit-actions';
  const see = button('table-2', 'Tabloda gör, maskelenmemiş eşleşmeler', 'Tabloda gör');
  see.id = 'review-hits';
  see.hidden = !table.pendingCount;
  see.onclick = review;
  const save = button('file-down', 'Raporu indir, veri kontrolü', 'Raporu indir');
  save.title = 'Uygulanan ayarların özeti · Hücre değerleri veya dosya adları içermez';
  save.id = 'save-report';
  save.onclick = () => report(save);
  const reminder = element('small', 'Yeni rapor için değişiklikleri uygulayın.');
  actions.append(see, save, reminder);
  const select = button(null, 'Tüm eşleşmeleri maskele');
  const matches = element('div');
  matches.className = 'matches';
  const boxes = categories.map(({ flag, title, icon: glyph }, i) => {
    const count = matchingCells(audit, flag);
    const hints = audit.hints[i];
    const fields =
      hints
        .slice(0, 2)
        .map((j) => fieldName(table, j))
        .join(', ') + (hints.length > 2 ? '…' : '');
    const entry = rule(glyph, title, fields || 'Eşleşme yok', options.personal & flag, 'mask-' + flag);
    entry.box.disabled = !count && !entry.box.checked;
    entry.box.setAttribute('aria-label', title + ' maskele');
    entry.wrapper.querySelector('span').title = fields;
    entry.wrapper.insertBefore(element('b', number(count)), entry.box);
    entry.box.onchange = update;
    matches.append(entry.wrapper);
    return { ...entry, flag };
  });
  const available = () => boxes.filter(({ box }) => !box.disabled);
  const allSelected = () => available().every(({ box }) => box.checked);
  const flags = () => boxes.reduce((value, { flag, box }) => value | (box.checked ? flag : 0), 0);
  const total = matchingCells(audit, -1);
  function update() {
    const selected = matchingCells(audit, flags());
    const changed =
      flags() !== options.personal ||
      trim.box.checked !== options.trim ||
      empty.box.checked !== options.dropEmpty ||
      distinct.box.checked !== options.unique;
    see.hidden = changed || !table.pendingCount;
    save.hidden = changed;
    reminder.hidden = !changed;
    value.textContent = selected
      ? number(selected) + ' / ' + number(total) + (changed ? ' hücre maskelenecek' : ' hücre maskelendi')
      : total
        ? number(total) + ' olası hassas hücre'
        : 'Bu dört kalıpla eşleşme yok';
    summary.classList.toggle('selected', selected > 0);
    select.hidden = !available().length;
    select.textContent = allSelected() ? 'Seçimi kaldır' : 'Tümünü seç';
    select.title = select.textContent;
    select.setAttribute('aria-label', select.textContent);
  }
  select.onclick = () => {
    const on = !allSelected();
    for (const { box } of available()) box.checked = on;
    update();
  };
  const trim = rule(
    'align-horizontal-space-around',
    'Kenar boşluklarını kırp',
    audit.spaces
      ? number(audit.spaces) + ' hücrenin başında veya sonunda boşluk var.'
      : 'Fazladan boşluk bulunamadı.',
    options.trim,
    'trim',
  );
  const empty = rule(
    'fold-vertical',
    'Boş satırları çıkar',
    audit.blank ? number(audit.blank) + ' satırda seçili alanların tümü boş.' : 'Boş satır bulunamadı.',
    options.dropEmpty,
    'drop-empty',
  );
  const distinct = rule(
    'copy-minus',
    'Tekrarları kaldır',
    'Temizleme ve maskeleme sonrası aynı olan satırların ilkini tut.',
    options.unique,
    'dedup',
  );
  for (const { box } of [trim, empty, distinct]) box.onchange = update;
  update();
  const rules = element('div');
  rules.className = 'rule-list';
  rules.append(trim.wrapper, empty.wrapper, distinct.wrapper);
  const note = element(
    'p',
    'Eşleşen hücrenin tamamı [GİZLİ] olur. ' +
      (options.hasHeaders ? 'Başlıklar taranmaz. ' : '') +
      'Eşleşmeler hatalı veya eksik olabilir.',
  );
  note.className = 'tool-note';
  modal(
    'Veri kontrolü',
    [
      summary,
      actions,
      heading('Hassas verileri maskele', select),
      matches,
      note,
      element('h3', 'Tabloyu temizle'),
      rules,
    ],
    'Uygula',
    () =>
      apply({
        ...options,
        personal: flags(),
        trim: trim.box.checked,
        dropEmpty: empty.box.checked,
        unique: distinct.box.checked,
      }),
  );
}

export function searchOptions(table, scope, modal, apply) {
  const column = element('select');
  const label = element('label', 'Aranacak sütun');
  column.id = label.htmlFor = 'search-column';
  column.append(new Option('Tüm sütunlar', ''));
  for (const j of table.options.columns)
    column.append(new Option(j + 1 + ' · ' + fieldName(table, j), String(j)));
  column.value = scope.column ?? '';
  const exact = check(scope.exact, 'Yalnızca tam hücre eşleşmeleri');
  exact.box.id = 'search-exact';
  modal(
    'Arama ayarları',
    [
      label,
      column,
      exact.wrapper,
      element(
        'p',
        'Arama, tabloda görünen değerleri Türkçe büyük ve küçük harf kurallarına göre karşılaştırır.',
      ),
    ],
    'Uygula',
    () => apply({ column: column.value === '' ? null : Number(column.value), exact: exact.box.checked }),
  );
}

export function openMerge(files, modal, load, replacing, current) {
  const picker = element('input');
  picker.type = 'file';
  picker.id = 'merge-files';
  picker.multiple = picker.hidden = true;
  const switcher = element('div');
  switcher.className = 'file-switch';
  const join = button('table-2', 'Tabloları birleştir', 'Tabloları birleştir');
  const catalog = button('files', 'Dosya listesi', 'Dosya listesi');
  join.id = 'join-tables';
  catalog.id = 'list-files';
  switcher.append(join, catalog);
  let listing = false,
    explicit = false,
    ongoing;
  function changeMode(list, manual = true) {
    listing = list;
    explicit ||= manual;
    if (listing) ongoing?.abort();
    render();
  }
  join.onclick = () => changeMode(false);
  catalog.onclick = () => changeMode(true);
  const add = button('plus', 'Dosya ekle', 'Dosya ekle');
  add.id = 'add-files';
  const demo = button('file-stack', 'İki örnek dosyayla dene', 'İki örnek dosyayla dene');
  demo.id = 'merge-demo';
  demo.onclick = () => append(mergeExamples(), true);
  const reuse = button('plus', 'Açık dosyayı ekle', 'Açık dosyayı ekle');
  reuse.id = 'merge-current';
  if (current) {
    reuse.title = current.file.name;
    reuse.onclick = () => append([current.file], false, current.delimiter);
  }
  const list = element('div');
  list.className = 'merge-list';
  const state = element('div');
  state.className = 'merge-state';
  state.setAttribute('role', 'status');
  const trace = check(false, 'Dosya adlarını ayrı bir sütuna ekle');
  trace.box.id = 'include-source';
  const info = element('p', 'Başlıklar aynı olmalı. Farklı sıradaki sütunlar ilk dosyaya göre hizalanır.');
  const warning = element(
    'p',
    'Yeni tablo açık tablonun yerini alacak. Sadece aşağıdaki dosyalar birleştirilecek.',
  );
  warning.hidden = !replacing;
  warning.className = 'tool-note';
  const entries = [];
  const queue = new Set();
  const controller = new AbortController();
  const { signal } = controller;
  const submit = $('#confirm');

  function status() {
    if (signal.aborted || !list.isConnected) return;
    list.classList.toggle('inventory', listing);
    join.setAttribute('aria-pressed', String(!listing));
    catalog.setAttribute('aria-pressed', String(listing));
    trace.wrapper.hidden = listing;
    $('#dialog-title').textContent = listing ? 'Dosya listesi' : 'Dosyaları birleştir';
    warning.textContent = listing
      ? 'Liste açık tablonun yerini alacak.'
      : 'Yeni tablo açık tablonun yerini alacak. Sadece aşağıdaki dosyalar birleştirilecek.';
    submit.textContent = listing ? 'Listeyi aç' : 'Birleştir';
    info.textContent = listing
      ? 'Her dosyanın adı, uzantısı, türü, boyutu ve tarihi ayrı sütunlarda gösterilir.'
      : 'Başlıklar aynı olmalı. Farklı sıradaki sütunlar ilk dosyaya göre hizalanır.';
    if (listing) {
      let bytes = 0;
      for (const { original: file, preview, info } of entries) {
        bytes += file.size;
        preview.classList.remove('invalid');
        preview.textContent = fileSize(file.size) + ' · ' + fileFormat(file, info);
      }
      submit.disabled = !entries.length;
      state.classList.remove('issue');
      state.replaceChildren(
        icon('files'),
        element(
          'span',
          entries.length
            ? number(entries.length) + ' dosya · ' + fileSize(bytes)
            : 'Dosyaları ekleyin veya buraya bırakın.',
        ),
      );
      return;
    }
    let errors = 0,
      busy = false,
      reordered = 0;
    const first = entries[0]?.probe;
    let size = 0;
    for (const entry of entries) {
      const { file, preview, probe } = entry;
      size += file.size;
      let error = entry.error;
      let description = 'Başlıklar okunuyor…';
      if (!probe && !error) busy = true;
      if (probe) {
        description =
          number(probe.keys.length) +
          ' sütun · ' +
          delimiters.find(([, value]) => value === probe.delimiter)[0];
        if (first) {
          try {
            if (headerOrder(first.keys, probe.keys)) {
              description += ' · Hizalanacak';
              reordered++;
            }
          } catch (e) {
            error = e.message;
          }
        }
      }
      if (error) errors++;
      preview.classList.toggle('invalid', !!error);
      if (preview.textContent !== (error || description)) preview.textContent = error || description;
    }
    const n = entries.length;
    submit.disabled = n < 2 || busy || !!errors;
    state.classList.toggle('issue', !!errors);
    state.replaceChildren(
      icon(errors ? 'circle-help' : 'file-stack'),
      element(
        'span',
        busy
          ? 'Başlıklar kontrol ediliyor…'
          : errors
            ? number(errors) + ' dosyayı kontrol edin.'
            : n < 2
              ? 'Başlıkları eşleşen en az iki tablo seçin.'
              : number(n) +
                ' dosya · ' +
                fileSize(size) +
                (reordered ? ' · ' + number(reordered) + ' dosya hizalanacak' : ''),
      ),
    );
  }

  // Inspect only a single initial window at a time, even for a large batch.
  // A source removed or reconfigured during a read cannot overwrite its replacement.
  let probing = false;
  async function probePending() {
    if (probing || listing) return;
    probing = true;
    try {
      let count = 0;
      while (!signal.aborted && queue.size && !listing) {
        const entry = queue.values().next().value;
        queue.delete(entry);
        const { file } = entry;
        ongoing = new AbortController();
        const reading = ongoing.signal;
        entry.cancel = () => ongoing?.abort();
        try {
          if (!entry.prepared) entry.info ??= await inspectFile(file, reading);
          const prepared =
            entry.prepared ?? (await prepareSource(file, { signal: reading }, entry.info, entry.choice));
          reading.throwIfAborted();
          entry.prepared = prepared;
          entry.info = prepared.info;
          if (prepared.converted && prepared.file) entry.delimiter = prepared.delimiter;
          entry.delimiter ??= prepared.delimiter ?? 'auto';
          controls(entry);
          if (!prepared.file) {
            if (prepared.choices?.length) throw new Error('Bölüm seçin.');
            entry.error = prepared.issue || 'Dosya listesi görünümünde açabilirsiniz.';
            if (!explicit) changeMode(true, false);
            continue;
          }
          // Give plain text a real header so line one stays a data record.
          const strip = prepared.bom || (entry.info?.bom && prepared.file === file);
          entry.input =
            entry.delimiter === 'lines'
              ? new File(['Metin\r\n', strip ? prepared.file.slice(3) : prepared.file], file.name)
              : prepared.file;
          const probe = await probeSource(entry.input, entry.delimiter, reading);
          if (!queue.has(entry)) entry.probe = probe;
        } catch (error) {
          if (signal.aborted) return;
          if (reading.aborted) {
            if (entries.includes(entry)) queue.add(entry);
            continue;
          }
          if (!queue.has(entry)) {
            entry.error = error.message || 'Dosya okunamadı.';
            if (!explicit && !entry.prepared) changeMode(true, false);
          }
        } finally {
          entry.cancel = null;
          ongoing = null;
        }
        // Bound the number of complete list layouts for batches of many files.
        if (++count % Math.max(1, Math.ceil(entries.length / 12)) === 0 && queue.size) status();
      }
      status();
    } finally {
      probing = false;
    }
  }

  function controls(item) {
    const { select, prepared } = item;
    const choose = prepared?.choices?.length > (prepared?.archive ? 0 : 1);
    select.replaceChildren();
    select.disabled = false;
    if (choose) {
      select.setAttribute('aria-label', item.file.name + ' bölüm');
      select.append(new Option('Bölüm seçin', ''));
      prepared.choices.forEach((name, index) => select.append(new Option(name, String(index))));
      select.value = item.choice == null ? '' : String(item.choice);
    } else if (prepared?.converted) {
      select.setAttribute('aria-label', item.file.name + ' içerik');
      select.append(new Option(prepared.archive ? 'Arşiv listesi' : 'Tablo'));
      select.disabled = true;
    } else {
      select.setAttribute('aria-label', item.file.name + ' ayırıcı');
      for (const [title, value] of delimiters) select.append(new Option(title, value));
      select.value = item.delimiter ?? 'auto';
    }
    select.onchange = () => {
      item.cancel?.();
      if (choose) {
        item.choice = select.value === '' ? undefined : Number(select.value);
        item.prepared = null;
      } else item.delimiter = select.value;
      item.error = item.probe = null;
      queue.add(item);
      $('#error').hidden = true;
      status();
      probePending();
    };
  }

  function render() {
    const rows = entries.map((item, i) => {
      const row = element('div');
      const label = element('div');
      const name = element('strong', item.file.name);
      name.title = item.file.name;
      label.append(name, item.preview);
      const select = (item.select = element('select'));
      controls(item);
      const moves = element('div');
      function shift(glyph, title, delta) {
        const move = button(glyph, item.file.name + ' ' + title);
        const to = i + delta;
        move.disabled = to < 0 || to >= entries.length;
        move.onclick = () => {
          entries.splice(i, 1);
          if (delta) entries.splice(to, 0, item);
          else {
            item.cancel?.();
            queue.delete(item);
          }
          render();
          const focus = list.children[Math.min(to, entries.length - 1)];
          (focus?.querySelector('button:enabled') || add).focus();
        };
        moves.append(move);
      }
      shift('arrow-up', 'yukarı taşı', -1);
      shift('arrow-down', 'aşağı taşı', 1);
      shift('trash-2', 'listeden kaldır', 0);
      row.append(element('b', i + 1), label, select, moves);
      return row;
    });
    list.replaceChildren(...rows);
    list.hidden = !entries.length;
    demo.hidden = !!entries.length || !!current;
    reuse.hidden = !current || entries.some((item) => item.file === current.file);
    $('#error').hidden = true;
    status();
    probePending();
  }

  function append(more, example = false, separator) {
    for (const file of more) {
      const item = {
        file,
        original: file === current?.file && current.original ? current.original : file,
        example,
        prepared: separator ? { file, delimiter: separator } : null,
        delimiter: separator,
        preview: element('small'),
      };
      queue.add(item);
      entries.push(item);
    }
    render();
  }
  add.onclick = () => picker.click();
  picker.onchange = () => {
    append(picker.files);
    picker.value = '';
  };

  modal(
    'Dosyaları birleştir',
    [switcher, info, warning, heading('Dosya sırası', add), picker, list, state, demo, reuse, trace.wrapper],
    'Birleştir',
    async () => {
      if (listing) {
        const files = entries.map((entry) => entry.original);
        if (!files.length) throw new Error('Bir dosya ekleyin.');
        const data = inventory(files);
        return load(await compute('open', { data }), 'dosya-listesi.csv');
      }
      // Keep the separators shown during review, even when the full read
      // window contains more rows than the initial probe.
      const chosen = entries.map(({ input, probe }) => ({ file: input, delimiter: probe.delimiter }));
      const input = mergeInput(chosen, trace.box.checked);
      const table = await task('Dosyalar birleştiriliyor', input.file.size > READ_SIZE, (context) =>
        compute('open', input, context),
      );
      load(
        table,
        'birlesik.csv',
        entries.every((item) => item.example),
      );
    },
  );
  const panel = $('#modal');
  const finish = () => {
    if (panel.open && list.isConnected) return;
    panel.classList.remove('merge-hover');
    controller.abort();
    ongoing?.abort();
  };
  panel.addEventListener('close', finish, { signal });
  panel.addEventListener(
    'dragover',
    (event) => {
      if (event.dataTransfer.types.includes('Files')) {
        event.preventDefault();
        panel.classList.add('merge-hover');
      }
    },
    { signal },
  );
  panel.addEventListener(
    'dragleave',
    (event) => {
      if (!panel.contains(event.relatedTarget)) panel.classList.remove('merge-hover');
    },
    { signal },
  );
  panel.addEventListener(
    'drop',
    (event) => {
      event.preventDefault();
      panel.classList.remove('merge-hover');
      if (event.dataTransfer.files.length) append(event.dataTransfer.files);
    },
    { signal },
  );
  append(files);
}
