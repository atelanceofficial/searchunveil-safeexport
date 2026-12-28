// What appears above or beside the page: notes, popovers, dialogs, the side panel and the progress screen.
import { $, $$, controls, h, icon, iconButton, uid, motionless } from './dom.js';
import { percent } from './format.js';

export const wide = matchMedia('(min-width: 1240px) and (min-height: 600px)');
export const narrow = matchMedia('(max-width: 767px)');
/** Too little room for the buttons in the header; the menu of the file takes them in. */
export const tight = matchMedia('(max-width: 767px), (max-height: 599px) and (max-width: 1023px)');

const inSight = (element) => !!element?.isConnected && element.getClientRects().length > 0;
/** The focus goes back to where it came from, or to the table when that is gone. */
const giveBack = (element) => (inSight(element) ? element : $('#grid')).focus({ preventScroll: true });

// Notes

let note = null;
/** Behind an open dialog nobody could read or press a note, so every dialog has a place of its own for them. */
const noteArea = () => $$('dialog.modal[open] > .toasts').at(-1) ?? $('#toasts');
/** One quiet line at the bottom; a second note replaces the first. */
export function toast(text, { action, run, stay = action ? 8000 : 4500 } = {}) {
  note?.close();
  let back = null;
  const element = h(
    'div',
    { class: 'toast' },
    h('span', null, text),
    action && h('button', { type: 'button', onclick: () => (own.close(), run()) }, action),
  );
  let timer = 0;
  const own = {
    close() {
      clearTimeout(timer);
      if (note === own) note = null;
      if (element.contains(document.activeElement)) giveBack(back);
      element.classList.add('gone');
      setTimeout(() => element.remove(), 160);
    },
  };
  const wait = () => (timer = setTimeout(own.close, stay));
  element.onpointerenter = () => clearTimeout(timer);
  element.onpointerleave = wait;
  element.addEventListener('focusin', ({ relatedTarget }) => {
    clearTimeout(timer);
    back = relatedTarget;
  });
  element.addEventListener('focusout', wait);
  noteArea().append(element);
  note = own;
  wait();
  return own;
}
/** On a narrow screen a sheet rises from the place where a note lies. */
const makeRoom = () => narrow.matches && note?.close();

// Popovers

const ENABLED = '.menu-item:not(:disabled)';
let popped = null;
export const closePopover = (back) => popped?.close(back);

