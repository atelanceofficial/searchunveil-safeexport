import { enableSheetDrag, motionEnabled, signalExport, signalImport } from './scene.js';
import { formatCsv, formatCsvLines, needsFormulaGuard } from '../dist/format.js';
import { renderCsv, selectCsv } from './viewer.js';
import { decodeFile, MAX_BYTES, parseTable } from './import.js';
import { project } from './projection.js';
import { sample } from './sample.js';

const $ = (selector) => document.querySelector(selector);
function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function icon(name, source = false) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS(svg.namespaceURI, 'use');
  const sprite =
    typeof OFFLINE !== 'undefined' && OFFLINE ? '' : `./assets/${source ? 'sources' : 'icons'}.svg`;
  use.setAttribute('href', (sprite ? sprite + '#' : '#icon-') + name);
  svg.setAttribute('aria-hidden', 'true');
  if (!source) {
    for (const [attr, value] of Object.entries({
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '1.85',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    }))
      svg.setAttribute(attr, value);
  }
  svg.append(use);
  return svg;
}
document.querySelectorAll('[data-icon]').forEach((node) => node.replaceWith(icon(node.dataset.icon)));

function setIcon(button, name, label) {
  button.replaceChildren(icon(name));
  button.title = label;
  button.setAttribute('aria-label', label);
}

let timer;
function notify(message) {
  const toast = $('#toast');
  const surface = sheet.open ? sheet : document.body;
  if (toast.parentNode !== surface) surface.append(toast);
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(timer);
  timer = setTimeout(() => toast.classList.remove('show'), 3200);
}

function confirmExport(button, message) {
  signalExport();
  notify(message);
  const original = button.querySelector('svg');
  if (original.classList.contains('success')) return;
  const mark = icon('check');
  mark.classList.add('success');
  original.replaceWith(mark);
  setTimeout(() => mark.replaceWith(original), 1800);
}

const dialog = $('#modal');
const sheet = $('#sheet');
const content = $('#content');
const compact = matchMedia('(max-width: 920px)');
const settings = $('.settings');
const actions = $('.export');
const preview = $('#preview');
const modes = $('#views');
const csvView = $('#csv-view');
const output = $('#csv-view pre');
const review = $('.review');
const scroller = $('.scroll');
const step = $('#step');
const frame = scroller.parentNode;
enableSheetDrag(sheet);

// Keep one copy of every input, including the current filename and delimiter,
// when moving between the side panel and the phone's bottom sheet.
function layout() {
  if (compact.matches) {
    sheet.append(settings);
    review.append(modes, $('#report'));
    if (!sheet.open) $('.dock').append(actions);
  } else {
    if (sheet.open) sheet.close();
    $('.workspace').append(settings);
    $('#undo').before(modes);
    $('#raw').before($('#report'), actions);
  }
}
compact.addEventListener('change', layout);
layout();
$('#options').onclick = () => {
  $('#raw').before(actions);
  sheet.showModal();
  $('#dismiss').focus({ preventScroll: true });
};
$('#dismiss').onclick = () => sheet.close();
sheet.addEventListener('close', () => {
  if (sheet.contains($('#toast'))) $('#toast').classList.remove('show');
  if (compact.matches && !sheet.open) $('.dock').append(actions);
});
for (const panel of [sheet, dialog]) {
  panel.addEventListener('click', (event) => {
    if (event.target !== panel || (panel === dialog && !$('#cancel').hidden)) return;
    const rect = panel.getBoundingClientRect();
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    )
      panel.close();
  });
}

