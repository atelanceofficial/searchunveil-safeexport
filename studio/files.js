import { $, element, icon } from './ui.js';
import { READ_SIZE } from './import.js';
import { compute } from './compute.js';
import { fileSize, task, working } from './tasks.js';
import { delimiters, extension, fileFormat, hex, hexSource, inspectFile, inventory } from './intake.js';
import { convertText, isSimple, prepareSource } from './readers.js';

function badge(file) {
  const label = extension(file.name).toUpperCase();
  return /^[A-Z0-9]{1,5}$/.test(label) ? label : 'DOSYA';
}

export function setFileLabel(node, name) {
  const label = badge({ name });
  node.textContent = label;
  node.classList.toggle('long-ext', label.length === 4);
  node.classList.toggle('longer-ext', label.length > 4);
}

function fileCard(file, info, release) {
  const card = element('div');
  card.className = 'source-card';
  const mark = $('.toolbar .file-icon').cloneNode(true);
  const label = mark.querySelector('text');
  // On narrow screens the toolbar icon (including its paint servers) is
  // hidden. The source dialog must be able to paint independently.
  for (const gradient of mark.querySelectorAll('defs [id]')) {
    const id = gradient.id;
    gradient.id = 'detail-' + id;
    for (const shape of mark.querySelectorAll('[fill="url(#' + id + ')"]'))
      shape.setAttribute('fill', 'url(#' + gradient.id + ')');
  }
  label.removeAttribute('id');
  setFileLabel(label, file.name);
  const text = element('div');
  const title = element('strong', file.name);
  title.title = file.name;
  text.append(title, element('small', fileSize(file.size) + ' · ' + fileFormat(file, info)));
  const original = element('a');
  original.id = 'original-file';
  original.append(icon('download'));
  original.download = file.name.replace(/[\p{Cc}\p{Cf}\/\\]/gu, '_') || 'dosya';
  original.title = 'Özgün dosyayı indir';
  original.setAttribute('aria-label', original.title);
  // Untrusted content can be downloaded only as an attachment. In particular
  // never navigate to an HTML/SVG blob, even when it claims an image MIME.
  const url = URL.createObjectURL(new Blob([file], { type: 'application/octet-stream' }));
  original.href = url;
  let used = false;
  original.onclick = () => {
    used = true;
  };
  release.push(() => (used ? setTimeout(() => URL.revokeObjectURL(url), 30000) : URL.revokeObjectURL(url)));
  card.append(mark, text, original);
  return card;
}

function previewFile(file, info, release) {
  const frame = element('div');
  frame.className = 'source-preview';
  const bytes = async () => {
    if (!file.size) {
      frame.replaceChildren(element('span', 'Bu dosya boş.'));
      return;
    }
    try {
      const data = new Uint8Array(await file.slice(0, 48).arrayBuffer());
      const area = element('pre');
      for (let start = 0; start < data.length; start += 8) {
        const row = element('div');
        row.append(
          element('small', start.toString(16).padStart(4, '0')),
          element(
            'span',
            hex(data.subarray(start, start + 8))
              .match(/../g)
              .join(' '),
          ),
        );
        area.append(row);
      }
      frame.replaceChildren(area);
    } catch {
      frame.replaceChildren(element('span', 'Baytlar okunamadı.'));
    }
  };
  if (info?.mime) {
    const type = info.mime.split('/')[0];
    const view = element(type === 'image' ? 'img' : type);
    view.setAttribute('aria-label', file.name);
    if (type === 'image') view.alt = file.name;
    else {
      view.preload = 'metadata';
      view.controls = true;
      view.playsInline = true;
    }
    const url = URL.createObjectURL(new Blob([file], { type: info.mime }));
    view.onerror = bytes;
    view.src = url;
    release.push(() => {
      view.onerror = null;
      view.pause?.();
      view.removeAttribute('src');
      view.load?.();
      URL.revokeObjectURL(url);
    });
    frame.append(view);
  } else bytes();
  return frame;
}

