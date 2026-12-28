// Every way a table gets in: a chosen file, a drop, the clipboard, or the sample.
import { formatCsv } from '../engine/csv.js';
import { fromHeadings } from '../engine/headings.js';
import { hexFile, hexOf, inventory, isDirect, sizeText, sniff, toUtf8, typeName } from '../engine/files.js';
import { utf8 } from '../engine/hash.js';
import { prepare } from '../readers/host.js';
import { aboveText, shifted } from './above.js';
import { $, h, icon, iconButton, isWriting, uid } from './dom.js';
import { DELIMITERS, SEPARATOR, pick } from './fields.js';
import { num } from './format.js';
import { hiddenIn, hiddenText, withoutHidden } from './hidden.js';
import { capitalize } from './intent/turkish.js';
import { busy, confirm, modal, toast } from './layers.js';
import { createMerge } from './merge.js';
import { doubtOf } from './reading.js';
import { SAMPLE } from './sample.js';
import { hand, suitable } from './save.js';

const SMALL = 196608;
const ENCODINGS = [
  ['utf-8', 'UTF-8'],
  ['windows-1254', 'Türkçe (Windows-1254)'],
  ['ibm857', 'Türkçe (eski DOS programları)'],
  ['windows-1252', 'Batı Avrupa (Windows-1252)'],
  ['utf-16le', 'UTF-16 LE'],
  ['utf-16be', 'UTF-16 BE'],
];
const HEADINGS = [['auto', 'Otomatik'], ...Array.from({ length: 20 }, (_, i) => [String(i + 1), `${i + 1}. satır`])];
const REPLACES = 'Açık tablonun yerini alacak. Tablodaki değişiklikler silinecek.';
const KINDS = { json: 'JSON', jsonl: 'JSON Lines', pdf: 'PDF', excel: 'Excel', web: 'Web tablosu', zip: 'Belge', xml: 'XML', gzip: 'Arşiv' };

const later = (run, stage) => ({ ...run, progress: (done, total, note) => run.progress(done, total, note ?? stage) });