function updateEdges() {
  const more = scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 1;
  frame.classList.toggle('more-left', scroller.scrollLeft > 1);
  frame.classList.toggle('more-right', more);
  step.hidden = scroller.scrollWidth <= scroller.clientWidth + 1;
  if (!step.hidden) {
    const label = more ? 'Sağdaki sütunları göster' : 'İlk sütuna dön';
    if (step.title !== label) setIcon(step, more ? 'arrow-right' : 'arrow-left', label);
  }
}
// Keep this control outside the scrollable table so that focusing it never
// scrolls back to column one before the requested direction is known.
step.onclick = () => {
  const width = scroller.clientWidth - step.offsetWidth;
  const forward = frame.classList.contains('more-right');
  scroller.scrollTo({
    left: forward ? scroller.scrollLeft + width : 0,
    behavior: motionEnabled() ? 'smooth' : 'instant',
  });
};
scroller.addEventListener('scroll', updateEdges, { passive: true });
const sizes = new ResizeObserver(updateEdges);
sizes.observe(scroller);
sizes.observe($('table'));
function modal(title, children, action = 'Tamam', submit) {
  $('#dialog-title').textContent = title;
  content.replaceChildren(...children);
  content.scrollTop = 0;
  $('#error').hidden = true;
  $('#error').textContent = '';
  $('#confirm').textContent = action;
  $('#cancel').hidden = !submit;
  $('#form').onsubmit = (event) => {
    event.preventDefault();
    try {
      if (submit?.() !== false) dialog.close();
    } catch (error) {
      $('#error').textContent = error.message;
      $('#error').hidden = false;
    }
  };
  if (!dialog.open) dialog.showModal();
  content.querySelector('textarea:not([readonly])')?.focus();
}
$('#close').onclick = $('#cancel').onclick = () => dialog.close();
dialog.addEventListener('close', () => {
  if (dialog.open) return;
  content.replaceChildren();
  $('#form').onsubmit = null;
  $('#error').textContent = '';
});

function sizePreview() {
  scroller.style.removeProperty('--row');
  const style = getComputedStyle(document.documentElement);
  if (!compact.matches) return Number(style.getPropertyValue('--page-size'));
  // Account for wrapped copy, the fixed dock and the phone's safe areas.
  // Scroll short screens instead of shrinking touch targets below three rows.
  const row = parseFloat(style.getPropertyValue('--row'));
  const head = parseFloat(style.getPropertyValue('--head'));
  const foot = parseFloat(style.getPropertyValue('--foot'));
  const height = innerHeight - $('.workspace').offsetTop - $('.dock').offsetHeight - 16;
  preview.style.setProperty('--preview-height', Math.max(300, height) + 'px');
  const room = height - $('.toolbar').offsetHeight - review.offsetHeight - head - foot;
  const count = Math.max(3, Math.min(7, Math.floor(room / row)));
  // Use a partial row's worth of spare space for more generous touch targets.
  if (room > count * row && room < (count + 1) * row)
    scroller.style.setProperty('--row', Math.floor(room / count) + 'px');
  return count;
}

let pageSize = sizePreview();
function fitPreview() {
  if (document.body.classList.contains('expanded')) return;
  const size = sizePreview();
  if (pageSize === size) return;
  const start = page * pageSize;
  pageSize = size;
  renderPage(Math.floor(start / size));
}
compact.addEventListener('change', fitPreview);
window.addEventListener('resize', fitPreview);
document.fonts.ready.then(fitPreview);
const number = (value) => value.toLocaleString('tr-TR');
const brands = new Set(sample.slice(1).map((row) => row[0]));
const query = $('#query');
let source, rows, indices, columns, masked, unique, hasHeaders, isExample, baseName, history;
let csv, headerLength, blob, protectedRows, protectedCount, results, page, onlyProtected;
let searchCache, searchTimer, inputBytes;
let numeric;
const sizeOf = (value) => new TextEncoder().encode(value).length;

function load(data, name, example = false, bytes = 0) {
  inputBytes = bytes;
  if (document.body.classList.contains('expanded')) $('#expand').click();
  if (!csvView.hidden) switchView(false);
  source = data;
  frame.classList.toggle('long-index', source.length > 999);
  masked = new Set();
  unique = false;
  columns = source[0].map((_, i) => i);
  hasHeaders = source.length > 1;
  isExample = example;
  history = [];
  baseName = name.replace(/\.(csv|tsv|txt)$/i, '').slice(0, 110) || 'veri';
  $('#sample').hidden = !example;
  $('#source').textContent = name;
  $('#source').title = name;
  $('#source-format').textContent = name.split('.').pop().toUpperCase();
  resetOptions();
  clearFilters();
  updateOutput();
  scroller.scrollLeft = 0;
  if (!example) signalImport();
}

function resetOptions() {
  $('#name').value = baseName + '-guvenli';
  $('#bom').checked = true;
  $('#separator input').checked = true;
}