const readerNames = {
  json: 'JSON',
  jsonl: 'JSON Lines',
  pdf: 'PDF',
  excel: 'Excel',
  zip: 'Belge',
  xml: 'XML',
};
function readTable(source, context) {
  if (source.file.size > READ_SIZE || source.converted) context.stage('Tablo okunuyor');
  return compute('open', { file: source.file, delimiter: source.delimiter }, context);
}

export function fileActions({ modal, load, replacing, retry }) {
  function details(file, info, { issue, choices, choice, initial, previous } = {}) {
    const release = [];
    const card = fileCard(file, info, release);
    const action = element('select');
    const archive = ['gzip', 'zip'].includes(info?.kind) && !!choices?.length;
    const multi = archive || choices?.length > 1;
    const groups = info?.kind === 'json';
    action.id = multi ? 'section-choice' : 'file-action';
    let other = action;
    const native = info && info.kind !== 'media' && info.kind !== 'binary';
    if (multi) {
      const group = element('optgroup');
      group.label = archive ? 'Arşiv içeriği' : groups ? 'Kayıt grupları' : 'Çalışma sayfaları';
      choices.forEach((name, i) => group.append(new Option(name, String(i))));
      other = element('optgroup');
      other.label = 'Diğer seçenekler';
      action.append(group, other);
      action.value = String(choice ?? 0);
    } else if (native && !isSimple(info)) action.append(new Option('Dosya içeriği', 'source'));
    other.append(new Option('Dosya bilgileri', 'inventory'));
    if (file.size) {
      other.append(new Option('Baytlar · HEX', 'hex'));
      if (info?.kind !== 'media') {
        other.append(new Option('Metin satırları', 'lines'));
        other.append(new Option('Ayrılmış değerler', 'table'));
      }
    }
    if (info?.kind === 'table' || info?.kind === 'lines') action.value = info.kind;
    const separator = element('select');
    separator.id = 'source-delimiter';
    const separatorLabel = element('label', 'Kaynak ayırıcı');
    separatorLabel.htmlFor = separator.id;
    for (const [title, value] of delimiters)
      if (value !== 'lines') separator.append(new Option(title, value));
    separator.value = info?.kind === 'table' ? info.delimiter : 'auto';
    const codec = element('select');
    codec.id = 'source-encoding';
    const codecLabel = element('label', 'Karakter kodlaması');
    codecLabel.htmlFor = codec.id;
    for (const [label, value] of [
      ['UTF-8', 'utf-8'],
      ['Türkçe · Windows-1254', 'windows-1254'],
      ['Batı Avrupa · Windows-1252', 'windows-1252'],
      ['UTF-16 LE', 'utf-16le'],
      ['UTF-16 BE', 'utf-16be'],
    ])
      codec.append(new Option(label, value));
    codec.value = info?.encoding ?? 'utf-8';
    const note = element('p');
    const actionTitle = element('label', 'Tabloda göster');
    actionTitle.htmlFor = action.id;
    const parts = [card];
    if (!choices?.length && !native) parts.push(previewFile(file, info, release));
    if (issue) {
      parts.push(element('p', issue));
      action.value = 'inventory';
    }
    if (previous) {
      action.value = previous.mode;
      separator.value = previous.delimiter;
      codec.value = previous.encoding;
    }
    const warning = element(
      'p',
      'Yeni tablo mevcut çalışmanın yerini alır. Özgün dosyada düzenlemeler ve maskeler yoktur.',
    );
    warning.className = 'tool-note';
    warning.hidden = !replacing();
    parts.push(actionTitle, action, separatorLabel, separator, codecLabel, codec, note, warning);
    const modeOf = () => (multi && /^\d+$/.test(action.value) ? 'source' : action.value);
    function state() {
      const mode = modeOf();
      const text = mode === 'lines' || mode === 'table';
      separatorLabel.hidden = separator.hidden = mode !== 'table';
      codecLabel.hidden = codec.hidden = !text;
      note.textContent = {
        inventory: 'Ad, uzantı, tür, boyut ve değiştirilme tarihi ayrı sütunlara aktarılır.',
        hex: 'Her satırda başlangıç konumu ve en fazla 128 bayt yer alır. Ham veriler maskelenmez.',
        table: 'Tırnaklar ve satır sonları CSV kurallarına göre okunur.',
        lines: 'Her metin satırı tek bir hücreye aktarılır.',
        source: archive
          ? info.kind === 'zip' && action.value === '0'
            ? 'Yalnızca dosya adları, boyutlar ve şifreleme durumu alınır.'
            : 'Seçtiğiniz içerik bu cihazda açılır. Açılmış dosya için yeterli boş alan gerekir.'
          : info?.kind === 'excel'
            ? 'Hücre değerleri alınır. Formüller ve makrolar çalıştırılmaz.'
            : 'Seçilen içerik bu cihazda işlenir.',
      }[mode];
    }
    action.onchange = state;
    state();
    const title =
      initial && multi
        ? archive
          ? 'Arşiv içeriği'
          : groups
            ? 'Kayıt grubu seçin'
            : 'Çalışma sayfası seçin'
        : 'Kaynak dosya';
    modal(title, parts, 'Tabloyu aç', async () => {
      const mode = modeOf();
      const selected = mode === 'source' && multi ? Number(action.value) : choice;
      const previous = { mode: action.value, delimiter: separator.value, encoding: codec.value };
      const model = await task(
        'Dosya açılıyor',
        mode !== 'inventory' && file.size > READ_SIZE,
        async (context) => {
          if (mode === 'inventory') return compute('open', { data: inventory([file]) }, context);
          if (mode === 'hex') return readTable({ file: hexSource(file), delimiter: ',' }, context);
          if (mode === 'table' || mode === 'lines') {
            const decoded = await convertText(file, codec.value, context);
            return readTable(
              { file: decoded, delimiter: mode === 'lines' ? 'lines' : separator.value },
              context,
            );
          }
          if (!isSimple(info)) context.stage('İçerik okunuyor');
          const source = await prepareSource(file, context, info, selected);
          if (!source.file) throw new Error(source.issue || 'Bu bölüm okunamadı.');
          return readTable(source, context);
        },
      );
      load(model, file.name, false, reopenFile(file, info, { choices, choice: selected, previous }), file);
    });
    $('#modal').addEventListener(
      'close',
      () => {
        for (const free of release) free();
      },
      { once: true },
    );
  }

  // Bind only the original file and its available choices. Do not retain a
  // dismissed dialog or a converted intermediate after switching sources.
  const reopenFile = (file, info, opts) => () => details(file, info, opts);
  return async function openFile(file) {
    if (!file || working()) return;
    let info, source;
    try {
      const model = await task('Dosya açılıyor', file.size > READ_SIZE, async (context) => {
        info = await inspectFile(file, context.signal);
        if (!isSimple(info) && info.kind !== 'gzip')
          context.stage((readerNames[info.kind] || 'Dosya') + ' okunuyor');
        source = await prepareSource(file, context, info);
        info = source.info;
        if (source.file) return readTable(source, context);
      });
      const options = { issue: source.issue, choices: source.choices, choice: source.choice };
      if (!model) return details(file, info, { ...options, initial: true });
      const install = () => load(model, file.name, false, reopenFile(file, info, options), file);
      if (replacing()) {
        modal(
          'Dosyayı aç',
          [
            element(
              'p',
              file.name + ' geçerli tablonun yerini alacak. Kaydedilmemiş düzenlemeler silinecek.',
            ),
          ],
          'Dosyayı aç',
          install,
        );
      } else install();
    } catch (error) {
      if (error.name === 'AbortError') return;
      if (info?.kind === 'table') {
        // The retry may use corrected text or a transcoded copy. Keep the
        // original bytes available without replacing the repaired table.
        return retry(source?.file ?? file, error, {
          more: () => details(file, info, { issue: error.message }),
          install(model, separator) {
            const previous = {
              mode: separator === 'lines' ? 'lines' : 'table',
              delimiter: separator === 'lines' ? 'auto' : separator,
              encoding: info.encoding,
            };
            load(model, file.name, false, reopenFile(file, info, { previous }), file);
          },
        });
      }
      details(file, info, { issue: error.message });
    }
  };
}
