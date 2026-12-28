// Compares a chosen or dropped file with the hash in the document. The file is only read, never kept.
import { digestOf } from './digest.js';
import { plainName } from './text.js';

const at = (id) => document.getElementById(id);
const expected = at('certificate').dataset.sha256.toLowerCase();
const target = at('target');
const LARGE = 32 * 1024 * 1024;
let running = null;

const paragraph = (text, className = '') =>
  Object.assign(document.createElement('p'), { textContent: text, className });

function answer(kind, text, name) {
  const file = paragraph(name, 'quiet');
  file.dir = 'auto';
  at('result').replaceChildren(paragraph(text, kind), file);
}

async function check(file) {
  running?.abort();
  const own = (running = new AbortController());
  const name = plainName(file.name);
  answer('', 'Dosya okunuyor', name);
  const line = at('result').firstChild;
  const progress = (share) => {
    if (file.size > LARGE) line.textContent = `Dosya okunuyor, %${Math.floor(share * 100)}`;
  };
  try {
    const found = await digestOf(file, { progress, signal: own.signal });
    own.signal.throwIfAborted();
    if (found === expected) answer('same', 'Aynı dosya.', name);
    else answer('wrong', 'Bu dosya farklı. İçeriği belgeden sonra değişmiş ya da başka bir dosya seçilmiş.', name);
  } catch {
    if (!own.signal.aborted) answer('wrong', 'Dosya okunamadı. Yeniden seçin.', name);
  }
}

const hasFiles = (event) => event.dataTransfer?.types.includes('Files');
const mark = (over) => target.classList.toggle('over', over);

// A file dropped beside the target would otherwise replace this page.
addEventListener('dragover', (event) => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'copy';
  mark(true);
});
addEventListener('dragleave', (event) => event.relatedTarget || mark(false));
addEventListener('drop', (event) => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  mark(false);
  const [file] = event.dataTransfer.files;
  if (!file) return;
  check(file);
  at('verify').scrollIntoView({ block: 'nearest' });
});
at('choose').addEventListener('click', () => at('file').click());
at('file').addEventListener('change', ({ target: input }) => {
  const [file] = input.files;
  // The same file can be chosen again after it changed.
  if (file) check(file).finally(() => (input.value = ''));
});
at('verify').hidden = false;
