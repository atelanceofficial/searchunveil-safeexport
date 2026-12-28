// Runs inside the locked page: password in, file out. Nothing is kept outside this tab.
import { unseal, vaultSupported } from '../engine/vault.js';
import { extensionOf, sizeText } from '../engine/files.js';
import { digestOf } from './digest.js';
import { createPace, painted } from './pace.js';
import { groupsOf, nameParts, number, plainName, savedName, tableText } from './text.js';

const ROWS = 50;
const COLUMNS = 100;
const LONG = 16;
const at = (id) => document.getElementById(id);
const locked = at('locked');
const opened = at('opened');
const form = at('form');
const password = at('password');
const message = at('message');
const size = Number(locked.dataset.size);

const loaded = new Promise((resolve) => {
  if (document.readyState !== 'loading') resolve();
  else document.addEventListener('DOMContentLoaded', resolve, { once: true });
});

let busy = false;
let failures = 0;
let file = null;

function say(text, wrong = false) {
  message.textContent = text;
  message.classList.toggle('wrong', wrong);
  password.setAttribute('aria-invalid', String(wrong));
}

/** Ends the form for good: another password would not help. */
function stop(title, text) {
  const focused = form.contains(document.activeElement);
  at('title').textContent = title;
  at('lead').setAttribute('role', 'alert');
  at('lead').textContent = text;
  form.hidden = true;
  if (focused) at('title').focus();
}
const damaged = (text) => stop('Dosya bozulmuş', text + ' Göndericiden yeniden isteyin.');

function reveal(shown) {
  password.type = shown ? 'text' : 'password';
  at('reveal').textContent = shown ? 'Gizle' : 'Göster';
  at('reveal').setAttribute('aria-label', shown ? 'Parolayı gizle' : 'Parolayı göster');
}

function readable(header) {
  try {
    const { v, iterations, salt, nonce } = JSON.parse(header);
    return v === 1 && iterations >= 1 && iterations <= 2e7 && atob(salt).length === 16 && atob(nonce).length === 8;
  } catch {
    return false;
  }
}

/** unseal() walks this like an array, while only one piece at a time exists as a string. */
function storedPieces() {
  const nodes = document.querySelectorAll('[data-piece]');
  return {
    length: nodes.length,
    *entries() {
      for (const [i, node] of nodes.entries()) yield [i, node.textContent];
    },
  };
}
const complete = () =>
  !!at('end') && document.querySelectorAll('[data-piece]').length === Number(locked.dataset.pieces);

/** Returns a promise, so that unseal() can wait until the line is drawn. */
function createProgress() {
  const rest = createPace();
  return (done, total) => {
    if (total < LONG) return undefined;
    const share = Math.min(1, done / total);
    const percent = `%${Math.floor(share * 100)}`;
    say(`Açılıyor, ${size ? `${sizeText(Math.round(size * share))} / ${sizeText(size)}` : percent}`);
    return rest();
  };
}

function refuse(error) {
  if (error.name === 'WrongPassword') {
    failures++;
    const doubt = failures > 2 ? ' Parolanın doğru olduğundan eminseniz dosyayı göndericiden yeniden isteyin.' : '';
    say('Parola doğru değil. Boşluklara, büyük ve küçük harflere bakıp yeniden deneyin.' + doubt, true);
    password.focus();
  } else if (['Error', 'InvalidCharacterError'].includes(error.name)) {
    damaged('Parola doğru, ama dosyanın içeriği eksik ya da değiştirilmiş.');
  } else {
    say('Dosya açılamadı. Diğer sekmeleri kapatıp yeniden deneyin.', true);
    password.focus();
  }
}

async function unlock() {
  if (busy) return;
  if (!password.value) {
    say('Önce parolayı yazın.', true);
    password.focus();
    return;
  }
  busy = true;
  password.readOnly = true;
  form.setAttribute('aria-busy', 'true');
  say('Parola deneniyor');
  try {
    await painted();
    await loaded;
    if (!complete()) return;
    const found = await unseal({
      header: locked.dataset.header,
      about: at('about').textContent,
      body: storedPieces(),
      password: password.value,
      progress: createProgress(),
    });
    show(found);
  } catch (error) {
    refuse(error);
  } finally {
    busy = false;
    password.readOnly = false;
    form.removeAttribute('aria-busy');
  }
}

const element = (tag, text) => Object.assign(document.createElement(tag), { textContent: String(text ?? '') });
const breakable = (parts) => parts.flatMap((part) => [element('span', part), document.createElement('wbr')]);

const isNumeric = (text) => /\d/.test(text) && /^[-+−]?[%₺$€£]? ?[\d.,\s]+ ?(?:%|₺|\$|€|£|TL)?$/.test(text);
/** Digits line up when every filled cell of the column is a number; the first column keeps the page's left edge. */
function numericColumns(rows, width) {
  return Array.from({ length: width }, (_, column) => {
    if (!column) return false;
    const filled = rows.map((row) => String(row[column] ?? '').trim()).filter(Boolean);
    return filled.length > 0 && filled.every(isNumeric);
  });
}

