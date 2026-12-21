export const $ = (selector) => document.querySelector(selector);
export function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

export function icon(name, source = false) {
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

export function check(value, label) {
  const box = element('input');
  box.type = 'checkbox';
  box.checked = value;
  const wrapper = element('label');
  wrapper.append(box, element('span', label));
  return { box, wrapper };
}

// All counts on the example page are below the grouping threshold. Avoid
// starting the locale formatter until it affects the actual output.
let countFormat;
export const number = (value) =>
  value >= 0 && value < 1000 && Number.isInteger(value)
    ? String(value)
    : (countFormat ??= new Intl.NumberFormat('tr-TR')).format(value);

export function button(name, label, text) {
  const el = element('button');
  el.type = 'button';
  el.title = label;
  el.setAttribute('aria-label', label);
  if (name) el.append(icon(name));
  if (text) el.append(element('span', text));
  return el;
}

export function fieldName(table, column) {
  const label = table.options.hasHeaders ? table.labels[column]?.trim() : '';
  return label ? label.slice(0, 80) : 'Sütun ' + (column + 1);
}
