// Runs the readers in Node, without a page around them.
import { detectDelimiter, parseRows } from '../../app/engine/csv.js';
import { sniff } from '../../app/engine/files.js';
import { prepare } from '../../app/readers/host.js';

export const file = (body, name) => new File([body], name);

/** Runs a reader the way its worker does. */
let bytes;
let answered;
globalThis.self = {
  postMessage: (data) => (data.id ? self.onmessage({ data: { channel: 'safeexport', id: data.id, buffer: bytes.slice(data.start, data.end).buffer } }) : !data.total && answered(data)),
};
const readers = {};
for (const name of ['documents', 'excel']) {
  await import(`../../app/readers/${name}.js`);
  readers[name] = self.onmessage;
}
/** The rows of a file, with what its reader tells about them, or the question it asks. */
export async function open(body, name, choice) {
  const own = file(body, name);
  const info = await sniff(own);
  if (info.kind === 'table') {
    const list = await (await prepare(own, {}, info)).file.text();
    return parseRows(list, detectDelimiter(list, info.delimiter));
  }
  return read(own, info, choice);
}
async function read(own, info, choice) {
  bytes = new Uint8Array(await own.arrayBuffer());
  self.onmessage = readers[info.kind === 'excel' ? 'excel' : 'documents'];
  const done = new Promise((resolve) => (answered = resolve));
  self.onmessage({ data: { channel: 'safeexport', size: bytes.length, config: { ...info, choice } } });
  const { result, error } = await done;
  if (error) throw new Error(error);
  if (result.next === 'excel') return read(own, { kind: 'excel' }, choice);
  if (!result.blob) return result;
  const rows = parseRows((await result.blob.text()).replace(/^\ufeff/, ''), ',');
  const about = { ...(result.formulas && { formulas: result.formulas }), ...(result.hidden && { hidden: result.hidden }), ...(result.notes?.length && { notes: result.notes.map(({ note, done }) => note || done) }) };
  return Object.keys(about).length ? { rows, ...about } : rows;
}