export function createFiles(app) {
  const { host, session } = app;
  const chooser = $('#file-input');

  async function load(table, file) {
    app.output.fresh(file.output);
    const hidden = hiddenIn(file, table.options);
    const above = aboveText(file.above);
    const left = [...above, ...(file.notes ?? [])];
    const opened = [file.opened ?? 'Dosya açıldı', ...left.map(({ done }) => done), hidden && `gizli ${hiddenText(hidden)} da içinde`].filter(Boolean);
    // The certificate leaves with the copy. It names no other file.
    const told = [...(file.told ?? []), ...left.map(({ done, told: own = done }) => capitalize(own))];
    await session.open(table, file, file.sample ? 'Örnek veri açıldı' : opened.join(', '), told);
    const notes = [];
    if (above.length) notes.push({ text: above.map(({ note }) => note).join(' '), ...(file.startAt && { action: 'Olduğu gibi aç', run: () => file.startAt(1) }) });
    for (const { note } of file.notes ?? []) if (note) notes.push({ text: note });
    if (file.formulas) notes.push({ text: `${num(file.formulas)} formülün sonucu dosyada yok. Dosyayı Excel’de açıp kaydedin, sonra yeniden açın.` });
    if (hidden) notes.push({ text: `Dosyada gizli ${hiddenText(hidden)} da açıldı.`, action: 'Gizlileri çıkar', change: withoutHidden(hidden) });
    if (file.converted?.length)
      notes.push({ text: file.converted.length > 2 ? `${num(file.converted.length)} sütun ortak yazımla okundu, ayrıntısı Geçmiş’te.` : file.converted.join('. ') + '.' });
    if (table.startsWithData)
      notes.push({
        text: 'İlk satırda kişisel veri var, başlık sayılmadı.',
        action: 'İlk satırı başlık yap',
        change: { patch: (options) => ({ ...options, hasHeaders: true }) },
      });
    const doubt = doubtOf(table);
    if (doubt) notes.push({ text: doubt.text, action: doubt.action, change: { patch: doubt.patch } });
    if (!notes.length) return;
    const first = notes.find(({ action }) => action);
    toast(notes.map(({ text }) => text).join(' '), { action: first?.action, run: first?.run ?? (() => app.change(first.change)), stay: 15000 });
  }
  /**
   * Opens delimited text from the row of its headings on: `{ table, above }`. `heading` is the row somebody has chosen,
   * counted from 1.
   */
  async function openText({ file, delimiter, known, top = 0 }, run, heading) {
    const own = await fromHeadings(file, delimiter, { heading: heading && Math.max(0, heading - 1 - top), signal: run.signal });
    const about = own ? { file: own.file, delimiter: own.delimiter, above: own.count, given: own.context } : { file, delimiter };
    return { table: await host.run('open', { ...about, known, isChosen: !!heading }, later(run, 'Tablo okunuyor')), above: own };
  }
  /** Shows a table that was read from `text`. It can be read again from another row on, as long as `file` stays open. */
  const loadText = ({ table, above }, text, file) =>
    load(table, {
      ...file,
      above: above ?? undefined,
      hidden: shifted(text.hidden, above?.count ?? 0),
      formulas: text.formulas,
      notes: text.notes,
      /** `line` is a row of the text, counted from 1, whatever stands in the table now. */
      startAt: text.delimiter === 'lines' ? undefined : async (line) => {
        const ask = { title: 'Dosyayı yeniden oku', text: 'Tablodaki değişiklikler silinecek.', action: 'Yeniden oku' };
        if (session.changed && !(await confirm(ask))) return;
        try {
          await loadText(await busy('Tablo okunuyor', (run) => openText({ ...text, top: 0 }, run, line)), text, file);
        } catch (error) {
          app.failed(error);
        }
      },
    });

  async function sample() {
    const table = await host.run('open', { data: SAMPLE.map((row) => [...row]) });
    await load(table, { name: 'trafik-raporu.csv', size: utf8(formatCsv(SAMPLE)).length, sample: true });
  }

  /** Work that would be lost is only replaced after a yes. */
  const mayReplace = (name) =>
    !session.changed ||
    confirm({
      title: 'Dosyayı aç',
      text: `${name} açık tablonun yerini alacak. Tablodaki değişiklikler silinecek.`,
      action: 'Dosyayı aç',
    });

  // One file

  async function openOne(file) {
    let info;
    let result;
    try {
      const opened = await busy('Dosya açılıyor', async (run) => {
        info = await sniff(file, run.signal);
        result = await prepare(file, isDirect(info) ? run : later(run, `${KINDS[info.kind] ?? 'Dosya'} okunuyor`), info);
        info = result.info;
        return result.file ? openText(result, run) : null;
      });
      const found = { choices: result.choices, choice: result.choice, archive: !!result.archive, issue: result.issue ?? (file.size ? undefined : 'Bu dosya boş, tabloya dönüşecek veri yok.') };
      if (!opened) return source(file, info, { ...found, initial: true });
      if (await mayReplace(file.name))
        await loadText(opened, result, { name: file.name, size: file.size, original: file, output: suitable(!result.archive && info, opened.table.delimiter), reopen: () => source(file, info, found) });
    } catch (error) {
      if (error?.name === 'AbortError') return;
      if (info?.kind === 'table') await repair(result?.file ?? file, file, info, error);
      else source(file, info, { issue: app.describe(error) });
    }
  }

  /** Offers the text of a delimited file that could not be read, so that it can be corrected on the spot. */
  async function repair(readable, file, info, error) {
    let text = '';
    if (readable.size <= SMALL)
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(await readable.arrayBuffer());
        if (text.includes('\0')) text = '';
      } catch {
        text = '';
      }
    paste({
      text,
      blob: text ? null : readable,
      name: file.name,
      size: file.size,
      issue: app.describe(error),
      original: file,
      other: () => source(file, info, { issue: app.describe(error) }),
      reopen: (delimiter) => () =>
        source(file, info, {
          previous: { mode: delimiter === 'lines' ? 'lines' : 'table', delimiter: delimiter === 'lines' ? 'auto' : delimiter, encoding: info.encoding },
        }),
    });
  }

  function card(file, info) {
    return h(
      'div',
      { class: 'file-card' },
      icon('file'),
      h('div', { class: 'name' }, h('b', { title: file.name }, file.name), h('small', null, `${sizeText(file.size)}, ${typeName(file, info)}`)),
      iconButton('download', 'Özgün dosyayı indir', {
        onclick: () => hand([file], file.name.replace(/[\p{Cc}\p{Cf}/\\]/gu, '_') || 'dosya', 'application/octet-stream'),
      }),
    );
  }

  /** Media plays in place; everything else shows its first bytes. */
  function peek(file, info, closing) {
    const box = h('div', { class: 'peek' });
    async function bytes() {
      try {
        const start = new Uint8Array(await file.slice(0, 48).arrayBuffer());
        const lines = [];
        for (let at = 0; at < start.length; at += 16)
          lines.push(at.toString(16).padStart(4, '0') + '  ' + hexOf(start.subarray(at, at + 16)).replace(/../g, '$& '));
        box.replaceChildren(h('pre', null, lines.join('\n')));
      } catch {
        box.replaceChildren('Dosyanın içeriği okunamadı.');
      }
    }
    if (!info?.mime) {
      bytes();
      return box;
    }
    const kind = info.mime.split('/')[0];
    const url = URL.createObjectURL(new Blob([file], { type: info.mime }));
    const media = h(kind === 'image' ? 'img' : kind, { 'aria-label': file.name });
    if (kind === 'image') media.alt = file.name;
    else Object.assign(media, { preload: 'metadata', controls: true, playsInline: true });
    media.onerror = bytes;
    media.src = url;
    closing.push(() => {
      media.onerror = null;
      media.pause?.();
      media.removeAttribute('src');
      media.load?.();
      URL.revokeObjectURL(url);
    });
    box.append(media);
    return box;
  }

  /** How a file is to be read: sheet, archive member, delimiter, encoding, or only its details. */
  function source(file, info, { issue, choices, choice, initial, previous, archive = false } = {}) {
    const closing = [];
    const many = archive ? !!choices?.length : choices?.length > 1;
    const groups = !archive && info?.kind !== 'excel';
    const readable = info && info.kind !== 'media' && info.kind !== 'binary';
    const other = [
      ['inventory', 'Yalnızca dosya bilgileri (ad, boyut, tarih)'],
      ...(file.size ? [['hex', 'Ham baytlar (teknik)']] : []),
      ...(file.size && info?.kind !== 'media'
        ? [
            ['lines', 'Her satır bir hücre'],
            ['table', 'Ayırıcıyla ayrılmış tablo'],
          ]
        : []),
    ];
    const options = many
      ? [
          [archive ? 'Arşiv içeriği' : groups ? 'Dosyadaki tablolar' : 'Çalışma sayfaları', choices.map((title, i) => [String(i), title])],
          ['Diğer seçenekler', other],
        ]
      : [...(readable && !isDirect(info) ? [['source', 'Dosyadaki tablo']] : []), ...other];
    const start =
      previous?.mode ??
      (issue ? 'inventory' : many ? String(choice ?? 0) : info?.kind === 'table' || info?.kind === 'lines' ? info.kind : options[0][0]);
    const mode = pick('Tabloda göster', options, start, () => explain());
    const delimiter = pick(SEPARATOR, DELIMITERS.filter(([key]) => key !== 'lines'), previous?.delimiter ?? (info?.kind === 'table' ? info.delimiter : 'auto'));
    const encoding = pick('Karakter kodlaması', ENCODINGS, previous?.encoding ?? info?.encoding ?? 'utf-8');
    const heading = pick('Başlık satırı', HEADINGS, previous?.heading ?? 'auto');
    const note = h('p', { class: 'quiet-note' });
    const trouble = h('p', { class: 'issue', role: 'alert', hidden: !issue }, issue ?? '');
    const chosen = () => (many && /^\d+$/.test(mode.list.value) ? 'source' : mode.list.value);
    function explain() {
      const now = chosen();
      delimiter.element.hidden = now !== 'table';
      encoding.element.hidden = now !== 'lines' && now !== 'table';
      heading.element.hidden = now !== 'table' && now !== 'source';
      note.textContent = {
        inventory: 'Dosyanın içi okunmaz. Adı, türü, boyutu ve değiştirilme tarihi tabloya yazılır.',
        hex: 'Dosyanın baytları olduğu gibi listelenir. Bu görünümde kişisel veriler bulunamaz ve maskelenemez.',
        table: 'Metin, seçtiğiniz işarete göre sütunlara ayrılır. Türkçe harfler bozuk görünürse başka bir kodlama seçin.',
        lines: 'Her metin satırı tek bir hücreye yazılır. Türkçe harfler bozuk görünürse başka bir kodlama seçin.',
        source: archive
          ? info.kind === 'zip' && mode.list.value === '0'
            ? 'Arşivdeki dosyaların adları, boyutları ve parolalı olup olmadıkları listelenir.'
            : 'Seçtiğiniz dosya arşivden çıkarılır ve bu cihazda açılır.'
          : info?.kind === 'excel'
            ? 'Hücrelerdeki değerler alınır. Formüller ve makrolar çalıştırılmaz.'
            : 'Seçtiğiniz içerik bu cihazda okunur.',
      }[now];
    }
    async function open() {
      const now = chosen();
      const picked = now === 'source' && many ? Number(mode.list.value) : choice;
      const settings = { mode: mode.list.value, delimiter: delimiter.list.value, encoding: encoding.list.value, heading: heading.list.value };
      const line = Number(settings.heading) || undefined;
      trouble.hidden = true;
      try {
        let text = null;
        const opened = await busy('Dosya açılıyor', async (run) => {
          if (now === 'inventory') return { table: await host.run('open', { data: inventory([file]) }, run) };
          if (now === 'hex') return { table: await host.run('open', { file: hexFile(file), delimiter: ',' }, later(run, 'Tablo okunuyor')) };
          if (now === 'table' || now === 'lines') text = { file: await toUtf8(file, settings.encoding, run), delimiter: now === 'lines' ? 'lines' : settings.delimiter };
          else text = await prepare(file, later(run, 'İçerik okunuyor'), info, picked);
          if (!text.file) throw new Error(text.issue || 'Bu bölüm okunamadı.');
          return openText(text, run, line);
        });
        own.close(true);
        const { delimiter: sign } = opened.table;
        const about = {
          name: file.name,
          size: file.size,
          original: file,
          output: suitable(now === 'source' && !text.archive && info, sign),
          reopen: () => source(file, info, { choices, choice: picked, previous: settings, archive }),
        };
        await (text ? loadText(opened, text, about) : load(opened.table, about));
      } catch (error) {
        if (error?.name === 'AbortError') return;
        trouble.textContent = app.describe(error);
        trouble.hidden = false;
      }
    }
    const own = modal({
      title: initial && many ? (archive ? 'Arşiv içeriği' : groups ? 'Tablo seçin' : 'Çalışma sayfası seçin') : 'Açma seçenekleri',
      body: [
        card(file, info),
        !choices?.length && !readable && file.size > 0 && peek(file, info, closing),
        trouble,
        mode.element,
        delimiter.element,
        encoding.element,
        heading.element,
        note,
        session.changed && h('p', { class: 'quiet-note' }, REPLACES),
      ].filter(Boolean),
      foot: [h('button', { type: 'button', class: 'solid-button', data: { focus: '' }, onclick: open }, 'Tabloyu aç')],
      onclose: () => closing.forEach((run) => run()),
    });
    explain();
  }

  // Text from the clipboard

  function paste({ text = '', blob = null, name = 'veri.csv', size, issue, original, other, reopen } = {}) {
    let large = blob ?? (text.length > SMALL ? new Blob([text]) : null);
    const area = h('textarea', {
      class: 'paste',
      rows: 10,
      spellcheck: false,
      placeholder: 'Excel’den, Google E-Tablolar’dan veya bir metin dosyasından kopyaladığınız tabloyu buraya yapıştırın…',
      'aria-label': 'Tablo metni',
      data: { focus: '' },
    });
    const held = h('p', { class: 'held' });
    const show = () => {
      area.hidden = !!large;
      held.hidden = !large;
      if (large) held.textContent = `${name}, ${sizeText(large.size)}`;
    };
    if (!large) area.value = text;
    area.onpaste = (event) => {
      const found = event.clipboardData?.getData('text/plain');
      if (!found || found.length <= SMALL || area.selectionStart !== 0 || area.selectionEnd !== area.value.length) return;
      // Millions of characters in a text field would freeze the page.
      event.preventDefault();
      large = new Blob([found]);
      show();
    };
    const delimiter = pick(SEPARATOR, DELIMITERS, 'auto');
    const trouble = h('p', { class: 'issue', role: 'alert', hidden: !issue, id: uid('issue') }, issue ?? '');
    async function open() {
      const from = large ?? new Blob([area.value]);
      const chosen = delimiter.list.value;
      trouble.hidden = true;
      try {
        const own = { file: from, delimiter: chosen };
        const opened = await busy('Tablo okunuyor', (run) => openText(own, run));
        box.close(true);
        // Cells copied from a spreadsheet arrive with tabs between them.
        const like = !original && opened.table.delimiter === '\t' ? { kind: 'excel' } : null;
        await loadText(opened, own, { name, size: size ?? from.size, original, output: suitable(like, opened.table.delimiter), reopen: reopen?.(chosen) });
      } catch (error) {
        if (error?.name === 'AbortError') return;
        trouble.textContent = app.describe(error);
        trouble.hidden = false;
      }
    }
    const box = modal({
      title: issue ? (large ? 'Dosya okunamadı' : 'Dosyanın metnini düzeltin') : 'Veri yapıştır',
      body: [trouble, area, held, delimiter.element, session.changed && h('p', { class: 'quiet-note' }, REPLACES)].filter(Boolean),
      foot: [
        other && h('button', { type: 'button', class: 'line-button left', onclick: () => (box.close(true), other()) }, 'Açma seçenekleri'),
        h('button', { type: 'button', class: 'solid-button', onclick: open }, 'Tabloyu aç'),
      ].filter(Boolean),
    });
    show();
  }

  // Several files

  const merge = createMerge(app, { load });
  /** The open file can join a merge as long as nothing has been changed in it. */
  function current() {
    const { file, table } = session;
    const plain = table?.file instanceof Blob && !table.sources && !file.sample && !session.changed && table.options.hasHeaders;
    if (!plain) return null;
    const input = new File([table.file], file.name, { lastModified: file.original?.lastModified });
    return { file: input, delimiter: table.blocks[0].start ? 'auto' : table.delimiter, known: table.known, hidden: file.hidden, formulas: file.formulas, notes: file.notes, above: file.above ?? null, original: file.original ?? input, output: app.output.usual };
  }
  function take(files) {
    if (document.querySelector('dialog[open]')) return;
    if (files.length === 1) openOne(files[0]);
    else merge(files, current());
  }

  chooser.onchange = () => {
    if (chooser.files.length) take([...chooser.files]);
    chooser.value = '';
  };
  document.addEventListener('paste', (event) => {
    if (event.defaultPrevented || isWriting(event.target) || document.querySelector('dialog[open]')) return;
    const text = event.clipboardData?.getData('text/plain');
    const { files } = event.clipboardData ?? {};
    if (files?.length && !text?.includes('\t')) {
      event.preventDefault();
      take([...files]);
    } else if (text) {
      event.preventDefault();
      paste({ text });
    }
  });
  const drop = $('#drop');
  document.addEventListener('dragover', (event) => {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    drop.hidden = !!document.querySelector('dialog[open]');
  });
  document.addEventListener('dragleave', (event) => {
    if (!event.relatedTarget) drop.hidden = true;
  });
  document.addEventListener('drop', (event) => {
    if (event.defaultPrevented || !event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    drop.hidden = true;
    if (event.dataTransfer.files.length) take([...event.dataTransfer.files]);
  });

  return {
    choose: () => chooser.click(),
    paste: () => paste(),
    merge: () => merge([], current()),
    sample,
    take,
    /** Makes a row of the open table the one with the headings. What stands above it is left out. */
    startAtRow(id) {
      const { file, options } = session;
      if (!id && !options.hasHeaders) return app.change({ patch: (own) => ({ ...own, hasHeaders: true }) });
      if (!file.startAt) return toast('Bu tabloda başlık satırı değiştirilemez');
      return file.startAt((file.above?.count ?? 0) + id + 1);
    },
    async restoreSample() {
      if (await mayReplace('Örnek trafik raporu')) await sample();
    },
    /**
     * A table made inside the page, such as an answer, opened as a file of its own. `about` is `{ known, given, people }`:
     * how it writes numbers, what its columns hold, and who stands in its headings.
     */
    async openRows(rows, name, about) {
      if (!(await mayReplace(name))) return;
      const table = await host.run('open', { data: rows, ...about });
      const { format, delimiter } = app.output.state;
      await load(table, { name, size: utf8(formatCsv(rows)).length, output: { format, delimiter } });
    },
  };
}
