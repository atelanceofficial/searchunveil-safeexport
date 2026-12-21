import { enableSheetDrag, motionEnabled, signalExport, signalImport } from './scene.js';
import { formatCsv, needsFormulaGuard } from '../dist/format.js';
import { renderCsv, selectCsv } from './viewer.js';
import { decodeFile, READ_SIZE } from './import.js';
import { compute, exportBlob, writeCsv } from './compute.js';
import {
  matchingTable,
  memorySection,
  originalCell,
  pendingReview,
  readPage,
  sections,
  sectionCsv,
  unsearched,
} from './table.js';
import { fileSize, task, working } from './tasks.js';
import { sample } from './sample.js';
import { delimiters } from './intake.js';
import { fileActions, setFileLabel } from './files.js';

import { $, check, element, icon, number, fieldName } from './ui.js';
import { matchingCells, sensitiveKinds, inspectionRows } from './inspection.js';
import { openInspection, openMerge, searchOptions } from './tools.js';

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
  } else if (sheet.contains(settings)) {
    if (sheet.open) sheet.close();
    $('.workspace').append(settings);
    $('#undo').before(modes);
    $('#saveDisk').before($('#report'), actions);
  }
}
compact.addEventListener('change', layout);
layout();
$('#options').onclick = () => {
  $('#saveDisk').before(actions);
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
  const { scrollLeft, clientWidth, scrollWidth } = scroller;
  const more = scrollLeft + clientWidth < scrollWidth - 1;
  frame.classList.toggle('more-left', scrollLeft > 1);
  frame.classList.toggle('more-right', more);
  step.hidden = scrollWidth <= clientWidth + 1;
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
// Row rendering already updates the scroll controls. Observing both the
// table and its parent during an asynchronous repaint can re-enter layout.
window.addEventListener('resize', updateEdges);
function modal(title, children, action = 'Tamam', submit) {
  $('#dialog-title').textContent = title;
  content.replaceChildren(...children);
  content.scrollTop = 0;
  $('#error').hidden = true;
  $('#error').textContent = '';
  $('#confirm').textContent = action;
  $('#cancel').hidden = !submit;
  $('#confirm').disabled = false;
  $('#form').onsubmit = async (event) => {
    event.preventDefault();
    if (working()) return;
    $('#confirm').disabled = true;
    $('#error').hidden = true;
    try {
      if ((await submit?.()) !== false) dialog.close();
    } catch (error) {
      presentError(error);
    } finally {
      $('#confirm').disabled = false;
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
  const style = getComputedStyle(document.documentElement);
  if (!compact.matches) {
    scroller.style.removeProperty('--row');
    return Number(style.getPropertyValue('--page-size'));
  }
  // Account for wrapped copy, the fixed dock and the phone's safe areas.
  // Scroll short screens instead of shrinking touch targets below three rows.
  const row = parseFloat(style.getPropertyValue('--row'));
  const head = parseFloat(style.getPropertyValue('--head'));
  const foot = parseFloat(style.getPropertyValue('--foot'));
  const height = innerHeight - $('.workspace').offsetTop - $('.dock').offsetHeight - 16;
  const controls = [
    $('.toolbar'),
    review,
    $('.data-tools'),
    $('#column-nav'),
    $('#filters'),
    $('#scope'),
    $('#changes'),
  ];
  const room = height - controls.reduce((sum, el) => sum + el.offsetHeight, 0) - head - foot;
  const count = Math.max(3, Math.min(7, Math.floor(room / row)));
  // Read all geometry before changing any sizes, especially on first paint.
  preview.style.setProperty('--preview-height', Math.max(300, height) + 'px');
  // Use a partial row's worth of spare space for more generous touch targets.
  if (room > count * row && room < (count + 1) * row)
    scroller.style.setProperty('--row', Math.floor(room / count) + 'px');
  else scroller.style.removeProperty('--row');
  return count;
}

let pageSize;
function fitPreview() {
  if (!table || document.body.classList.contains('expanded')) return;
  const size = sizePreview();
  if (pageSize === size) return;
  const start = page * pageSize;
  pageSize = size;
  renderPage(Math.floor(start / size));
}
compact.addEventListener('change', fitPreview);
window.addEventListener('resize', fitPreview);
document.fonts.ready.then(() => {
  fitPreview();
  updateEdges();
});
// Changing the visible row count can also resize the table. Apply layout
// changes in the next frame, outside the current ResizeObserver delivery.
const controlSizes = new ResizeObserver(() => requestAnimationFrame(fitPreview));
for (const el of [$('#column-nav'), $('#filters'), $('#scope'), $('#changes')]) controlSizes.observe(el);
const brands = new Set(sample.slice(1).map((row) => row[0]));
const query = $('#query');
let table, columns, masked, unique, hasHeaders, isExample, baseName, history;
let originalFile;
let results, page, rowFilter, searchTimer, searchTask, searchScope;
let options,
  smallOutput,
  ranges,
  section = 0,
  reading;
let pageRequest = 0,
  columnStart = 0;
const columnWindow = 64;

function presentError(error) {
  if (error.name === 'AbortError') return;
  const errors = {
    NotReadableError:
      'Kaynak okunamıyor. Dosyanın taşınmadığından veya değiştirilmediğinden emin olup yeniden açın.',
    NotFoundError: 'Dosyaya erişilemiyor. Dosyanın konumunu kontrol edip yeniden seçin.',
  };
  const message = errors[error.name] || error.message || 'İşlem tamamlanamadı.';
  if (dialog.open) {
    $('#error').textContent = message;
    $('#error').hidden = false;
  } else modal('İşlem tamamlanamadı', [element('p', message)]);
}

function load(model, name, example = false, details, original) {
  if (document.body.classList.contains('expanded')) $('#expand').click();
  if (!csvView.hidden) switchView(false);
  const digits = String(model.length).length;
  frame.classList.toggle('long-index', digits > 3);
  // Use a shared pixel width since the index and its sticky shortcut have different fonts.
  if (digits > 5) frame.style.setProperty('--index', digits * 8 + 16 + 'px');
  else frame.style.removeProperty('--index');
  isExample = example;
  originalFile = original;
  history = [];
  baseName = name.replace(/\.[^./\\]+$/u, '').slice(0, 110) || 'veri';
  $('#sample').hidden = !example;
  $('#source').textContent = name;
  $('#source').title = name;
  setFileLabel($('#source-format'), name);
  $('#source-details').hidden = !details;
  $('#source-details').onclick = details ?? null;
  resetOptions();
  clearFilters();
  columnStart = 0;
  if (table) scroller.scrollLeft = 0;
  updateOutput(model);
  if (!example) signalImport();
}

function resetOptions() {
  $('#name').value = baseName + '-guvenli';
  $('#bom').checked = true;
  $('#separator input').checked = true;
}

function updateOutput(model) {
  table = model;
  ({ columns, masked, hasHeaders, unique } = table.options);
  const { personal, trim, dropEmpty } = table.options;
  const blanks = dropEmpty ? table.audit.blank : 0;
  const removed = table.length - table.count - blanks;
  const affected = matchingCells(table.audit, personal);
  const pending = table.pendingCount;
  const hit = $('#hit-count');
  hit.hidden = !pending;
  hit.textContent = pending > 99 ? '99+' : number(pending);
  $('#inspect').title = pending
    ? number(pending) + ' olası hassas hücreyi incele'
    : 'Hassas verileri bul ve tabloyu temizle';
  $('#inspect').setAttribute(
    'aria-label',
    pending ? 'Veri kontrolü, ' + $('#inspect').title : 'Veri kontrolü',
  );
  $('#inspect').classList.toggle('applied', !!(personal || trim || dropEmpty || unique));
  const details = [];
  if (table.sources) details.push(number(table.sources.length) + ' dosya birleştirildi');
  if (masked.size) details.push(number(masked.size) + ' sütun maskelendi');
  if (personal) details.push(affected ? number(affected) + ' hücre maskelendi' : 'Hassas veri maskesi açık');
  if (trim) details.push('Kenar boşlukları kırpıldı');
  if (dropEmpty) details.push(number(blanks) + ' boş satır çıkarıldı');
  if (unique) details.push(number(removed) + ' tekrar çıkarıldı');
  if (columns.length !== table.width) details.push(number(table.width - columns.length) + ' sütun hariç');
  $('#changes').textContent = details.join(' · ');
  $('#changes').hidden = !details.length;
  // Never leave stale cells in the DOM while reading newly masked data.
  $('thead').replaceChildren();
  $('tbody').replaceChildren();
  section = 0;
  serialize();
  $('#summary').textContent = table.protectedCount
    ? number(table.protectedCount) + ' hücre korundu'
    : 'Riskli ön ek bulunamadı';
  $('#protection-map').replaceChildren(
    ...table.map.map((guarded) => {
      const marker = element('i');
      if (guarded) marker.className = 'protected';
      return marker;
    }),
  );
  $('#report').title = table.protectedCount
    ? 'Turuncu işaretler korunan hücrelerin çıktıdaki konumunu gösterir. Raporu aç'
    : 'Formül koruması hakkında bilgi al';
  $('#undo').hidden = !history.length;
  $('#saveDisk').hidden = !!table.memory || typeof window.showSaveFilePicker !== 'function';
  pageSize ??= sizePreview();
  // Editing the last match should leave an empty scope. Automatically
  // clearing the filter could add unrelated rows to a filtered export.
  filterRows();
}

function serialize() {
  const separator = $('#separator :checked').value;
  options = { delimiter: separator === 'tab' ? '\t' : separator, byteOrderMark: $('#bom').checked };
  smallOutput = table.memory ? memorySection(table, options) : null;
  ranges = sections(table);
  if (!csvView.hidden) showSection(section);
  const bytes = originalFile?.size ?? table.file?.size ?? new Blob([smallOutput.csv]).size;
  const count = table.count - Number(hasHeaders);
  const details = [number(count) + ' satır', number(columns.length) + ' sütun', fileSize(bytes)];
  $('#stats').replaceChildren(...details.map((value) => element('span', value)));
  $('#stats').title =
    details.slice(0, 2).join(' • ') + ' • ' + (originalFile || table.file ? 'Kaynak ' : 'CSV ') + details[2];
}

function stopReading() {
  reading?.abort();
  output.replaceChildren();
  output.removeAttribute('aria-busy');
}

async function showSection(index) {
  stopReading();
  reading = new AbortController();
  const { signal } = reading;
  section = Math.max(0, Math.min(index, ranges.length - 1));
  const multi = ranges.length > 1;
  $('#csv-nav').hidden = !multi;
  $('#csv-section').textContent = 'Bölüm ' + number(section + 1) + ' / ' + number(ranges.length);
  $('#csv-prev').disabled = !section;
  $('#csv-next').disabled = section === ranges.length - 1;
  $('#select-csv').textContent = multi ? 'Bölümü seç' : 'Tümünü seç';
  $('#select-csv').disabled = true;
  output.setAttribute('aria-busy', 'true');
  try {
    const { csv, headerLength } =
      smallOutput ?? (await sectionCsv(table, options, { ...ranges[section], signal }));
    if (signal.aborted) return;
    renderCsv(output, csv, headerLength);
    output.scrollTop = output.scrollLeft = 0;
    $('#select-csv').disabled = false;
  } catch (error) {
    if (!signal.aborted) presentError(error);
  } finally {
    if (!signal.aborted) output.removeAttribute('aria-busy');
  }
}
$('#csv-prev').onclick = () => showSection(section - 1);
$('#csv-next').onclick = () => showSection(section + 1);
$('#csv-section').onclick = () => jump('Bölüm', section, ranges.length, showSection);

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
  if (showCsv) showSection(section);
  else {
    stopReading();
    updateEdges();
  }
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
  rowFilter = null;
  searchScope = { column: null, exact: false };
  query.value = '';
  query.hidden = true;
  page = 0;
}

function baseRows() {
  return rowFilter === 'sensitive' ? pendingReview(table) : unsearched(table, rowFilter === 'guarded');
}

function showRows(kind) {
  if (!csvView.hidden) switchView(false);
  clearFilters();
  rowFilter = kind;
  filterRows();
}

function searchControls() {
  const active = !!query.value || !!rowFilter;
  const download = $('#export-results');
  download.hidden = !active;
  download.disabled = !results?.total;
  download.title = results?.total ? number(results.total) + ' sonucu aktar' : 'Aktarılacak sonuç yok';
  $('#download span').textContent = active ? 'Tümünü indir' : 'CSV indir';
  $('#copy').title = active ? 'Tüm CSV’yi kopyala' : 'CSV kopyala';
  $('#copy').setAttribute('aria-label', $('#copy').title);
}

function filterRows(delay = false) {
  clearTimeout(searchTimer);
  searchTask?.abort();
  $('#find').setAttribute('aria-expanded', String(csvView.hidden && !query.hidden));
  const chip = $('#guardFilter');
  chip.hidden = !rowFilter;
  if (rowFilter && chip.dataset.kind !== rowFilter) {
    const sensitive = rowFilter === 'sensitive';
    chip.dataset.kind = rowFilter;
    chip.title = sensitive ? 'Hassas veri filtresini kaldır' : 'Korunan satır filtresini kaldır';
    chip.setAttribute('aria-label', (sensitive ? 'Eşleşmeler, ' : 'Korunanlar, ') + chip.title);
    chip.replaceChildren(
      icon(sensitive ? 'scan-line' : 'shield-check'),
      element('span', sensitive ? 'Eşleşmeler' : 'Korunanlar'),
    );
  }
  $('#filters').hidden = !rowFilter && query.hidden;
  const custom = searchScope.column !== null || searchScope.exact;
  $('#search-config').hidden = query.hidden;
  $('#search-config').classList.toggle('configured', custom);
  $('#scope').hidden = !custom || query.hidden;
  $('#scope').textContent = !custom
    ? ''
    : (searchScope.column === null ? 'Tüm sütunlar' : fieldName(table, searchScope.column)) +
      ' · ' +
      (searchScope.exact ? 'Tam eşleşme' : 'İçerir');
  if (!query.value) {
    results = baseRows();
    searchControls();
    renderPage(page);
    return;
  }
  searchTask = new AbortController();
  const { signal } = searchTask;
  const args = {
    table,
    query: query.value,
    onlyProtected: rowFilter === 'guarded',
    onlySensitive: rowFilter === 'sensitive',
    ...searchScope,
  };
  results = null;
  searchControls();
  pageRequest++;
  scroller.setAttribute('aria-busy', 'true');
  $('#empty').hidden = true;
  $('#range').textContent = 'Aranıyor…';
  $('#range').disabled = $('#prev').disabled = $('#next').disabled = true;
  $('#pages').replaceChildren();
  const progress = (done, total) => {
    if (!signal.aborted && total) $('#range').textContent = 'Aranıyor… %' + Math.floor((100 * done) / total);
  };
  async function search() {
    try {
      const filtered = await compute('search', args, { signal, progress });
      if (signal.aborted) return;
      results = filtered;
      searchControls();
      renderPage(page);
    } catch (error) {
      if (signal.aborted) return;
      clearFilters();
      filterRows();
      presentError(error);
    }
  }
  if (delay && !table.memory) searchTimer = setTimeout(search, 180);
  else search();
}

function tableRow({ id, values, locked }, header = false) {
  const tr = element('tr');
  const tag = header ? 'th' : 'td';
  tr.append(element(tag, header ? '#' : id + 1 - Number(hasHeaders)));
  for (let j = columnStart; j < Math.min(columns.length, columnStart + columnWindow); j++) {
    const column = columns[j];
    const cell = element(tag);
    if (table.numeric[j]) cell.classList.add('numeric');
    const value = values[j] ?? 'Sütun ' + (j + 1);
    const button = element('button');
    button.title = value.slice(0, 500);
    if (isExample && !header && column === 0 && brands.has(value)) button.append(icon(value, true));
    const text = element('span', value.slice(0, 500) || (header ? 'Sütun ' + (j + 1) : ''));
    const sensitive = !header && rowFilter === 'sensitive' && sensitiveKinds(value);
    const guarded = needsFormulaGuard(value);
    if (guarded || sensitive) {
      const badge = element('span');
      if (guarded) badge.classList.add('guarded');
      if (sensitive) badge.classList.add('sensitive');
      badge.append(icon(sensitive ? 'scan-line' : 'shield-check'), text);
      button.append(badge);
      button.title =
        (sensitive ? 'Olası hassas veri · ' : '') + (guarded ? 'Korunan hücre · ' : '') + button.title;
    } else button.append(text);
    if (!header && (masked.has(column) || locked?.has(column))) {
      button.replaceChildren(icon('lock-keyhole'), text);
      button.disabled = true;
      button.title = masked.has(column) ? 'Bu sütun maskelendi' : 'Hassas veriler maskelendi';
      cell.classList.add('masked');
      cell.append(button);
    } else if (id >= 0) {
      button.onclick = () => edit(id, column);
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

async function renderPage(index, keepColumns = false) {
  if (!results) return;
  const request = ++pageRequest;
  const total = Math.ceil(results.total / pageSize);
  page = Math.max(0, Math.min(index, total - 1));
  const start = page * pageSize;
  scroller.setAttribute('aria-busy', 'true');
  let visible;
  try {
    visible = await readPage(table, results, start, pageSize);
  } catch (error) {
    if (request === pageRequest) presentError(error);
    return;
  } finally {
    if (request === pageRequest) scroller.removeAttribute('aria-busy');
  }
  if (request !== pageRequest) return;
  if (rowFilter && visible.length && !keepColumns && columns.length > columnWindow) {
    const match = visible[0].values.findIndex(rowFilter === 'sensitive' ? sensitiveKinds : needsFormulaGuard);
    if (match !== -1) columnStart = Math.floor(match / columnWindow) * columnWindow;
  }
  const end = Math.min(columns.length, columnStart + columnWindow);
  $('table').style.setProperty('--fields', end - columnStart);
  $('#column-nav').hidden = columns.length <= columnWindow;
  $('#column-prev').disabled = !columnStart;
  $('#column-next').disabled = end >= columns.length;
  $('#column-section').textContent =
    number(columnStart + 1) + '–' + number(end) + ' / ' + number(columns.length) + ' sütun';
  const header = { id: hasHeaders ? 0 : -1, values: hasHeaders ? columns.map((j) => table.labels[j]) : [] };
  $('thead').replaceChildren(tableRow(header, true));
  $('tbody').replaceChildren(...visible.map((record) => tableRow(record)));
  $('#empty').hidden = !!results.total;
  $('#range').textContent = results.total
    ? number(start + 1) + '–' + number(start + visible.length) + ' / ' + number(results.total) + ' satır'
    : '0 satır';
  $('#range').classList.toggle('wide', results.total >= 100000);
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
  // The first page starts at the origin. Avoid a forced second layout while
  // the HTML parser is still running. Later navigation should reset scroll.
  if (request === 1) {
    requestAnimationFrame(updateEdges);
  } else {
    scroller.scrollTop = 0;
    updateEdges();
  }
  if (rowFilter) {
    const guarded = $('tbody .' + rowFilter);
    if (guarded) {
      const rect = guarded.getBoundingClientRect();
      const bounds = scroller.getBoundingClientRect();
      if (rect.right > bounds.right || rect.left < bounds.left + $('th').offsetWidth)
        scroller.scrollLeft += rect.left + rect.width / 2 - bounds.left - bounds.width / 2;
    }
  }
}

async function changeColumns(index) {
  columnStart = Math.floor(index / columnWindow) * columnWindow;
  scroller.scrollLeft = 0;
  await renderPage(page, true);
  if (index !== columnStart) {
    const target = $('thead tr')?.cells[index - columnStart + 1];
    if (target) scroller.scrollLeft = target.offsetLeft - $('th').offsetWidth;
  }
}
$('#column-prev').onclick = () => changeColumns(columnStart - columnWindow);
$('#column-next').onclick = () => changeColumns(columnStart + columnWindow);
$('#column-section').onclick = () => jump('Sütun', columnStart, columns.length, changeColumns);

function revise(update) {
  const fullScan = !!update.options || unique;
  return task(
    fullScan ? 'Tablo güncelleniyor' : 'Hücre güncelleniyor',
    fullScan && !table.memory,
    (context) => compute('revise', { table, ...update }, context),
  );
}

function remember(update) {
  history.push(update);
  if (history.length > 30) history.shift();
}

function replaceView(model) {
  clearFilters();
  columnStart = 0;
  scroller.scrollLeft = 0;
  updateOutput(model);
}

async function applyRules(next) {
  const before = table.options;
  if (
    ['unique', 'hasHeaders', 'personal', 'trim', 'dropEmpty'].every((key) => next[key] === before[key]) &&
    before.columns.length === next.columns.length &&
    before.columns.every((j, i) => j === next.columns[i]) &&
    before.masked.size === next.masked.size &&
    [...before.masked].every((j) => next.masked.has(j))
  )
    return;
  const model = await revise({ options: next });
  remember({ options: before });
  replaceView(model);
  notify('Değişiklikler uygulandı. Geri alabilirsiniz.');
}

async function edit(id, column) {
  const current = table;
  const label = id === 0 && hasHeaders ? 'Başlık' : id + 1 - Number(hasHeaders) + '. satır';
  const area = element('textarea');
  try {
    area.value = await originalCell(table, id, column);
  } catch (error) {
    return presentError(error);
  }
  if (table !== current) return;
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
  modal(label + ' · ' + (column + 1) + '. sütun', [area, note], 'Kaydet', async () => {
    if (area.value === original) return;
    if (area.value.includes('\0')) throw new Error('Hücrede geçersiz bir karakter var.');
    const model = await revise({ change: { id, column, value: area.value } });
    remember({ change: { id, column, value: table.edits.get(id)?.get(column) } });
    updateOutput(model);
    notify('Hücre güncellendi.');
  });
}

$('#undo').onclick = async () => {
  if (!history.length || working()) return;
  try {
    const step = history.at(-1);
    const model = await revise(step);
    history.pop();
    if (step.options) replaceView(model);
    else updateOutput(model);
    notify('Son düzenleme geri alındı.');
  } catch (error) {
    presentError(error);
  }
};

$('#inspect').onclick = () =>
  openInspection(table, modal, {
    apply: applyRules,
    review() {
      dialog.close();
      showRows('sensitive');
    },
    report(button) {
      const csv = formatCsv(inspectionRows(table), options);
      downloadFile(new Blob([csv], { type: 'text/csv;charset=utf-8' }), 'safeexport-kontrol.csv', button);
      dialog.close();
    },
  });
$('#changes').onclick = () => {
  if (masked.size || columns.length !== table.width) $('#columns').click();
  else if (
    table.sources &&
    !unique &&
    !table.options.personal &&
    !table.options.trim &&
    !table.options.dropEmpty
  ) {
    const list = element('div');
    list.className = 'source-list';
    for (const source of table.sources) {
      const row = element('p');
      row.append(element('span', source.name), element('b', number(source.count) + ' satır'));
      list.append(row);
    }
    modal('Kaynak dosyalar', [
      element('p', 'Tablodaki dosya sırası ve başlıklar hariç kaynak satırları.'),
      list,
    ]);
  } else $('#inspect').click();
};
$('#columns').onclick = () => {
  const header = check(hasHeaders, 'İlk satırı başlık olarak göster');
  header.box.disabled = !!table.sources;
  const dedup = check(unique, 'Çıktıda aynı olan satırların yalnızca ilkini tut');
  const list = element('div');
  list.className = 'choices';
  const kept = new Set(columns);
  const hidden = new Set(masked);
  const toggle = element('button', 'Tümünü seç / kaldır');
  toggle.type = 'button';
  const nav = element('div');
  nav.className = 'window-nav';
  nav.hidden = table.width <= columnWindow;
  const previous = element('button', 'Önceki');
  const next = element('button', 'Sonraki');
  previous.type = next.type = 'button';
  const count = element('span');
  count.setAttribute('aria-live', 'polite');
  nav.append(previous, count, next);
  let first = 0;
  function drawChoices(start = 0) {
    first = start;
    const end = Math.min(start + columnWindow, table.width);
    const fragment = document.createDocumentFragment();
    for (let i = start; i < end; i++) {
      const label =
        header.box.checked && table.labels[i] ? table.labels[i].slice(0, 100) : 'Sütun ' + (i + 1);
      const keep = check(kept.has(i), label);
      const hide = check(hidden.has(i), 'Maskele');
      hide.box.setAttribute('aria-label', label + ' maskele');
      hide.box.disabled = !keep.box.checked;
      keep.box.onchange = () => {
        if (keep.box.checked) kept.add(i);
        else kept.delete(i);
        hide.box.disabled = !keep.box.checked;
      };
      hide.box.onchange = () => {
        if (hide.box.checked) hidden.add(i);
        else hidden.delete(i);
      };
      const entry = element('div');
      entry.append(keep.wrapper, hide.wrapper);
      fragment.append(entry);
    }
    list.replaceChildren(fragment);
    list.scrollTop = 0;
    previous.disabled = first === 0;
    next.disabled = end === table.width;
    count.textContent = number(first + 1) + '–' + number(end) + ' / ' + number(table.width);
  }
  previous.onclick = () => drawChoices(first - columnWindow);
  next.onclick = () => drawChoices(first + columnWindow);
  header.box.onchange = () => drawChoices(first);
  toggle.onclick = () => {
    if (kept.size === table.width) kept.clear();
    else for (let i = 0; i < table.width; i++) kept.add(i);
    drawChoices(first);
  };
  drawChoices(Math.floor(columns[columnStart] / columnWindow) * columnWindow);
  modal(
    'Sütunları yönet',
    [
      element(
        'p',
        'Seçili sütunlar dışa aktarılır. Maskelenen sütunlardaki dolu hücreler [GİZLİ] olur. Başlıklar olduğu gibi kalır.' +
          (table.sources ? ' Birleştirilmiş dosyalarda başlık zorunludur.' : ''),
      ),
      header.wrapper,
      dedup.wrapper,
      toggle,
      nav,
      list,
    ],
    'Uygula',
    async () => {
      if (!kept.size) throw new Error('En az bir sütun seçin.');
      const selected = Array.from(kept).sort((a, b) => a - b);
      await applyRules({
        ...table.options,
        columns: selected,
        masked: new Set(selected.filter((i) => hidden.has(i))),
        hasHeaders: header.box.checked,
        unique: dedup.box.checked,
      });
    },
  );
};

$('#report').onclick = () => {
  const { protectedCount } = table;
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
    const shown = table.report.length;
    for (const { id, column, value } of table.report) {
      const row = hasHeaders && !id ? 'Başlık' : id + 1 - Number(hasHeaders) + '. satır';
      const field =
        hasHeaders && table.labels[column] ? table.labels[column].slice(0, 50) : column + 1 + '. sütun';
      const target = element('button');
      target.type = 'button';
      const location = row + ' · ' + field;
      target.setAttribute('aria-label', location + ' hücresini düzenle');
      const preview = element('code', "'" + value);
      target.append(element('span', location), preview, icon('pencil'));
      target.onclick = () => edit(id, column);
      list.append(target);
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
  if (unsearched(table, true).total) {
    modal('Formül koruması', items, 'Korunan satırları göster', () => showRows('guarded'));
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
  searchScope = { column: null, exact: false };
  page = 0;
  filterRows();
};
$('#search-config').onclick = () =>
  searchOptions(table, searchScope, modal, (scope) => {
    searchScope = scope;
    page = 0;
    filterRows();
    dialog.addEventListener('close', () => query.focus(), { once: true });
  });
query.oninput = () => {
  page = 0;
  filterRows(true);
};
$('#guardFilter').onclick = () => {
  rowFilter = null;
  page = 0;
  scroller.scrollLeft = 0;
  filterRows();
};
$('#clear').onclick = () => {
  if (rowFilter) scroller.scrollLeft = 0;
  clearFilters();
  filterRows();
};
function jump(kind, current, total, go) {
  const input = element('input');
  input.type = 'number';
  input.min = 1;
  input.max = total;
  input.required = true;
  input.value = current + 1;
  input.setAttribute('aria-label', kind + ' numarası');
  const title = { Sayfa: 'Sayfaya git', Bölüm: 'Bölüme git', Sütun: 'Sütuna git' }[kind];
  modal(title, [element('p', '1 ile ' + number(total) + ' arasında bir sayı girin.'), input], 'Git', () => {
    go(input.valueAsNumber - 1);
  });
  input.focus();
  input.select();
}
$('#range').onclick = () => jump('Sayfa', page, Math.ceil(results.total / pageSize), turnPage);
async function turnPage(next) {
  if (next === page) return;
  const direction = Math.sign(next - page);
  const usingNumbers = $('#pages').contains(document.activeElement);
  await renderPage(next);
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
  if (working() || dialog.open || sheet.open || event.defaultPrevented || event.isComposing) return;
  if (
    event.key.toLowerCase() === 'z' &&
    (event.ctrlKey || event.metaKey) &&
    !event.shiftKey &&
    !event.altKey &&
    !isEditing(event) &&
    history.length
  ) {
    event.preventDefault();
    $('#undo').click();
  }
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

function rawPreview(title) {
  if (!smallOutput) {
    if (sheet.open) sheet.close();
    switchView(true);
    if (title) notify('Pano kullanılamadı. Önizlemeden seçim yapın veya CSV’yi indirin.');
    return;
  }
  const { csv, headerLength } = smallOutput;
  title ??= 'CSV önizleme';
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
    if (smallOutput) await navigator.clipboard.writeText(smallOutput.csv);
    else {
      await task('Kopyalama hazırlanıyor', true, async (context) => {
        const clipboard = navigator.clipboard;
        if (!clipboard) throw new Error('Panoya erişilemiyor.');
        const ready = exportBlob(table, options, context, 'text/plain');
        if (clipboard.write && globalThis.ClipboardItem) {
          // Submit the clipboard request during the user gesture. A cancelled
          // job rejects the item promise and never supplies partial contents.
          const writing = Promise.resolve().then(() =>
            clipboard.write([new ClipboardItem({ 'text/plain': ready })]),
          );
          const [data, copy] = await Promise.allSettled([ready, writing]);
          if (data.status === 'rejected') throw data.reason;
          if (copy.status === 'rejected') throw copy.reason;
        } else {
          const bytes = await (await ready).arrayBuffer();
          context.signal.throwIfAborted();
          await clipboard.writeText(new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes));
        }
      });
    }
    confirmExport($('#copy'), 'CSV panoya kopyalandı.');
  } catch (error) {
    if (error.name !== 'AbortError') rawPreview('Panoya erişilemedi. Elle kopyalayın.');
  }
};

function safeBase(value) {
  return value
    .trim()
    .replace(/\.csv$/i, '')
    .replace(/[<>:"/\\|?*\p{Cc}\p{Cf}]/gu, '_')
    .replace(/[. ]+$/, '');
}

function exportName() {
  const filename = safeBase($('#name').value);
  if (!filename) {
    if (compact.matches && !sheet.open) $('#options').click();
    $('#name').focus();
    notify('Bir dosya adı girin.');
    return;
  }
  return filename + '.csv';
}

async function downloadCsv(model, format, filename, button) {
  const blob = model.memory
    ? new Blob([model === table ? smallOutput.csv : memorySection(model, format).csv], {
        type: 'text/csv;charset=utf-8',
      })
    : await task('CSV hazırlanıyor', true, (context) => exportBlob(model, format, context));
  downloadFile(blob, filename, button);
}

function downloadFile(blob, filename, button) {
  const link = element('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  if (sheet.open) sheet.close();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  confirmExport(button, filename.length <= 32 ? filename + ' indiriliyor.' : 'CSV indirmesi başlatıldı.');
}

$('#download').onclick = async () => {
  const filename = exportName();
  if (!filename) return;
  try {
    await downloadCsv(table, options, filename, $('#download'));
  } catch (error) {
    presentError(error);
  }
};

function diskError(error) {
  const reasons = {
    QuotaExceededError:
      'Seçilen konumda yeterli alan yok veya tarayıcının depolama kotası doldu. Başka bir konum deneyebilirsiniz.',
    SecurityError: 'Tarayıcı burada doğrudan dosyaya yazmaya izin vermiyor.',
    NotAllowedError: 'Seçilen dosyaya yazma izni verilmedi.',
    NoModificationAllowedError:
      'Dosya başka bir uygulamada açık olabilir. Farklı bir adla kaydetmeyi deneyin.',
  };
  return reasons[error.name] || 'Dosya yazılamadı. Yazma iznini ve boş alanı kontrol edin.';
}

function offerDownload(error) {
  if (error.name === 'AbortError') return;
  if (error.name === 'NotReadableError' || error.name === 'NotFoundError') return presentError(error);
  modal(
    'Dosya kaydedilemedi',
    [
      element('p', diskError(error)),
      element('p', 'Tablonuz açık. Aynı CSV’yi tarayıcınızla indirmeyi deneyebilirsiniz.'),
    ],
    'CSV indir',
    () => {
      dialog.close();
      $('#download').click();
    },
  );
}

async function saveCsv(model, format, filename, button) {
  const handle = await window.showSaveFilePicker({
    suggestedName: filename,
    types: [{ description: 'CSV', accept: { 'text/csv': ['.csv'] } }],
  });
  await task('Diske yazılıyor', true, async (context) => {
    try {
      const writable = await handle.createWritable();
      await writeCsv(model, format, writable, context);
    } catch (error) {
      if (error.name === 'AbortError' && !context.signal.aborted)
        throw new Error('Dosya yazma işlemi yarıda kesildi. Yazma iznini ve boş alanı kontrol edin.');
      throw error;
    }
  });
  if (sheet.open) sheet.close();
  confirmExport(button, 'CSV diske kaydedildi.');
}

$('#saveDisk').onclick = async () => {
  const filename = exportName();
  if (!filename) return;
  try {
    await saveCsv(table, options, filename, $('#saveDisk'));
  } catch (error) {
    offerDownload(error);
  }
};

$('#export-results').onclick = () => {
  if (!results?.total || !(rowFilter || query.value)) return;
  // Snapshot membership and format when the person reviews the scope.
  // A failed disk write can only retry this selection, never the full file.
  const subset = matchingTable(table, results);
  const format = options;
  const name = element('input');
  const label = element('label', 'Dosya adı');
  name.id = label.htmlFor = 'subset-name';
  name.value = (safeBase($('#name').value) || 'veri') + '-sonuclar';
  name.maxLength = 135;
  const field = element('div');
  field.className = 'input';
  field.append(name, element('span', '.csv'));
  const disk = check(false, 'Doğrudan diske kaydet');
  disk.wrapper.hidden = $('#saveDisk').hidden;
  disk.box.id = 'subset-disk';
  disk.box.onchange = () => ($('#confirm').textContent = disk.box.checked ? 'Diske kaydet…' : 'CSV indir');
  const info = element(
    'p',
    (rowFilter === 'sensitive' ? 'Bu satırlarda maskelenmemiş olası hassas veriler var. ' : '') +
      'Tüm sayfalardaki eşleşmeler dahil edilir. ' +
      (hasHeaders ? 'Başlık satırı korunur. ' : '') +
      'Geçerli maskeleme ve dışa aktarma ayarları kullanılır.',
  );
  modal(
    'Sonuçları aktar',
    [
      element('h3', number(results.total) + ' eşleşen satır · ' + number(columns.length) + ' sütun'),
      info,
      label,
      field,
      disk.wrapper,
    ],
    'CSV indir',
    async () => {
      const base = safeBase(name.value);
      if (!base) {
        name.focus();
        throw new Error('Bir dosya adı girin.');
      }
      const submit = $('#export-results');
      if (!disk.box.checked) return downloadCsv(subset, format, base + '.csv', submit);
      try {
        await saveCsv(subset, format, base + '.csv', submit);
      } catch (error) {
        if (['AbortError', 'NotReadableError', 'NotFoundError'].includes(error.name)) throw error;
        disk.box.checked = false;
        disk.box.onchange();
        throw new Error(diskError(error) + ' Aynı sonuçlar için CSV indir seçeneğini deneyin.');
      }
    },
  );
};

function readSource(file, delimiter) {
  return task('Tablo okunuyor', file.size > READ_SIZE, (context) =>
    compute('open', { file, delimiter }, context),
  );
}

function importDialog(text = '', name = 'veri.csv', issue = '', file, recovery) {
  const input = element('textarea');
  input.placeholder = 'Excel, Sheets veya CSV verilerinizi buraya yapıştırın…';
  input.setAttribute('aria-label', 'Kaynak veri');
  const select = element('select');
  select.setAttribute('aria-label', 'Kaynak ayırıcı');
  for (const [label, value] of delimiters) select.append(new Option(label, value));
  if (!file && text.length > READ_SIZE) file = new Blob([text]);
  if (!file) input.value = text;
  // Large, user-initiated pastes bypass the browser's rich text layout.
  input.onpaste = (event) => {
    const paste = event.clipboardData?.getData('text/plain');
    if (
      !paste ||
      paste.length <= READ_SIZE ||
      input.selectionStart !== 0 ||
      input.selectionEnd !== input.value.length
    )
      return;
    event.preventDefault();
    const delimiter = select.value;
    importDialog(paste, name);
    $('#content select').value = delimiter;
  };
  const attached = file ? element('p', name + ' · ' + fileSize(file.size)) : input;
  modal(
    file || text ? 'Kaynak veriyi kontrol edin' : 'Veri yapıştır',
    [element('p', 'Yeni veri, açık tablonun yerini alır.'), attached, element('p', 'Kaynak ayırıcı'), select],
    'Tabloyu aç',
    async () => {
      const separator = select.value;
      const model = await readSource(file ?? new Blob([input.value]), separator);
      if (recovery) recovery.install(model, separator);
      else load(model, name);
    },
  );
  if (issue) {
    $('#error').hidden = false;
    $('#error').textContent = issue;
    if (recovery) {
      const more = element('button', 'Diğer açma seçenekleri');
      more.type = 'button';
      more.onclick = recovery.more;
      content.append(more);
    }
  }
}

function isEditing(event) {
  return event.target.closest?.('input, textarea, select, [contenteditable]');
}
document.addEventListener('paste', (event) => {
  if (working() || dialog.open || sheet.open || event.defaultPrevented || isEditing(event)) return;
  const value = event.clipboardData?.getData('text/plain');
  // Excel may also put an image of the copied cells on the clipboard.
  if (event.clipboardData?.files?.length && !value?.includes('\t')) {
    event.preventDefault();
    return selectFiles(Array.from(event.clipboardData.files));
  }
  if (!value) return;
  event.preventDefault();
  importDialog(value);
});
if (/Mac|iPhone|iPad/.test(navigator.platform)) $('#paste kbd').textContent = '⌘ V';
$('#paste').onclick = () => importDialog();
$('#open').onclick = () => $('#file').click();

const openFile = fileActions({
  modal,
  load,
  replacing: () => !isExample || !!history.length,
  async retry(file, error, recovery) {
    // Small files can be corrected in place. A retry of a large file reads
    // the original byte ranges again, with the newly selected delimiter.
    if (file.size <= READ_SIZE) {
      try {
        const text = decodeFile(await file.arrayBuffer());
        if (text.trim() && !text.includes('\0'))
          return importDialog(text, file.name, error.message, undefined, recovery);
      } catch {
        /* Keep original message and the other ways to open a file. */
      }
    }
    importDialog('', file.name, error.message, file, recovery);
  },
});
function selectFiles(files) {
  if (working() || dialog.open || sheet.open) return;
  if (files.length === 1) return openFile(files[0]);
  // Reusing a raw source must never undo somebody's masks or corrections.
  // Only offer an untouched, header-based single file, with explicit opt-in.
  const reuse =
    !files.length &&
    !isExample &&
    table.file?.name &&
    table.file instanceof Blob &&
    !table.sources &&
    hasHeaders &&
    !table.edits.size &&
    !masked.size &&
    columns.length === table.width &&
    !unique &&
    !table.options.trim &&
    !table.options.dropEmpty &&
    !table.options.personal;
  const current = reuse ? { file: table.file, delimiter: table.delimiter, original: originalFile } : null;
  openMerge(files, modal, load, !isExample || !!history.length, current);
}
$('#merge').onclick = () => selectFiles([]);
$('#file').onchange = (event) => {
  if (event.target.files.length) selectFiles(Array.from(event.target.files));
  event.target.value = '';
};
document.addEventListener('dragover', (event) => {
  if (event.dataTransfer.types.includes('Files')) {
    event.preventDefault();
    if (!working() && !dialog.open && !sheet.open) $('#drop').hidden = false;
  }
});
document.addEventListener('dragleave', (event) => {
  if (!event.relatedTarget) $('#drop').hidden = true;
});
document.addEventListener('drop', (event) => {
  event.preventDefault();
  $('#drop').hidden = true;
  if (working() || dialog.open || sheet.open) return;
  if (event.dataTransfer.files.length) selectFiles(Array.from(event.dataTransfer.files));
});
$('#restore').onclick = () =>
  modal(
    'Örnek veriyi yükle',
    [element('p', 'Açık tablonun ve düzenlemelerinizin yerine örnek trafik raporu yüklenecek.')],
    'Yükle',
    loadExample,
  );
$('#help').onclick = () => {
  const offline = element('a', 'Çevrimdışı sürümü indir');
  offline.id = 'offline';
  offline.href = 'SafeExport.html';
  offline.download = 'SafeExport.html';
  offline.prepend(icon('download'));
  modal('SafeExport kılavuzu', [
    ...(location.protocol !== 'file:' && !$('#reader-pdf') ? [offline] : []),
    element('h3', '1. Açın veya birleştirin'),
    element(
      'p',
      'Her tür dosyayı seçebilir, sürükleyebilir veya yapıştırabilirsiniz. Excel, JSON, XML ve ayrılmış metinler tabloya dönüşür. PDF ve belgelerde okunabilir metin alınır. Diğer dosyalarda bilgileri veya ham baytları açın. Kaynak seçenekleri için dosya adının yanındaki simgeye dokunun.',
    ),
    element('h3', '2. Başlıkları ve hücreleri kontrol edin'),
    element(
      'p',
      'Sütunlar bölümünde ilk satırın başlık olup olmadığını kontrol edin. Başlıklar maskelenmez. Sütunları gizleyebilir, hücreye dokunarak değerini değiştirebilir ve son 30 düzenlemeyi geri alabilirsiniz. Klavye kısayolu Ctrl+Z veya ⌘Z.',
    ),
    element('h3', '3. Verileri temizleyin'),
    element(
      'p',
      'Veri kontrolü → Tabloda gör ile olası hassas verileri inceleyin. Tarama yanılabilir. Tür seçip Uygula dediğinizde eşleşen hücrenin tamamı maskelenir. Boşlukları kırpabilir, boş satırları ve tekrarları çıkarabilirsiniz. Raporu indir yalnızca sayıları ve uygulanan kuralları içerir.',
    ),
    element('h3', '4. Hangi satırları aktaracağınızı seçin'),
    element(
      'p',
      'Büyüteç veya / ile arayın. Arama ayarlarında sütun ve tam eşleşme seçebilirsiniz. Sonuçları aktar, tüm sayfalardaki eşleşmeleri kaydeder. CSV sekmesi, kopyalama ve ana indirme düğmesi tüm tabloyu kapsar.',
    ),
    element('h3', '5. CSV’yi gözden geçirin'),
    element(
      'p',
      'Kalkanlı değerlerin başına çıktıda kesme işareti eklenir. Excel sütunları ayırmıyorsa noktalı virgülü deneyin. Desteklenen tarayıcılarda büyük çıktıları Diske kaydet ile yeni bir dosyaya yazabilirsiniz.',
    ),
    element(
      'p',
      'Veriler tarayıcınızda işlenir ve sayfayı kapattığınızda kaybolur. Formül koruması riski azaltır, tam güvence sağlamaz.',
    ),
  ]);
};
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
async function loadExample() {
  load(await compute('open', { data: sample }), 'trafik-raporu.csv', true);
}
loadExample();