function updateOutput() {
  ({
    data: rows,
    indices,
    protectedRows,
    protectedCount,
  } = project(source, { columns, masked, hasHeaders, unique }));
  numeric = columns.map((_, j) =>
    rows.every((row, i) => (hasHeaders && !i) || !row[j] || /^%?\d[\d.,]*%?$/.test(row[j])),
  );
  $('table').style.setProperty('--fields', columns.length);
  const removed = source.length - rows.length;
  const details = [];
  if (masked.size) details.push(masked.size + ' sütun maskelendi');
  if (removed) details.push(number(removed) + ' tekrar çıkarıldı');
  if (columns.length !== source[0].length) details.push(source[0].length - columns.length + ' sütun hariç');
  $('#changes').textContent = details.join(' · ');
  $('#changes').hidden = !details.length;
  searchCache = [];
  serialize();
  $('#summary').textContent = protectedCount
    ? number(protectedCount) + ' hücre korundu'
    : 'Riskli ön ek bulunamadı';
  drawProtectionMap();
  $('#undo').hidden = !history.length;
  if (!protectedCount || (hasHeaders && protectedRows.size === 1 && protectedRows.has(0)))
    onlyProtected = false;
  filterRows();
}

function serialize() {
  const separator = $('#separator :checked').value;
  const lines = Array.from(
    formatCsvLines(rows, {
      delimiter: separator === 'tab' ? '\t' : separator,
      byteOrderMark: $('#bom').checked,
    }),
  );
  headerLength = hasHeaders ? lines[0].length : 0;
  csv = lines.join('');
  blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  if (!csvView.hidden) renderCsv(output, csv, headerLength);
  const unit = blob.size < 1024 ? 0 : blob.size < 1024 ** 2 ? 1 : 2;
  const size = number(Math.ceil((blob.size / 1024 ** unit) * 10) / 10) + ' ' + ['B', 'KB', 'MB'][unit];
  const count = rows.length - Number(hasHeaders);
  const details = [`${number(count)} satır`, `${columns.length} sütun`, size];
  $('#stats').replaceChildren(...details.map((value, i) => element('span', i ? '•  ' + value : value)));
  $('#stats').title = details.join(' • ');
}

// Every segment covers the same slice of the exported records, including the header.
function drawProtectionMap() {
  const count = Math.min(48, rows.length);
  const slices = Array.from({ length: count }, () => element('i'));
  for (const i of protectedRows) {
    slices[Math.floor((i * count) / rows.length)].className = 'protected';
  }
  $('#protection-map').replaceChildren(...slices);
  $('#report').title = protectedCount
    ? 'Turuncu işaretler korunan hücrelerin çıktıdaki konumunu gösterir. Raporu aç'
    : 'Formül koruması hakkında bilgi al';
}

function updateExpandLabel() {
  const expanded = document.body.classList.contains('expanded');
  const label = (csvView.hidden ? 'Tabloyu' : 'CSV’yi') + (expanded ? ' küçült' : ' genişlet');
  setIcon($('#expand'), expanded ? 'minimize-2' : 'maximize-2', label);
  $('#expand').setAttribute('aria-expanded', String(expanded));
}

function switchView(showCsv) {
  if (showCsv === !csvView.hidden) return;
  preview.classList.toggle('is-csv', showCsv);
  csvView.hidden = !showCsv;
  $('#table-mode').setAttribute('aria-pressed', String(!showCsv));
  $('#csv-mode').setAttribute('aria-pressed', String(showCsv));
  updateExpandLabel();
  if (showCsv) renderCsv(output, csv, headerLength);
  else output.replaceChildren();
  $('#find').setAttribute('aria-expanded', String(!showCsv && !query.hidden));
  if (showCsv) output.scrollTop = output.scrollLeft = 0;
  if (motionEnabled()) {
    const target = showCsv ? csvView : frame;
    target.animate(
      [
        { opacity: 0.45, translate: '0 5px' },
        { opacity: 1, translate: '0 0' },
      ],
      { duration: 250, easing: 'cubic-bezier(.22,.8,.28,1)' },
    );
  }
}
$('#table-mode').onclick = () => switchView(false);
$('#csv-mode').onclick = () => switchView(true);
$('#select-csv').onclick = () => selectCsv(output);
$('#wrap-csv').onclick = () => {
  const wrap = output.classList.toggle('wrap-lines');
  $('#wrap-csv').setAttribute('aria-pressed', String(wrap));
};

