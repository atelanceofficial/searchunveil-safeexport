const panel = document.querySelector('#work');
const title = panel.querySelector('h2');
const detail = panel.querySelector('#work-detail');
const bar = panel.querySelector('progress');
const stop = panel.querySelector('button');
const percent = panel.querySelector('#percent');

export function fileSize(bytes) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let unit = 0;
  while (bytes >= 1000 && unit < units.length - 1) {
    bytes /= 1000;
    unit++;
  }
  return bytes.toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' ' + units[unit];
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
  try {
    if (large) {
      title.textContent = label;
      detail.textContent = 'Bu cihazda işlenir';
      bar.value = 0;
      percent.textContent = '%0';
      stop.disabled = false;
      panel.showModal();
    }
    const result = await operation({ progress, signal, beforeClose });
    signal.throwIfAborted();
    return result;
  } finally {
    controller = undefined;
    if (large) panel.close();
  }
}
