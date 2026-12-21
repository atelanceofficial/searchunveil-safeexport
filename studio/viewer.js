// Keep every character selectable, including CRLF inside a quoted field.
// Each block ends on a physical line break. Offscreen blocks use an estimated
// height so the browser can defer layout without truncating the document.
export function renderCsv(viewer, text, headerLength) {
  const content = document.createDocumentFragment();
  let start = 0;
  function append(end, lines, header = false) {
    const part = document.createElement('span');
    part.textContent = text.slice(start, end);
    if (header) part.className = 'csv-header';
    part.style.setProperty('--lines', lines);
    content.append(part);
    start = end;
  }
  if (headerLength) append(headerLength, 1, true);
  let lines = 0;
  for (let pos = start; pos < text.length; pos++) {
    if (text.charCodeAt(pos) !== 10) continue;
    if (++lines >= 160 && (pos - start >= 1024 || lines >= 1024)) {
      append(pos + 1, lines);
      lines = 0;
    }
  }
  if (start < text.length) append(text.length, Math.max(1, lines));
  viewer.replaceChildren(content);
  viewer.onkeydown = (event) => {
    if (event.key.toLowerCase() === 'a' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      selectCsv(viewer);
    }
  };
  viewer.oncopy = (event) => {
    const selection = window.getSelection();
    if (!event.clipboardData || !selection.rangeCount) return;
    const range = selection.getRangeAt(0);
    // Native selection can drop the final line break at a block boundary.
    if (
      range.startContainer === viewer &&
      range.startOffset === 0 &&
      range.endContainer === viewer &&
      range.endOffset === viewer.childNodes.length
    ) {
      event.clipboardData.setData('text/plain', viewer.textContent);
      event.preventDefault();
    }
  };
}

export function selectCsv(viewer) {
  viewer.focus({ preventScroll: true });
  const range = document.createRange();
  range.selectNodeContents(viewer);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}
