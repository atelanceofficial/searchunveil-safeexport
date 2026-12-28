// Starts the embedded format readers. Each one runs in its own worker and only ever sees the bytes it asks for.
import { isDirect, sniff, toUtf8 } from '../engine/files.js';
import { fromHeadings } from '../engine/headings.js';

/** The readers stand at the end of the page. On a slow connection a file can be chosen before they have arrived. */
function arrived(signal) {
  if (document.readyState !== 'loading') return undefined;
  return new Promise((resolve, reject) => {
    document.addEventListener('DOMContentLoaded', resolve, { once: true });
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
}

const TOO_OLD =
  'Tarayıcınız bu dosya türünü okuyamıyor. Tarayıcınızı güncelleyin ya da dosyayı CSV olarak kaydedip açın.';

async function unpack(name) {
  try {
    const packed = Uint8Array.from(atob(document.getElementById('reader-' + name).textContent), (char) => char.charCodeAt(0));
    const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'));
    return await new Response(stream, { headers: { 'Content-Type': 'text/javascript' } }).blob();
  } catch {
    throw new Error('Bu dosya türü şu an açılamıyor. Sayfayı yenileyip yeniden deneyin.');
  }
}

async function start(name, signal) {
  if (!globalThis.Worker || !globalThis.DecompressionStream) throw new Error(TOO_OLD);
  await arrived(signal);
  const code = await unpack(name);
  signal?.throwIfAborted();
  const url = URL.createObjectURL(code);
  try {
    return { worker: new Worker(url), url };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

async function read(name, file, config, { signal, progress }) {
  const { worker, url } = await start(name, signal);
  let stop;
  try {
    return await new Promise((resolve, reject) => {
      signal?.throwIfAborted();
      stop = () => reject(signal.reason);
      signal?.addEventListener('abort', stop, { once: true });
      const failed = () => reject(new Error('Dosya okunmaya başlanamadı. Yeniden deneyin.'));
      worker.onerror = (event) => {
        event.preventDefault();
        failed();
      };
      worker.onmessageerror = failed;
      worker.onmessage = async ({ data }) => {
        if (data?.channel !== 'safeexport') return;
        try {
          signal?.throwIfAborted();
          if (data.id) {
            const { start: from, end: to, id } = data;
            if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || from > to || to > file.size)
              throw new Error('Dosyanın bir bölümü okunamadı. Yeniden deneyin.');
            const buffer = await file.slice(from, to).arrayBuffer();
            if (buffer.byteLength !== to - from) throw new Error('Dosyanın bir bölümü okunamadı. Yeniden deneyin.');
            signal?.throwIfAborted();
            worker.postMessage({ channel: 'safeexport', id, buffer }, [buffer]);
          } else if (data.total) progress?.(data.done, data.total, data.note);
          else if (data.error) reject(new Error(data.error));
          else resolve(data.result);
        } catch (error) {
          reject(error);
        }
      };
      worker.postMessage({ channel: 'safeexport', size: file.size, config });
    });
  } finally {
    signal?.removeEventListener('abort', stop);
    worker.terminate();
    URL.revokeObjectURL(url);
  }
}

async function unzipSingle(file, choice, { signal, progress }) {
  const name = file.name.replace(/\.(gz|gzip)$/i, '') || 'Veri';
  const result = { choices: [name], choice, archive: true };
  if (choice === undefined || choice === null) return result;
  if (!globalThis.DecompressionStream) throw new Error(TOO_OLD);
  let done = 0;
  const count = new TransformStream({
    transform(chunk, controller) {
      done += chunk.byteLength;
      progress?.(done, file.size, 'Sıkıştırılmış dosya açılıyor');
      controller.enqueue(chunk);
    },
  });
  try {
    const stream = file.stream().pipeThrough(count).pipeThrough(new DecompressionStream('gzip'), { signal });
    return { ...result, member: await new Response(stream).blob(), name };
  } catch {
    signal?.throwIfAborted();
    throw new Error('Sıkıştırılmış dosya açılamadı. Bozuk ya da bu cihazın belleği için çok büyük olabilir.');
  }
}

async function openMember(file, info, { member, name, choices, choice }, run) {
  const inner = new File([member], name.split(/[\\/]/).at(-1), { lastModified: file.lastModified });
  const own = await sniff(inner, run.signal);
  if (!['table', 'lines', 'xml', 'json', 'jsonl'].includes(own.kind))
    throw new Error('Arşivdeki bu dosya buradan açılamıyor. Dosyayı arşivden çıkarıp ayrı olarak açın.');
  const result = await prepare(inner, run, own);
  if (!result.file) throw new Error(result.issue || 'Bu dosyada birden çok tablo var. Seçim yapmak için dosyayı arşivden çıkarıp ayrı olarak açın.');
  const converted = new File([result.file], file.name, { type: result.file.type, lastModified: file.lastModified });
  return { ...result, file: converted, info, choices, choice, archive: true, converted: true, mark: own.mark };
}

/** Turns any supported file into delimited UTF-8 text the engine can stream. */
export async function prepare(file, run = {}, info, choice) {
  info ??= await sniff(file, run.signal);
  const { kind, encoding, delimiter } = info;
  if (kind === 'media' || kind === 'binary') return { info, issue: info.issue };
  if (isDirect(info)) {
    const text = await toUtf8(file, encoding, run);
    // A line without a delimiter is a text, or the title of the table that begins below it.
    const isTitle = info.isUnsure && (await fromHeadings(text, 'auto', run))?.isEven;
    return isTitle ? { info: { ...info, kind: 'table', delimiter: 'auto' }, file: text, delimiter: 'auto' } : { info, file: text, delimiter };
  }
  const reader = { zip: 'documents', xml: 'documents', web: 'documents', dif: 'documents', jsonl: 'json' }[kind] ?? kind;
  const result =
    kind === 'gzip' ? await unzipSingle(file, choice, run) : await read(reader, file, { kind, encoding, choice }, run);
  if (result.member) return openMember(file, info, result, run);
  if (result.next === 'excel') return prepare(file, run, { kind: 'excel' }, choice);
  const { blob, choices, issue, archive, known, hidden, formulas, top, notes } = result;
  return {
    file: blob && new File([blob], file.name, { type: 'text/csv', lastModified: file.lastModified }),
    info,
    delimiter: ',',
    choices,
    choice: result.choice,
    issue,
    archive,
    known,
    hidden,
    formulas,
    top,
    /** What was left out or could not be read: `{ note, done }`, as a sentence for now and as a fact for later. */
    notes,
    converted: true,
  };
}
