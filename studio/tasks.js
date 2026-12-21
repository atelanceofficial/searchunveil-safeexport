import { element } from './ui.js';

const panel = document.querySelector('#work');
const pane = panel.querySelector('.opening-preview');
const title = panel.querySelector('h2');
const detail = panel.querySelector('#work-detail');
const bar = panel.querySelector('progress');
const stop = panel.querySelector('button');
const percent = panel.querySelector('#percent');

const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
let sizeFormat;
export function fileSize(bytes) {
  if (bytes < 1000) return bytes + ' B';
  let unit = 0;
  while (bytes >= 1000 && unit < units.length - 1) {
    bytes /= 1000;
    unit++;
  }
  sizeFormat ??= new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });
  return sizeFormat.format(bytes) + ' ' + units[unit];
}

// A job never commits UI state itself. The caller installs its result only
// after success. Escape and the stop button follow the same cancellation path.
let controller;
export function working() {
  return !!controller;
}

stop.onclick = () => {
  if (!stop.disabled) controller?.abort();
};
panel.oncancel = (event) => {
  event.preventDefault();
  stop.click();
};

export async function task(label, large, operation) {
  if (working()) throw new DOMException('Başka bir işlem sürüyor.', 'AbortError');
  controller = new AbortController();
  const { signal } = controller;
  function progress(done, total, note) {
    if (!large || !total || signal.aborted) return;
    const value = Math.floor((100 * done) / total);
    if (value === bar.value && done !== total) return;
    bar.value = value;
    percent.textContent = '%' + value;
    detail.textContent = note || fileSize(done) + ' / ' + fileSize(total);
  }
  function beforeClose() {
    signal.throwIfAborted();
    stop.disabled = true;
    detail.textContent = 'Dosya kaydediliyor…';
  }
  function preview({ cells, redacted, width }) {
    if (!large || signal.aborted) return;
    const sample = element('div');
    for (const row of cells) {
      const line = element('div');
      for (const value of row) line.append(element('span', value));
      sample.append(line);
    }
    pane.replaceChildren(
      element('strong', width > 3 ? 'İlk satırlar · İlk 3 sütun' : 'İlk satırlar'),
      sample,
    );
    if (redacted) pane.append(element('small', 'Bazı değerler yalnızca bu önizlemede gizlendi.'));
    pane.hidden = false;
  }
  function stage(name) {
    signal.throwIfAborted();
    large = true;
    title.textContent = name;
    detail.textContent = 'Bu cihazda işlenir';
    bar.value = 0;
    percent.textContent = '%0';
    stop.disabled = false;
    if (!panel.open) panel.showModal();
  }
  try {
    if (large) stage(label);
    const result = await operation({ progress, signal, beforeClose, preview, stage });
    signal.throwIfAborted();
    return result;
  } finally {
    controller = undefined;
    if (large) {
      panel.close();
      pane.hidden = true;
      pane.replaceChildren();
    }
  }
}
