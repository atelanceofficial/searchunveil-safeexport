// Small helpers for building the page. Text always goes in as text, never as markup.
import { ICONS } from './icons.js';

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

/** h('button', { class: 'tool', onclick: run, 'aria-label': 'Aç' }, icon('plus'), 'Aç') */
export function h(tag, props, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (name === 'class') element.className = value;
    else if (name === 'style') Object.assign(element.style, value);
    else if (name === 'data') Object.assign(element.dataset, value);
    else if (name.startsWith('on')) element[name] = value;
    else if (name in element && typeof value !== 'string') element[name] = value;
    else element.setAttribute(name, value === true ? '' : value);
  }
  element.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return element;
}

const SVG = 'http://www.w3.org/2000/svg';
export function svg(tag, attributes, ...children) {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes ?? {})) element.setAttribute(name, value);
  element.append(...children);
  return element;
}
export function icon(name, size = 20) {
  const drawing = svg('svg', { viewBox: '0 0 20 20', width: size, height: size, 'aria-hidden': 'true', class: 'icon' });
  for (const part of ICONS[name].split('|')) {
    const solid = part.startsWith('*');
    drawing.append(svg('path', { d: solid ? part.slice(1) : part, ...(solid && { class: 'solid' }) }));
  }
  return drawing;
}
/** The mark of a settled cell: a closed ring. */
export const ring = () =>
  svg('svg', { viewBox: '0 0 10 10', width: 9, height: 9, 'aria-hidden': 'true', class: 'ring' }, svg('circle', { cx: 5, cy: 5, r: 3.9 }));

/** Safari learned `checkVisibility` in 17.4. */
export const isShown = (element) => element.checkVisibility?.() ?? element.getClientRects().length > 0;
const CONTROLS = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]';
export const controls = (root) => [...root.querySelectorAll(CONTROLS)].filter(isShown);
const groupOf = (element) => element.closest('[role="radiogroup"], [role="group"]')?.getAttribute('aria-label') ?? '';
/**
 * Draws the inside of `root` again and gives the focus back to the control that had it. It is found by its `data-key`
 * and its group; one without a key, or one that is gone, by its place among the others. With nothing left to press the
 * focus goes to `fallback`.
 */
export function redraw(root, draw, fallback = root) {
  const held = root.contains(document.activeElement) ? document.activeElement : null;
  if (!held) return draw();
  const { key } = held.dataset;
  const group = groupOf(held);
  const at = controls(root).indexOf(held);
  const result = draw();
  if (held.isConnected && isShown(held) && !held.disabled) return result;
  const all = controls(root);
  const same = key !== undefined && all.find((element) => element.dataset.key === key && groupOf(element) === group);
  (same || all[Math.min(Math.max(0, at), all.length - 1)] || fallback).focus({ preventScroll: true });
  return result;
}
/** Whether a key press here belongs to a text that is being written. */
export const isWriting = (target) =>
  !!target.closest?.('textarea, [contenteditable], input:not([type="checkbox"], [type="radio"], [type="range"], [type="button"], [type="file"])');

export const iconButton = (name, label, props) =>
  h('button', { type: 'button', class: 'icon-button', 'aria-label': label, title: label, data: { key: label }, ...props }, icon(name));

let serial = 0;
export const uid = (prefix) => `${prefix}-${++serial}`;

/** A switch with a label and an optional explanation; `change(on)` runs when a person flips it. */
export function toggle({ label, note, on, disabled, change, id }) {
  const box = h('input', { type: 'checkbox', role: 'switch', class: 'switch', id: id ?? uid('switch'), disabled, data: { key: label } });
  box.checked = !!on;
  box.onchange = () => change?.(box.checked);
  const text = h('label', { for: box.id, class: 'switch-text' }, h('span', null, label), note && h('small', null, note));
  return { box, element: h('div', { class: 'switch-row' }, text, box) };
}

/** A row of words where one is chosen. Arrow keys move and choose, as with radio buttons. */
export function choice({ label, options, value, change, class: name = '' }) {
  const group = h('div', { class: 'choice ' + name, role: 'radiogroup', 'aria-label': label });
  const buttons = options.map(([key, title, note]) =>
    h('button', { type: 'button', role: 'radio', title: note, data: { key }, onclick: () => pick(key, true) }, title),
  );
  function show(next) {
    value = next;
    const known = options.some(([key]) => key === next);
    for (const [i, button] of buttons.entries()) {
      const chosen = options[i][0] === next;
      button.setAttribute('aria-checked', chosen);
      button.tabIndex = chosen || (!known && !i) ? 0 : -1;
    }
  }
  function pick(next, report) {
    if (next === value) return;
    show(next);
    if (report) change(next);
  }
  group.onkeydown = (event) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const free = buttons.filter((button) => !button.disabled);
    const next = free[(free.indexOf(document.activeElement) + step + free.length) % free.length];
    next.focus();
    pick(options[buttons.indexOf(next)][0], true);
  };
  group.append(...buttons);
  show(value);
  return { element: group, show, buttons };
}

export function select({ label, options, value, change, id }) {
  const list = h('select', { id: id ?? uid('select'), 'aria-label': label, data: { key: label } });
  for (const option of options)
    if (Array.isArray(option[1])) {
      const group = h('optgroup', { label: option[0] });
      group.append(...option[1].map(([key, title]) => new Option(title, key)));
      list.append(group);
    } else list.append(new Option(option[1], option[0]));
  if (value !== undefined) list.value = value;
  list.onchange = () => change?.(list.value);
  return list;
}

export const motionless = matchMedia('(prefers-reduced-motion: reduce)');
/** Resolves after the browser had a chance to paint. */
export const painted = () =>
  new Promise((resolve) => {
    if (document.hidden) setTimeout(resolve);
    else requestAnimationFrame(() => setTimeout(resolve));
  });
export function debounce(run, wait) {
  let timer = 0;
  const later = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(run, wait, ...args);
  };
  later.cancel = () => clearTimeout(timer);
  return later;
}