function clearFilters() {
  onlyProtected = false;
  query.value = '';
  query.hidden = true;
  page = 0;
}

function filterRows() {
  clearTimeout(searchTimer);
  const needle = query.value.toLocaleLowerCase('tr');
  results = [];
  for (let i = Number(hasHeaders); i < rows.length; i++) {
    if (onlyProtected && !protectedRows.has(i)) continue;
    if (needle) {
      // NUL is rejected at import/edit, so a query cannot span two cells.
      searchCache[i] ??= rows[i].join('\0').toLocaleLowerCase('tr');
      if (!searchCache[i].includes(needle)) continue;
    }
    results.push(i);
  }
  $('#find').setAttribute('aria-expanded', String(csvView.hidden && !query.hidden));
  $('#guardFilter').hidden = !onlyProtected;
  $('#filters').hidden = !onlyProtected && query.hidden;
  renderPage(page);
}

function tableRow(i, header = false) {
  const tr = element('tr');
  const tag = header ? 'th' : 'td';
  tr.append(element(tag, header ? '#' : indices[i] + 1 - Number(hasHeaders)));
  for (const [j, column] of columns.entries()) {
    const cell = element(tag);
    if (numeric[j]) cell.classList.add('numeric');
    const value = rows[i]?.[j] ?? 'Sütun ' + (j + 1);
    const button = element('button');
    button.title = value.slice(0, 500);
    if (isExample && !header && column === 0 && brands.has(value)) button.append(icon(value, true));
    const text = element('span', value.slice(0, 500) || (header ? 'Sütun ' + (j + 1) : ''));
    if (needsFormulaGuard(value)) {
      const badge = element('span');
      badge.className = 'guarded';
      badge.append(icon('shield-check'), text);
      button.append(badge);
      button.title = 'Korunan hücre · ' + button.title;
    } else button.append(text);
    if (masked.has(column) && !header) {
      button.replaceChildren(icon('lock-keyhole'), text);
      button.disabled = true;
      button.title = 'Bu sütun maskelendi';
      cell.append(button);
    } else if (i >= 0) {
      button.onclick = () => edit(indices[i], column);
      button.setAttribute('aria-label', (button.title || 'Boş hücre') + ' düzenle');
      cell.append(button);
    } else {
      cell.append(text);
      cell.classList.add('generated');
    }
    tr.append(cell);
  }
  return tr;
}

function renderPage(index) {
  const total = Math.ceil(results.length / pageSize);
  page = Math.max(0, Math.min(index, total - 1));
  const start = page * pageSize;
  const visible = results.slice(start, start + pageSize);
  $('thead').replaceChildren(tableRow(hasHeaders ? 0 : -1, true));
  $('tbody').replaceChildren(...visible.map((i) => tableRow(i)));
  $('#empty').hidden = !!results.length;
  $('#range').textContent = results.length
    ? `${number(start + 1)}–${number(start + visible.length)} / ${number(results.length)} satır`
    : '0 satır';
  $('#prev').disabled = page === 0;
  $('#next').disabled = page >= total - 1;
  const pages = $('#pages');
  pages.classList.toggle('many', total >= 100);
  pages.replaceChildren();
  $('#range').disabled = total <= 1;
  const first = Math.max(0, Math.min(total - 3, page - 1));
  for (let p = first; p < Math.min(total, first + 3); p++) {
    const button = element('button', p + 1);
    if (p === page) button.setAttribute('aria-current', 'page');
    button.onclick = () => turnPage(p);
    pages.append(button);
  }
  scroller.scrollTop = 0;
  updateEdges();
  if (onlyProtected) {
    const guarded = $('tbody .guarded');
    if (guarded) {
      const rect = guarded.getBoundingClientRect();
      const bounds = scroller.getBoundingClientRect();
      if (rect.right > bounds.right || rect.left < bounds.left + $('th').offsetWidth)
        scroller.scrollLeft += rect.left + rect.width / 2 - bounds.left - bounds.width / 2;
    }
  }
}

