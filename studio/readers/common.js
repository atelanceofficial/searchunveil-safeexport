// Normalized tables are internal input. Formula guards, masks and cleanup are
// applied once, later, by the same pipeline as an ordinary user-supplied CSV.
function field(raw) {
  const value = String(raw ?? '');
  if (value.includes('\0')) throw new Error('Bir hücre geçersiz bir sıfır karakteri içeriyor.');
  return /[,"\r\n]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;
}

export function csvWriter() {
  const parts = ['\ufeff'];
  let text = '',
    width,
    count = 0;
  return {
    row(cells) {
      width ??= cells.length;
      if (!width || cells.length !== width) throw new Error('Sütun sayıları farklı.');
      const line = cells.map(field).join(',');
      text += (line || '""') + '\r\n';
      count++;
      if (text.length >= 128 * 1024) {
        parts.push(new Blob([text]));
        text = '';
      }
    },
    finish() {
      if (!count) throw new Error('Bu bölümde okunabilir kayıt bulunamadı.');
      return new Blob([...parts, text], { type: 'text/csv' });
    },
  };
}

// All optional readers run in dedicated workers. Pass only the requested
// bytes from the original File, which also works from an opaque file:// origin.
export function serveReader(read) {
  let nextId = 0;
  const requests = new Map();
  self.onmessage = async ({ data }) => {
    if (data?.channel !== 'safeexport') return;
    if (data.id) {
      requests.get(data.id)?.(data.buffer);
      requests.delete(data.id);
      return;
    }
    const { size, config } = data;
    const range = (start = 0, end = size) => ({
      arrayBuffer: () =>
        new Promise((resolve) => {
          const id = ++nextId;
          requests.set(id, resolve);
          self.postMessage({ channel: 'safeexport', id, start, end });
        }),
    });
    const file = { size, slice: range, ...range() };
    const progress = (done, total, note) => self.postMessage({ channel: 'safeexport', done, total, note });
    try {
      const result = await read(file, config, progress);
      self.postMessage({ channel: 'safeexport', result });
    } catch (error) {
      self.postMessage({
        channel: 'safeexport',
        error:
          error.name === 'RangeError'
            ? 'Bu dönüşüm cihazın kullanılabilir belleğini aşıyor.'
            : 'Bu içerik tablo olarak okunamadı. Dosya bozuk, şifreli veya farklı bir biçimde olabilir.',
      });
    }
  };
}

export async function* chunks(file, encoding, progress) {
  const decoder = new TextDecoder(encoding, { fatal: true });
  const stride = 256 * 1024;
  for (let i = 0; i < file.size; i += stride) {
    const end = Math.min(file.size, i + stride);
    yield decoder.decode(await file.slice(i, end).arrayBuffer(), { stream: end < file.size });
    progress?.(end, file.size);
  }
}
