import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const read = (file) => readFile(new URL('../dist/' + file, import.meta.url));
const readerFile = /^(excel|pdf|documents|json)-[a-f0-9]{20}\.js$/;

export async function studioHandler() {
  const [html, portable, manifest] = await Promise.all([
    read('index.html'),
    read('SafeExport.html'),
    read('readers.json'),
  ]);
  const readers = new Map();
  for (const path of Object.values(JSON.parse(manifest))) {
    if (!readerFile.test(path)) throw new Error('Invalid reader path');
    const contents = await read(path);
    const id = createHash('sha256').update(contents).digest('hex').slice(0, 20);
    if (!path.endsWith('-' + id + '.js') || !html.includes(path)) throw new Error('Inconsistent build');
    readers.set(path, contents);
  }
  return documentHandler(html, portable, readers);
}

function representation(bytes, kind) {
  const worker = kind === 'worker';
  const policy = worker
    ? "default-src 'none'"
    : bytes.toString('utf8', 0, 2048).match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
  if (!policy) throw new Error('Missing SafeExport document policy. Rebuild with npm run offline.');
  const tag = 'W/"' + createHash('sha256').update(bytes).digest('hex') + '"';
  const headers = {
    'Content-Type': (worker ? 'text/javascript' : 'text/html') + '; charset=utf-8',
    'Content-Security-Policy': policy,
    'Cache-Control': worker
      ? 'private, max-age=31536000, immutable'
      : 'private, max-age=120, stale-while-revalidate=86400',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    ETag: tag,
    Vary: 'Accept-Encoding',
  };
  if (kind === 'portable') headers['Content-Disposition'] = 'attachment; filename="SafeExport.html"';
  // Only application code is cached here. Optional readers are compressed
  // at most once and do not slow down the first page request or server wake.
  const variants = { identity: bytes };
  return (req, res) => {
    const accept = encoding(req.headers['accept-encoding']);
    if (!accept) return res.writeHead(406, { Vary: 'Accept-Encoding' }).end();
    const match = req.headers['if-none-match']?.split(',').some((token) => {
      const value = token.trim();
      return value === '*' || value === tag || value === tag.slice(2);
    });
    if (match) return res.writeHead(304, headers).end();
    if (accept !== 'identity') res.setHeader('Content-Encoding', accept);
    const data = (variants[accept] ??=
      accept === 'br'
        ? brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } })
        : gzipSync(bytes, { level: 9 }));
    res.writeHead(200, { ...headers, 'Content-Length': data.length });
    res.end(req.method === 'HEAD' ? undefined : data);
  };
}

export function documentHandler(html, portable = html, readers = new Map()) {
  const home = representation(html, 'home');
  const routes = new Map([
    ['/', home],
    ['/index.html', home],
    ['/SafeExport.html', representation(portable, 'portable')],
  ]);
  for (const [path, data] of readers) routes.set('/' + path, representation(data, 'worker'));
  return (req, res) => {
    const handler = routes.get(req.url.split('?')[0]);
    if (!handler) return res.writeHead(404).end();
    if (!['HEAD', 'GET'].includes(req.method)) return res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    handler(req, res);
  };
}

function encoding(header = '') {
  const weights = new Map();
  for (const item of header.toLowerCase().split(',')) {
    const [token, quality] = item.split(';');
    weights.set(token.trim(), quality === undefined ? 1 : Number(quality.trim().replace(/^q\s*=\s*/, '')));
  }
  let best,
    score = 0;
  for (const name of ['br', 'gzip', 'identity']) {
    const q = weights.get(name) ?? (name === 'identity' ? 0 : weights.get('*'));
    if (q > score && q <= 1) {
      score = q;
      best = name;
    }
  }
  if (!best && (weights.get('identity') ?? weights.get('*')) !== 0) return 'identity';
  return best;
}