function edit(i, j) {
  const label = i === 0 && hasHeaders ? 'Başlık' : i + 1 - Number(hasHeaders) + '. satır';
  const area = element('textarea');
  area.value = source[i][j];
  area.setAttribute('aria-label', 'Hücre değeri');
  const note = element('p');
  const explain = () => {
    note.textContent = needsFormulaGuard(area.value)
      ? "Bu değer formül gibi yorumlanabilir. CSV’ye yazılırken başına kesme işareti (') eklenir."
      : 'Yalnızca bu oturumdaki veri değişir. Kaynak dosya aynı kalır.';
  };
  explain();
  area.oninput = explain;
  const original = area.value;
  modal(`${label} · ${j + 1}. sütun`, [area, note], 'Kaydet', () => {
    if (area.value === original) return;
    const delta = sizeOf(area.value) - sizeOf(source[i][j]);
    if (area.value.includes('\0') || inputBytes + delta > MAX_BYTES) {
      throw new Error('Geçersiz karakter veya 5 MB sınırı aşıldı.');
    }
    history.push({ i, j, value: source[i][j], delta });
    inputBytes += delta;
    if (history.length > 30) history.shift();
    source[i][j] = area.value;
    updateOutput();
    notify('Hücre güncellendi.');
  });
}

$('#undo').onclick = () => {
  const { i, j, value, delta } = history.pop();
  inputBytes -= delta;
  source[i][j] = value;
  updateOutput();
  notify('Son hücre düzenlemesi geri alındı.');
};

$('#changes').onclick = () => $('#columns').click();
$('#columns').onclick = () => {
  function check(value, label) {
    const box = element('input');
    box.type = 'checkbox';
    box.checked = value;
    const wrapper = element('label');
    wrapper.append(box, element('span', label));
    return { box, wrapper };
  }
  const header = check(hasHeaders, 'İlk satırı başlık olarak göster');
  const dedup = check(unique, 'Çıktıda aynı olan satırların yalnızca ilkini tut');
  const list = element('div');
  list.className = 'choices';
  const choices = source[0].map((_, i) => {
    const keep = check(columns.includes(i), '');
    const hide = check(masked.has(i), 'Maskele');
    const entry = element('div');
    entry.append(keep.wrapper, hide.wrapper);
    list.append(entry);
    keep.box.onchange = () => (hide.box.disabled = !keep.box.checked);
    keep.box.onchange();
    return { keep, hide };
  });
  const toggle = element('button', 'Tümünü seç / kaldır');
  toggle.type = 'button';
  toggle.onclick = () => {
    const state = !choices.every(({ keep }) => keep.box.checked);
    choices.forEach(({ keep }) => {
      keep.box.checked = state;
      keep.box.onchange();
    });
  };
  header.box.onchange = () =>
    choices.forEach(({ keep, hide }, i) => {
      const label = header.box.checked && source[0][i] ? source[0][i].slice(0, 100) : 'Sütun ' + (i + 1);
      keep.wrapper.lastChild.textContent = label;
      hide.box.setAttribute('aria-label', label + ' maskele');
    });
  header.box.onchange();
  modal(
    'Sütunları yönet',
    [
      element(
        'p',
        'Seçili sütunlar dışa aktarılır. Maskelenen sütunlardaki dolu hücreler [GİZLİ] olur. Başlıklar olduğu gibi kalır.',
      ),
      header.wrapper,
      dedup.wrapper,
      toggle,
      list,
    ],
    'Uygula',
    () => {
      const selected = choices.flatMap(({ keep }, i) => (keep.box.checked ? [i] : []));
      if (!selected.length) throw new Error('En az bir sütun seçin.');
      columns = selected;
      masked = new Set(columns.filter((i) => choices[i].hide.box.checked));
      hasHeaders = header.box.checked;
      unique = dedup.box.checked;
      clearFilters();
      updateOutput();
    },
  );
};

