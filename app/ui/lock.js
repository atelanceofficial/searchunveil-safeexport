// Asks for the password a locked file will open with.
import { passwordBits, suggestPassword } from '../engine/vault.js';
import { h, iconButton } from './dom.js';
import { popover, toast } from './layers.js';
import { NO_CLIPBOARD, copyText } from './save.js';

function strength(bits) {
  if (!bits) return 'Alıcı dosyayı bu parolayla açar.';
  if (bits < 28) return 'Zayıf: kısa sürede denenerek bulunabilir.';
  if (bits < 44) return 'Orta: daha uzun bir parola seçin.';
  return 'Güçlü.';
}

/** `done({ password, hint })` runs once a password has been accepted; `cancel()` when it was closed without one. */
export function askPassword(anchor, { current, done, cancel }) {
  let accepted = false;
  // A suggestion is longer than one line on small screens, and it has to be read before it is passed on.
  const password = h('textarea', {
    rows: 1,
    class: 'input password',
    enterkeyhint: 'done',
    autocomplete: 'off',
    autocapitalize: 'none',
    spellcheck: false,
    'aria-label': 'Parola',
    placeholder: 'Parola',
    data: { focus: '' },
  });
  password.value = current?.password ?? '';
  const note = h('p', { class: 'quiet-note', role: 'status' });
  const say = () => {
    password.style.height = 'auto';
    password.style.height = `${password.scrollHeight}px`;
    const bits = passwordBits(password.value);
    note.textContent = strength(bits);
    note.classList.toggle('issue', bits > 0 && bits < 28);
    ready.disabled = !password.value;
    copy.disabled = !password.value;
  };
  password.oninput = () => {
    if (/[\r\n]/.test(password.value)) password.value = password.value.replace(/[\r\n]+/g, '');
    say();
  };
  password.onkeydown = (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    form.requestSubmit();
  };
  const suggest = h(
    'button',
    {
      type: 'button',
      class: 'link',
      onclick() {
        password.value = suggestPassword(6);
        say();
      },
    },
    'Parola öner',
  );
  const copy = iconButton('copy', 'Parolayı kopyala', {
    onclick: async () => toast((await copyText(password.value)) ? 'Parola kopyalandı' : NO_CLIPBOARD),
  });
  const hint = h('input', { type: 'text', class: 'input', maxlength: 200, placeholder: 'İsteğe bağlı', autocomplete: 'off', 'aria-describedby': 'hint-note' });
  hint.value = current?.hint ?? '';
  const ready = h('button', { class: 'line-button' }, 'Parolayı kullan');
  const form = h(
    'form',
    {
      class: 'stack',
      onsubmit(event) {
        event.preventDefault();
        if (!password.value) return;
        accepted = true;
        own.close();
        done({ password: password.value, hint: hint.value.trim() });
      },
    },
    h('h3', { class: 'popover-title' }, 'Parola ile kilitle'),
    h('p', { class: 'quiet-note' }, 'Dosya, herhangi bir tarayıcıda parolayla açılan tek bir sayfaya dönüşür.'),
    h('div', { class: 'field-row' }, password, copy),
    h('div', { class: 'between' }, note, suggest),
    h('label', { class: 'field' }, h('span', null, 'Alıcıya görünecek not'), hint),
    h('p', { class: 'quiet-note under', id: 'hint-note' }, 'Bu notu parolayı bilmeyenler de okur.'),
    h('p', { class: 'quiet-note' }, 'Parolayı dosyadan ayrı bir yoldan iletin. Unutulursa dosya açılamaz.'),
    ready,
  );
  const own = popover(anchor, form, { label: 'Parola ile kilitle', className: 'lock-form', onclose: () => !accepted && cancel?.() });
  say();
  return own;
}