/** Opens beside `anchor` (an element or a point); pressing the same anchor again closes it. */
export function popover(anchor, content, { label, labelledby, describedby, menu = false, className = '', onclose } = {}) {
  const again = popped?.anchor === anchor && anchor instanceof Element;
  closePopover();
  if (again) return null;
  makeRoom();
  const element = h(
    'div',
    { class: `popover ${menu ? 'menu' : ''} ${className}`, role: menu ? 'menu' : 'dialog', 'aria-label': label, 'aria-labelledby': labelledby, 'aria-describedby': describedby, tabIndex: -1 },
    content,
  );
  // On a narrow screen this is a sheet with a scrim and a grip; the styles decide, so that turning the device is enough.
  const scrim = h('div', { class: 'scrim popover-scrim', onclick: () => own.close() });
  gripFor(element, () => own.close());
  const trigger = anchor instanceof Element ? anchor : null;
  function place() {
    if (narrow.matches) {
      element.style.translate = '';
      element.style.removeProperty('--origin');
      element.classList.remove('above');
      return;
    }
    // What opened it may be out of sight in this layout; the output strip is always there.
    const box = trigger ? (inSight(trigger) ? trigger : $('#export')).getBoundingClientRect() : { left: anchor.x, top: anchor.y, bottom: anchor.y };
    const edge = Math.round($('#main').getBoundingClientRect().left);
    const { offsetWidth: w, offsetHeight: tall } = element;
    const x = Math.max(12, edge - 16, Math.min(innerWidth - w - edge, box.left - 16));
    const below = box.bottom + 8;
    const fits = below + tall <= innerHeight - 12;
    const y = fits ? below : Math.max(12, box.top - 8 - tall >= 12 ? box.top - 8 - tall : innerHeight - 12 - tall);
    element.style.translate = `${Math.round(x)}px ${Math.round(y)}px`;
    element.style.setProperty('--origin', `${Math.round(box.left - x + 12)}px ${fits ? '0' : '100%'}`);
    element.classList.toggle('above', !fits);
  }
  const outside = (event) => {
    if (!element.contains(event.target) && !trigger?.contains(event.target)) own.close(false);
  };
  const escape = (event) => {
    event.stopPropagation();
    event.preventDefault();
    own.close();
  };
  /** From the last control on to the first: what lies behind is covered or has nothing to do with this. */
  function around(event) {
    const all = controls(element).filter(({ tabIndex }) => tabIndex >= 0);
    const edge = event.shiftKey ? all[0] : all.at(-1);
    if (document.activeElement !== edge && element !== document.activeElement) return;
    if (document.activeElement === element && !event.shiftKey) return;
    event.preventDefault();
    (event.shiftKey ? all.at(-1) : all[0])?.focus();
  }
  const keys = (event) => {
    if (event.key === 'Escape') escape(event);
    else if (event.key === 'Tab') menu ? own.close() : around(event);
    else if (menu && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const items = $$(ENABLED, element);
      const at = items.indexOf(document.activeElement);
      const next = { ArrowDown: (at + 1) % items.length, ArrowUp: (Math.max(at, 0) - 1 + items.length) % items.length, Home: 0, End: items.length - 1 };
      items[next[event.key]]?.focus();
    }
  };
  // The focus may stand on what opened this, or have been taken elsewhere.
  const beside = (event) => event.key === 'Escape' && !element.contains(event.target) && escape(event);
  const strayed = ({ target }) => target instanceof Element && !element.contains(target) && !trigger?.contains(target) && own.close(false);
  const own = {
    anchor,
    element,
    place,
    close(back = true) {
      if (popped !== own) return;
      popped = null;
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', beside, true);
      document.removeEventListener('focusin', strayed);
      removeEventListener('resize', place);
      const held = element.contains(document.activeElement);
      if (narrow.matches) slideOut(element, scrim);
      else for (const part of [scrim, element]) part.remove();
      trigger?.setAttribute('aria-expanded', 'false');
      onclose?.();
      if (back && held) giveBack(trigger);
    },
  };
  element.onkeydown = keys;
  popped = own;
  // Inside a dialog the popover has to join it, or it would lie underneath.
  (trigger?.closest('dialog') ?? document.body).append(scrim, element);
  trigger?.setAttribute('aria-expanded', 'true');
  place();
  const target = element.querySelector('[data-focus]') ?? (menu ? element.querySelector(ENABLED) : null) ?? element;
  target.focus({ preventScroll: true });
  if (target.matches('input')) target.select();
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', beside, true);
  document.addEventListener('focusin', strayed);
  addEventListener('resize', place);
  return own;
}

/** Lines for a menu: `[icon, title, run, { note, checked, disabled }]`, or null for a dividing line. */
export function menuItems(lines) {
  const kept = lines.filter((line) => line === null || Array.isArray(line));
  return kept.filter((line, i) => line || (i && kept[i - 1] && kept.slice(i).some(Boolean))).map((line) => {
    if (!line) return h('div', { class: 'menu-line', role: 'separator' });
    const [name, title, run, { note: small, checked, disabled } = {}] = line;
    return h(
      'button',
      {
        type: 'button',
        class: 'menu-item',
        role: checked === undefined ? 'menuitem' : 'menuitemradio',
        'aria-checked': checked === undefined ? undefined : String(checked),
        disabled,
        onclick() {
          closePopover();
          run();
        },
      },
      name && icon(name),
      h('span', null, title, small && h('small', null, small)),
      checked && icon('check'),
    );
  });
}

// Dialogs

