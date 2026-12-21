import { inspectFile } from './intake.js';
import { READ_SIZE } from './import.js';

async function getWorker(name, signal) {
  const embedded = document.getElementById('reader-' + name);
  if (!embedded) {
    if (location.protocol === 'file:') throw new Error('Okuyucu henüz hazır değil. Tekrar deneyin.');
    return { worker: new Worker(new URL(READER_PATHS[name], document.baseURI)) };
  }
  const packed = Uint8Array.from(atob(embedded.textContent), (c) => c.charCodeAt(0));
  const source = new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'));
  const blob = await new Response(source, { headers: { 'Content-Type': 'text/javascript' } }).blob();
  signal?.throwIfAborted();
  const url = URL.createObjectURL(blob);
  try {
    return { worker: new Worker(url), url };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

async function decode(name, file, config, { signal, progress }) {
  const { worker, url } = await getWorker(name, signal);
  let abort;
  try {
    return await new Promise((resolve, reject) => {
      signal?.throwIfAborted();
      abort = () => reject(signal.reason);
      signal?.addEventListener('abort', abort, { once: true });
      const unavailable = () =>
        reject(new Error('Biçim okuyucusu başlatılamadı. Tekrar deneyin veya çevrimdışı sürümü açın.'));
      worker.onerror = (event) => {
        event.preventDefault();
        unavailable();
      };
      worker.onmessageerror = unavailable;
      worker.onmessage = async ({ data }) => {
        if (data?.channel !== 'safeexport') return;
        try {
          signal?.throwIfAborted();
          if (data.id) {
            const { start, end, id } = data;
            if (
              !Number.isSafeInteger(start) ||
              !Number.isSafeInteger(end) ||
              start < 0 ||
              start > end ||
              end > file.size
            )
              throw new Error('Geçersiz okuma aralığı.');
            const buffer = await file.slice(start, end).arrayBuffer();
            if (buffer.byteLength !== end - start) throw new Error('Dosya eksik okundu.');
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
    signal?.removeEventListener('abort', abort);
    worker.terminate();
    if (url) URL.revokeObjectURL(url);
  }
}

export async function convertText(file, encoding, { signal, progress } = {}) {
  if (encoding === 'utf-8') return file;
  const chunks = [];
  const decoder = new TextDecoder(encoding, { fatal: true });
  for (let pos = 0; pos < file.size; pos += READ_SIZE) {
    signal?.throwIfAborted();
    const end = Math.min(file.size, pos + READ_SIZE);
    const data = await file.slice(pos, end).arrayBuffer();
    if (data.byteLength !== end - pos) throw new Error('Dosya eksik okundu.');
    const text = decoder.decode(data, { stream: end < file.size });
    chunks.push(new Blob([text]));
    progress?.(end, file.size);
  }
  return new File(chunks, file.name, { type: 'text/plain', lastModified: file.lastModified });
}

export function isSimple(info) {
  return ['table', 'lines', 'binary', 'media'].includes(info.kind);
}

// Never expand a general archive as a side effect of inspecting its name.
// The native gzip stream starts only when the user confirms the selection.
async function gzip(file, choice, { signal, progress }) {
  const name = file.name.replace(/\.(gz|gzip)$/i, '') || 'Veri';
  const meta = { choices: [name], choice, archive: true };
  if (choice == null) return meta;
  let done = 0;
  try {
    const stream = file
      .stream()
      .pipeThrough(
        new TransformStream({
          transform(chunk, controller) {
            done += chunk.byteLength;
            progress?.(done, file.size, 'GZIP açılıyor');
            controller.enqueue(chunk);
          },
        }),
      )
      .pipeThrough(new DecompressionStream('gzip'), { signal });
    return { ...meta, member: await new Response(stream).blob(), name };
  } catch {
    signal?.throwIfAborted();
    throw new Error('GZIP içeriği açılamadı. Dosyayı ve kullanılabilir alanı kontrol edin.');
  }
}

async function memberSource(file, info, result, context) {
  const { member, name, choices, choice } = result;
  const inner = new File([member], name.split(/[\\/]/).at(-1), { lastModified: file.lastModified });
  const type = await inspectFile(inner, context.signal);
  // No recursion into archives, native viewers, scripts or executable content.
  if (!['table', 'lines', 'xml', 'json', 'jsonl'].includes(type.kind))
    throw new Error('Bu arşiv öğesinden metin alınamadı. Dosyayı ayrı olarak açın.');
  const parsed = await prepareSource(inner, context, type);
  if (!parsed.file) throw new Error(parsed.issue || 'Kayıt grubunu seçmek için bu dosyayı ayrı olarak açın.');
  const source = new File([parsed.file], file.name, {
    type: parsed.file.type,
    lastModified: file.lastModified,
  });
  return { ...parsed, file: source, info, choices, choice, archive: true, converted: true, bom: type.bom };
}

// All UI entry points use this same route. Single and merged sources keep
// their original display names. The interim CSV is local, never a download.
export async function prepareSource(file, context = {}, info, choice) {
  info ??= await inspectFile(file, context.signal);
  const { kind, encoding, delimiter } = info;
  if (kind === 'media' || kind === 'binary') return { info };
  if (isSimple(info)) return { info, file: await convertText(file, encoding, context), delimiter };
  const name = { zip: 'documents', xml: 'documents', jsonl: 'json' }[kind] ?? kind;
  const result =
    kind === 'gzip'
      ? await gzip(file, choice, context)
      : await decode(name, file, { kind, encoding, choice }, context);
  if (result.member) return memberSource(file, info, result, context);
  if (result.next === 'excel') return prepareSource(file, context, { kind: 'excel' }, choice);
  const { blob, choices, issue, archive } = result;
  const normalized =
    blob && new File([blob], file.name, { type: 'text/csv', lastModified: file.lastModified });
  return {
    file: normalized,
    info,
    delimiter: ',',
    choices,
    choice: result.choice,
    issue,
    archive,
    converted: true,
  };
}