$('#report').onclick = () => {
  const items = [
    element(
      'p',
      'Formüle benzeyen değerlerin başına CSV’de kesme işareti eklenir. Tabloda özgün değerler kalır.',
    ),
  ];
  if (protectedCount) {
    const list = element('div');
    list.className = 'guard-list';
    items.push(element('h3', `${number(protectedCount)} hücre korundu`), list);
    let shown = 0;
    for (const i of protectedRows) {
      for (const j of rows[i].keys()) {
        if (!needsFormulaGuard(rows[i][j])) continue;
        const row = hasHeaders && i === 0 ? 'Başlık' : indices[i] + 1 - Number(hasHeaders) + '. satır';
        const field = hasHeaders && rows[0][j] ? rows[0][j].slice(0, 50) : columns[j] + 1 + '. sütun';
        const target = element('button');
        target.type = 'button';
        const location = `${row} · ${field}`;
        target.setAttribute('aria-label', location + ' hücresini düzenle');
        const value = rows[i][j];
        const preview = element('code', "'" + value.slice(0, 90) + (value.length > 90 ? '…' : ''));
        target.append(element('span', location), preview, icon('pencil'));
        target.onclick = () => edit(indices[i], columns[j]);
        list.append(target);
        if (++shown === 5) break;
      }
      if (shown === 5) break;
    }
    if (shown < protectedCount)
      items.push(element('p', '+' + number(protectedCount - shown) + ' hücre daha'));
  } else items.push(element('h3', 'Riskli ön ek bulunamadı.'));
  items.push(
    element(
      'p',
      'Bu önlem tüm riskleri ortadan kaldırmaz. Güvenmediğiniz dosyaları içe aktarırken sütun türü olarak metin seçin.',
    ),
  );
  if (protectedRows.size > Number(hasHeaders && protectedRows.has(0))) {
    modal('Formül koruması', items, 'Korunan satırları göster', () => {
      if (!csvView.hidden) switchView(false);
      clearFilters();
      onlyProtected = true;
      filterRows();
    });
  } else modal('Formül koruması', items);
};

function showSearch() {
  if (!csvView.hidden) switchView(false);
  query.hidden = false;
  filterRows();
  query.focus();
  query.select();
}
$('#find').onclick = () => {
  if (!csvView.hidden || query.hidden) return showSearch();
  query.hidden = true;
  query.value = '';
  page = 0;
  filterRows();
};
query.oninput = () => {
  page = 0;
  clearTimeout(searchTimer);
  if (rows.length > 5000) searchTimer = setTimeout(filterRows, 150);
  else filterRows();
};
$('#clear').onclick = $('#guardFilter').onclick = () => {
  if (onlyProtected) scroller.scrollLeft = 0;
  clearFilters();
  filterRows();
};
$('#range').onclick = () => {
  const input = element('input');
  input.type = 'number';
  input.min = 1;
  input.max = Math.ceil(results.length / pageSize);
  input.required = true;
  input.value = page + 1;
  input.setAttribute('aria-label', 'Sayfa numarası');
  modal('Sayfaya git', [element('p', `1 ile ${input.max} arasında bir sayfa seçin.`), input], 'Git', () =>
    turnPage(input.valueAsNumber - 1),
  );
  input.focus();
  input.select();
};
function turnPage(next) {
  if (next === page) return;
  const direction = Math.sign(next - page);
  const usingNumbers = $('#pages').contains(document.activeElement);
  renderPage(next);
  if (usingNumbers) $('#pages [aria-current]')?.focus({ preventScroll: true });
  if (motionEnabled()) {
    $('tbody').animate(
      [
        { opacity: 0.5, transform: `translateY(${direction * 6}px)` },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 230, easing: 'cubic-bezier(.22,.8,.28,1)' },
    );
  }
}
$('#prev').onclick = () => turnPage(page - 1);
$('#next').onclick = () => turnPage(page + 1);
$('#expand').onclick = () => {
  const on = document.body.classList.toggle('expanded');
  const position = page * pageSize;
  if (on) scroller.style.removeProperty('--row');
  pageSize = on ? 50 : sizePreview();
  renderPage(Math.floor(position / pageSize));
  updateExpandLabel();
  for (const other of document.querySelectorAll('header,#hero,.settings,.dock,footer')) other.inert = on;
};
document.addEventListener('keydown', (event) => {
  if (dialog.open || sheet.open || event.defaultPrevented || event.isComposing) return;
  if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !isEditing(event)) {
    event.preventDefault();
    showSearch();
  }
  if (event.key === 'Escape') {
    if (csvView.hidden && !$('#filters').hidden) $('#clear').click();
    else if (document.body.classList.contains('expanded')) $('#expand').click();
  }
});