/** `guard()` may return true to keep the dialog open. */
export function modal({ title, body, foot, className = '', guard, onclose }) {
  closePopover();
  const id = uid('title');
  const heading = h('h2', { id }, title);
  const content = h('div', { class: 'modal-body' }, body);
  const actions = h('div', { class: 'modal-foot', hidden: !foot }, foot ?? []);
  const element = h(
    'dialog',
    { class: 'modal ' + className, 'aria-labelledby': id },
    h('div', { class: 'modal-head' }, heading, iconButton('close', 'Kapat', { onclick: () => own.close() })),
    content,
    actions,
    h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }),
  );
  const own = {
    element,
    body: content,
    foot: actions,
    title: heading,
    close(force) {
      if (!element.open || (!force && guard?.())) return;
      element.style.transform = '';
      // What was said last stays readable after the dialog is gone.
      $('#toasts').append(...$$(':scope > .toasts > *', element));
      element.close();
      setTimeout(() => element.remove(), 260);
      onclose?.();
    },
    fill(next, buttons) {
      content.replaceChildren(...[next].flat().filter(Boolean));
      if (buttons) {
        actions.replaceChildren(...buttons.filter(Boolean));
        actions.hidden = !actions.children.length;
      }
    },
  };
  element.addEventListener('cancel', (event) => {
    event.preventDefault();
    own.close();
  });
  let pressed = false;
  element.onpointerdown = (event) => (pressed = event.target === element);
  element.onclick = (event) => {
    if (pressed && event.target === element) own.close();
  };
  gripFor(element, () => own.close());
  document.body.append(element);
  element.showModal();
  element.querySelector('[data-focus]')?.focus({ preventScroll: true });
  return own;
}

/** Resolves true only when the person chose the action itself. `more` is a control that belongs to the question. */
export function confirm({ title, text, more, action, cancel = 'Vazgeç' }) {
  return new Promise((resolve) => {
    let answer = false;
    const own = modal({
      title,
      className: 'small',
      body: [h('p', null, text), more].filter(Boolean),
      foot: [
        h('button', { type: 'button', class: 'line-button', onclick: () => own.close() }, cancel),
        h('button', { type: 'button', class: 'solid-button', data: { focus: '' }, onclick: () => ((answer = true), own.close()) }, action),
      ],
      onclose: () => resolve(answer),
    });
  });
}

// The side panel works beside the table; on small screens it slides over it.

let shown = null;
/** A drawer or a sheet covers the page; nothing under it may take the focus. */
function cover() {
  for (const part of $$('.skip, .top, #main, #status, #export')) part.inert = !!shown && !wide.matches;
}
wide.addEventListener('change', cover);
export const openPanel = () => shown;
export function closePanel() {
  shown?.close();
}
/** `key` names the panel, so that its button can close it again. */
export function panel({ key, title, intro, body, foot, opener, onclose }) {
  const aside = $('#panel');
  const back = opener ?? shown?.back ?? document.activeElement;
  shown?.close(false);
  closePopover();
  makeRoom();
  const id = uid('title');
  const heading = h('h2', { id, tabIndex: -1 }, title);
  const lead = h('p', null, intro ?? '');
  const content = h('div', { class: 'panel-body' }, body);
  const grip = h('div', { class: 'panel-grip', 'aria-hidden': 'true' });
  const scrim = h('div', { class: 'scrim panel-scrim', onclick: () => own.close() });
  aside.setAttribute('aria-labelledby', id);
  aside.replaceChildren(
    grip,
    h('div', { class: 'panel-head' }, heading, lead),
    iconButton('close', 'Paneli kapat', { class: 'icon-button panel-close', onclick: () => own.close() }),
    content,
    ...(foot ? [h('div', { class: 'panel-foot' }, foot)] : []),
  );
  aside.hidden = false;
  aside.style.transform = '';
  document.body.append(scrim);
  document.body.classList.add('paneled');
  document.body.dataset.panel = key;
  const own = {
    key,
    back,
    body: content,
    intro: lead,
    title: heading,
    refresh: null,
    close(focus = true) {
      if (shown !== own) return;
      const { activeElement } = document;
      const held = aside.contains(activeElement) || activeElement === document.body;
      shown = null;
      cover();
      aside.style.transform = '';
      aside.hidden = true;
      if (wide.matches) aside.replaceChildren();
      // A drawer or a sheet keeps its content until it has slid out.
      else setTimeout(() => shown || aside.replaceChildren(), 260);
      fadeOut(scrim);
      document.body.classList.remove('paneled');
      delete document.body.dataset.panel;
      onclose?.();
      dispatchEvent(new Event('panel'));
      if (focus && held) giveBack(back);
    },
  };
  aside.onkeydown = (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    own.close();
  };
  dragAway(aside, grip, () => own.close());
  shown = own;
  cover();
  dispatchEvent(new Event('panel'));
  heading.focus({ preventScroll: true });
  return own;
}

