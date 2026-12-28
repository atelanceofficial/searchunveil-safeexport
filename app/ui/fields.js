// Form pieces used in more than one dialog.
import { h, icon, select } from './dom.js';

export const SEPARATOR = 'Sütunları ayıran işaret';
/** Delimiters a source file can have. */
export const DELIMITERS = [
  ['auto', 'Otomatik'],
  [',', 'Virgül'],
  [';', 'Noktalı virgül'],
  ['\t', 'Sekme'],
  ['|', 'Dikey çizgi'],
  ['lines', 'Ayırma, her satır bir hücre'],
];

/** A labelled select that can be hidden as a whole. */
export function pick(label, options, value, change) {
  const list = select({ label, options, value, change });
  const element = h('label', { class: 'field', for: list.id }, h('span', null, label), h('span', { class: 'select' }, list, icon('down')));
  return { list, element };
}