function fillPreview({ preview, rows: allRows, columns: allColumns }) {
  const usable = Array.isArray(preview?.columns) && Array.isArray(preview.rows) && preview.columns.length > 0;
  at('preview').hidden = !usable;
  if (!usable) return;
  const names = preview.columns.slice(0, COLUMNS);
  const rows = preview.rows.filter(Array.isArray).slice(0, ROWS);
  const numeric = numericColumns(rows, names.length);
  const cells = (tag, values) =>
    names.map((_, column) => {
      const cell = element(tag, values[column]);
      if (tag === 'th') cell.scope = 'col';
      if (numeric[column]) cell.className = 'number';
      return cell;
    });
  const line = (tag, values) => {
    const row = document.createElement('tr');
    row.append(...cells(tag, values));
    return row;
  };
  at('columns').replaceChildren(line('th', names));
  at('rows').replaceChildren(...rows.map((row) => line('td', row)));
  const shown = tableText({
    rows: allRows > rows.length ? rows.length : NaN,
    columns: Math.max(allColumns || 0, preview.columns.length) > names.length ? names.length : NaN,
  });
  at('preview-title').textContent = shown ? `İlk ${shown}` : 'Önizleme';
}

const factsOf = (meta, blob) =>
  [extensionOf(plainName(meta.name)).toUpperCase() || meta.type, sizeText(blob.size), tableText(meta)]
    .filter(Boolean)
    .join(' · ');

function show({ meta, blob }) {
  const leaving = new AbortController();
  file = { blob, name: savedName(meta.name), leaving, urls: [] };
  password.value = '';
  reveal(false);
  say('');
  failures = 0;
  at('name').replaceChildren(...breakable(nameParts(plainName(meta.name))));
  at('facts').textContent = factsOf(meta, blob);
  fillPreview(meta);
  locked.hidden = true;
  opened.hidden = false;
  // The browser keeps titles in its history, so the file's name stays out of it.
  document.title = 'Açık dosya';
  at('name').focus({ preventScroll: true });
  scrollTo(0, 0);
  verify(blob, meta.sha256, leaving.signal).catch((error) => {
    if (error.name !== 'AbortError') state('SHA-256 özeti hesaplanamadı.');
  });
}

function state(text, wrong = false) {
  at('check').textContent = text;
  at('check').classList.toggle('wrong', wrong);
}

async function verify(blob, expected, signal) {
  state('SHA-256 özeti hesaplanıyor');
  const found = await digestOf(blob, { signal });
  signal.throwIfAborted();
  at('digest').replaceChildren(...breakable(groupsOf(found)));
  at('digest').hidden = false;
  if (!expected) state('Açılan dosyanın SHA-256 özeti:');
  else if (found === String(expected).toLowerCase()) state('Dosya, kilitlendiği andakiyle aynı. SHA-256 özeti:');
  else state('Dosya, kilitlendiği andakinden farklı. Kullanmadan önce göndericiye sorun. SHA-256 özeti:', true);
}

function save() {
  const url = URL.createObjectURL(file.blob);
  file.urls.push(url);
  const link = Object.assign(document.createElement('a'), { href: url, download: file.name, hidden: true });
  document.body.append(link);
  link.click();
  link.remove();
}

/** The name, the preview, the bytes and their addresses all go. */
function relock() {
  file.leaving.abort();
  for (const url of file.urls) URL.revokeObjectURL(url);
  file = null;
  for (const id of ['name', 'facts', 'columns', 'rows', 'preview-title', 'check', 'digest']) at(id).replaceChildren();
  at('digest').hidden = true;
  at('preview').hidden = true;
  opened.hidden = true;
  locked.hidden = false;
  document.title = 'Kilitli dosya';
  password.focus();
}

function start() {
  at('unopened').remove();
  if (!vaultSupported()) {
    const advice = 'Dosyayı güncel bir Chrome, Edge, Firefox ya da Safari ile açın.';
    return stop('Kilitli dosya', 'Bu tarayıcı kilidi açamıyor. ' + advice);
  }
  if (!readable(locked.dataset.header)) return damaged('Kilidin bilgileri okunamıyor.');
  form.hidden = false;
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    unlock();
  });
  at('reveal').addEventListener('click', () => {
    reveal(password.type === 'password');
    password.focus();
  });
  at('save').addEventListener('click', save);
  at('relock').addEventListener('click', relock);
  // On a touch screen this would only push the page around under the keyboard.
  if (matchMedia('(pointer: fine)').matches) password.focus({ preventScroll: true });
  loaded.then(() => complete() || damaged('Bir bölümü eksik, indirme yarıda kalmış olabilir.'));
}

start();