function fadeOut(element) {
  if (wide.matches || motionless.matches) return element.remove();
  element.style.pointerEvents = 'none';
  element.animate({ opacity: [1, 0] }, { duration: 200, fill: 'forwards' }).finished.finally(() => element.remove());
}
function slideOut(sheet, scrim) {
  fadeOut(scrim);
  if (motionless.matches) return sheet.remove();
  sheet.inert = true;
  sheet
    .animate({ transform: [sheet.style.transform || 'none', 'translateY(100%)'] }, { duration: 200, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' })
    .finished.finally(() => sheet.remove());
}
function gripFor(sheet, close) {
  const grip = h('div', { class: 'panel-grip', 'aria-hidden': 'true' });
  sheet.prepend(grip);
  dragAway(sheet, grip, close);
}
/** A sheet can be pulled down; it follows the finger and springs back when released too early. */
function dragAway(sheet, grip, close) {
  let from = 0;
  let at = 0;
  let speed = 0;
  let before = 0;
  let frame = 0;
  const put = (y) => (sheet.style.transform = y ? `translateY(${y}px)` : '');
  grip.onpointerdown = (event) => {
    cancelAnimationFrame(frame);
    grip.setPointerCapture(event.pointerId);
    sheet.style.transition = 'none';
    from = event.clientY - at;
    before = event.timeStamp;
    speed = 0;
    grip.onpointermove = (move) => {
      const raw = move.clientY - from;
      const next = raw < 0 ? raw / 6 : raw;
      speed = 0.7 * speed + (0.3 * (next - at)) / Math.max(1, move.timeStamp - before);
      before = move.timeStamp;
      put((at = next));
    };
  };
  grip.onpointerup = grip.onpointercancel = () => {
    grip.onpointermove = null;
    if (at > sheet.offsetHeight / 3 || speed > 0.6) {
      // The dragged position is where the way out begins.
      sheet.getBoundingClientRect();
      sheet.style.transition = '';
      close();
      if (!sheet.isConnected || sheet.hidden || sheet.inert || sheet.open === false) return void (at = 0);
      // Something unsaved is in there: the sheet comes back.
      sheet.style.transition = 'none';
    }
    let last = performance.now();
    const step = (now) => {
      const dt = Math.min(32, now - last);
      last = now;
      speed += (-at * 0.00045 - speed * 0.036) * dt;
      at += speed * dt;
      if (Math.abs(at) < 0.3 && Math.abs(speed) < 0.01) {
        sheet.style.transition = '';
        return put((at = 0));
      }
      put(at);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  };
}

// Progress

let running = null;
/** Runs `work({ signal, progress })`; the screen appears only when the work takes noticeable time. */
export async function busy(title, work, { onprogress } = {}) {
  running?.abort();
  const controller = (running = new AbortController());
  const detail = h('p', null, '');
  const bar = h('i');
  const early = h('div', { class: 'busy-rows', 'aria-hidden': 'true', hidden: true });
  const element = h(
    'dialog',
    { class: 'busy', 'aria-label': title },
    h(
      'div',
      { class: 'busy-box' },
      h('h2', null, title),
      detail,
      h('div', { class: 'busy-line', role: 'progressbar', 'aria-label': title }, bar),
      h('button', { type: 'button', class: 'line-button', onclick: () => controller.abort() }, 'Durdur'),
      early,
    ),
  );
  element.addEventListener('cancel', (event) => {
    event.preventDefault();
    controller.abort();
  });
  /** The first rows of a large file, there to recognise it by. */
  const preview = ({ cells, redacted }) => {
    early.replaceChildren(...cells.map((row) => h('div', null, ...row.map((text) => h('span', null, text)))), redacted ? h('small', null, 'Kişisel görünen değerler bu önizlemede gizlendi.') : '');
    early.hidden = false;
  };
  let share = 0;
  const timer = setTimeout(() => {
    document.body.append(element);
    element.showModal();
  }, 220);
  const progress = (done, total, text) => {
    share = total ? Math.min(1, done / total) : 0;
    bar.style.transform = `scaleX(${share.toFixed(4)})`;
    bar.parentNode.setAttribute('aria-valuenow', Math.round(share * 100));
    detail.textContent = [text, share ? percent(share) : ''].filter(Boolean).join(' · ');
    onprogress?.(share, text);
  };
  try {
    return await work({ signal: controller.signal, progress, preview });
  } finally {
    clearTimeout(timer);
    if (element.open) element.close();
    element.remove();
    if (running === controller) running = null;
  }
}
