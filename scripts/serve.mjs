// Serves the one finished page. Everything a visitor opens stays in the visitor's browser.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const FILE = 'Nihandar.html';

export const appHandler = async () => documentHandler(await readFile(new URL('../dist/' + FILE, import.meta.url)));

/** `/` opens the page, `/Nihandar.html` saves it for offline use. Nothing else exists. */
export function documentHandler(html) {
  const open = representation(html);
  const save = representation(html, { 'Content-Disposition': `attachment; filename="${FILE}"` });
  const routes = new Map([
    ['/', open],
    ['/index.html', open],
    ['/' + FILE, save],
  ]);
  return (req, res) => {
    const handler = routes.get(req.url.split('?')[0]);
    if (!handler) return res.writeHead(404).end();
    if (!['HEAD', 'GET'].includes(req.method)) return res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    handler(req, res);
  };
}

function representation(bytes, more = {}) {
  const policy = bytes.toString('utf8', 0, 2048).match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
  if (!policy) throw new Error('The page has no security policy. Build it again with npm run build.');
  const tag = 'W/"' + createHash('sha256').update(bytes).digest('hex') + '"';
  const headers = {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': policy,
    'Cache-Control': 'private, max-age=120, stale-while-revalidate=86400',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    ETag: tag,
    Vary: 'Accept-Encoding',
    ...more,
  };
  // Each encoding is made once, on the first request that asks for it.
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
