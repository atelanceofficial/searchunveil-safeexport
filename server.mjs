// Local preview only. Serve the studio and compiled formatter, never the repository.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';
createServer(async (req, res) => {
  const path = req.url.split('?')[0];
  const name = path === '/' ? 'index.html' : path === '/dist/format.js' ? 'format.js' : path.slice(1);
  const type = types[extname(name)];
  if (
    !/^(?:assets\/)?[a-zA-Z0-9-]+\.[a-z0-9]+$/.test(name) ||
    !type ||
    !['HEAD', 'GET'].includes(req.method)
  ) {
    res.writeHead(404).end();
    return;
  }
  try {
    const file = name === 'format.js' ? 'dist/format.js' : 'studio/' + name;
    const data = await readFile(new URL(file, import.meta.url));
    res
      .writeHead(200, {
        'Content-Type': type,
        'Cache-Control': 'no-cache',
        'Content-Security-Policy':
          "default-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
      })
      .end(data);
  } catch {
    res.writeHead(404).end();
  }
}).listen(port, host, () => console.log(`SafeExport http://${host}:${port}`));