$('#separator').onchange = $('#bom').onchange = serialize;
$('#reset').onclick = () => {
  resetOptions();
  serialize();
  notify('Dosya adı, ayırıcı ve BOM sıfırlandı.');
};
$('#bomInfo').onclick = (event) => {
  event.preventDefault();
  modal('UTF-8 BOM nedir?', [
    element(
      'p',
      'Dosyanın başına eklenen bu işaret, Excel’in Türkçe karakterleri tanımasına yardımcı olur. Başka bir yazılım işaretsiz UTF-8 bekliyorsa kapatın.',
    ),
  ]);
};

function rawPreview(title = 'CSV önizleme') {
  const area = element('pre');
  area.tabIndex = 0;
  area.className = 'csv-data';
  area.setAttribute('role', 'region');
  area.setAttribute('aria-label', 'CSV içeriği');
  renderCsv(area, csv, headerLength);
  const select = element('button', 'Tümünü seç');
  select.type = 'button';
  select.onclick = () => selectCsv(area);
  modal(title, [
    element('p', 'Seçili sütunlardaki tüm satırlar dahil edilir. Arama ve sayfalama çıktıyı değiştirmez.'),
    area,
    select,
  ]);
}
$('#raw').onclick = () => rawPreview();
$('#copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(csv);
    confirmExport($('#copy'), 'CSV panoya kopyalandı.');
  } catch {
    rawPreview('Panoya erişilemedi. Elle kopyalayın.');
  }
};
$('#download').onclick = () => {
  const filename = $('#name')
    .value.trim()
    .replace(/\.csv$/i, '')
    .replace(/[<>:"/\\|?*\p{Cc}\p{Cf}]/gu, '_')
    .replace(/[. ]+$/, '');
  if (!filename) {
    if (compact.matches && !sheet.open) $('#options').click();
    $('#name').focus();
    notify('Bir dosya adı girin.');
    return;
  }
  const link = element('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename + '.csv';
  link.click();
  if (sheet.open) sheet.close();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  confirmExport(
    $('#download'),
    link.download.length <= 32 ? link.download + ' indiriliyor.' : 'CSV indirmesi başlatıldı.',
  );
};

function importDialog(text = '', name = 'veri.csv', issue = '') {
  const input = element('textarea');
  input.value = text;
  input.placeholder = 'Excel, Sheets veya CSV verilerinizi buraya yapıştırın…';
  input.setAttribute('aria-label', 'Kaynak veri');
  const select = element('select');
  select.setAttribute('aria-label', 'Kaynak ayırıcı');
  for (const [label, value] of [
    ['Otomatik algıla', 'auto'],
    ['Virgül', ','],
    ['Noktalı virgül', ';'],
    ['Sekme', '\t'],
  ]) {
    select.append(new Option(label, value));
  }
  modal(
    text ? 'Kaynak veriyi kontrol edin' : 'Veri yapıştır',
    [
      element('p', 'Yeni veri, açık tablonun yerini alır. En fazla 5 MB.'),
      input,
      element('p', 'Kaynak ayırıcı'),
      select,
    ],
    'Tabloyu aç',
    () => load(parseTable(input.value, select.value), name, false, sizeOf(input.value)),
  );
  if (issue) {
    $('#error').hidden = false;
    $('#error').textContent = issue;
  }
}
function isEditing(event) {
  return event.target.closest?.('input, textarea, select, [contenteditable]');
}
// Only use text passed with a user-initiated paste. Let editable fields
// handle their own clipboard content and confirm before replacing any data.
document.addEventListener('paste', (event) => {
  if (dialog.open || sheet.open || event.defaultPrevented || isEditing(event)) return;
  const value = event.clipboardData?.getData('text/plain');
  if (!value) return;
  event.preventDefault();
  if (value.length > MAX_BYTES || sizeOf(value) > MAX_BYTES)
    return importDialog('', 'veri.csv', 'En fazla 5 MB veri açılabilir.');
  importDialog(value);
});
if (/Mac|iPhone|iPad/.test(navigator.platform)) $('#paste kbd').textContent = '⌘ V';
$('#paste').onclick = () => importDialog();
$('#open').onclick = () => $('#file').click();
async function openFile(file) {
  if (!file) return;
  try {
    if (file.size > MAX_BYTES) throw new Error('En fazla 5 MB veri açılabilir.');
    if (!/\.(csv|txt|tsv)$/i.test(file.name)) throw new Error('CSV, TSV veya TXT dosyası seçin.');
    const text = decodeFile(await file.arrayBuffer());
    if (!text.trim() || text.includes('\0')) throw new Error('UTF-8 biçiminde dolu bir metin dosyası seçin.');
    let data;
    try {
      data = parseTable(text, /\.tsv$/i.test(file.name) ? '\t' : 'auto');
    } catch (error) {
      return importDialog(text, file.name, error.message);
    }
    if (!isExample || history.length) {
      modal(
        'Dosyayı aç',
        [element('p', file.name + ' geçerli tablonun yerini alacak. Kaydedilmemiş düzenlemeler silinecek.')],
        'Dosyayı aç',
        () => load(data, file.name, false, file.size),
      );
    } else load(data, file.name, false, file.size);
  } catch (error) {
    modal('Dosya açılamadı', [element('p', error.message)]);
  }
}
$('#file').onchange = (event) => {
  openFile(event.target.files[0]);
  event.target.value = '';
};
document.addEventListener('dragover', (event) => {
  if (event.dataTransfer.types.includes('Files')) {
    event.preventDefault();
    if (!dialog.open && !sheet.open) $('#drop').hidden = false;
  }
});
document.addEventListener('dragleave', (event) => {
  if (!event.relatedTarget) $('#drop').hidden = true;
});
document.addEventListener('drop', (event) => {
  event.preventDefault();
  $('#drop').hidden = true;
  if (dialog.open || sheet.open) return;
  if (event.dataTransfer.files.length !== 1) return notify('Tek bir dosya bırakın.');
  openFile(event.dataTransfer.files[0]);
});
$('#restore').onclick = () =>
  modal(
    'Örnek veriyi yükle',
    [element('p', 'Açık tablonun ve düzenlemelerinizin yerine örnek trafik raporu yüklenecek.')],
    'Yükle',
    loadExample,
  );
$('#help').onclick = () =>
  modal('SafeExport kılavuzu', [
    element('h3', '1. Verinizi açın'),
    element(
      'p',
      '5 MB’a kadar UTF-8 CSV, TSV veya TXT dosyası bırakın ya da bir tablodan kopyaladığınız verileri yapıştırın. Tüm satırlar aynı sayıda sütun içermeli.',
    ),
    element('h3', '2. İnceleyin ve düzenleyin'),
    element(
      'p',
      'Düzenlemek için bir hücreye dokunun. Sütun simgesinden sütunları maskeleyin veya yinelenen satırları kaldırın. Başlık seçimini kontrol edin. Maske başlıklara uygulanmaz. Kalkanlı hücrelerin başına çıktıda kesme işareti eklenir.',
    ),
    element('h3', '3. Çıktıyı kontrol edin'),
    element(
      'p',
      'Büyüteçle veya / tuşuyla tabloda arama yapın. Arama yalnızca görünümü filtreler. CSV sekmesinde tüm çıktıyı inceleyin. Excel sütunları ayırmıyorsa noktalı virgülü deneyin.',
    ),
    element(
      'p',
      'Veriler tarayıcınızda işlenir ve sayfayı kapattığınızda kaybolur. Formül koruması riski azaltır, tam güvence sağlamaz.',
    ),
  ]);
function toggleTheme() {
  const dark = document.documentElement.classList.toggle('dark');
  setIcon($('#theme'), dark ? 'sun' : 'moon', dark ? 'Açık temaya geç' : 'Koyu temaya geç');
}
$('#theme').onclick = () => {
  if (!document.startViewTransition || !motionEnabled()) {
    toggleTheme();
    return;
  }
  const { x, y, width, height } = $('#theme').getBoundingClientRect();
  document.documentElement.style.setProperty('--origin', `${x + width / 2}px ${y + height / 2}px`);
  document.startViewTransition(toggleTheme);
};
function loadExample() {
  load(structuredClone(sample), 'trafik-raporu.csv', true, sizeOf(formatCsv(sample)));
}
loadExample();
