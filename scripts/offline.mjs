// The HTTP server and file:// edition share a single ready-to-run document.
// A cold visit needs no secondary requests, including for a worker or fonts.
import { createHash } from 'node:crypto';
import { build, transform } from 'esbuild';
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';

const read = (path) => readFile('studio/' + path, 'utf8');
async function uri(path, type) {
  return 'data:' + type + ';base64,' + (await readFile('studio/' + path)).toString('base64');
}

let html = (await read('index.html')).replaceAll('./assets/mark.svg#', '#icon-');
let css = await read('style.css');
for (const [, path] of css.matchAll(/url\(\.\/(assets\/[\w.-]+\.woff2)\)/g)) {
  css = css.replace('./' + path, await uri(path, 'font/woff2'));
}
css = (await transform(css, { loader: 'css', minify: true, charset: 'utf8', target: 'es2022' })).code;
for (const [, path] of html.matchAll(/(?:src|href)="\.\/(assets\/[\w.-]+\.svg)"/g)) {
  html = html.replaceAll('./' + path, await uri(path, 'image/svg+xml'));
}
const bundle = {
  bundle: true,
  write: false,
  minify: true,
  charset: 'utf8',
  target: 'es2022',
  format: 'iife',
};
const worker = await build({ ...bundle, entryPoints: ['studio/worker.js'] });
// Keep optional decoders out of initial parsing. The local server caches each
// immutable worker independently. The portable file stores the same code in
// inert, compressed data blocks, expanded only on demand.
const pdfNotices = 'node_modules/unpdf/dist/licenses/';
const notices = {
  excel: ['node_modules/xlsx/LICENSE'],
  pdf: ['node_modules/unpdf/LICENSE', ...(await readdir(pdfNotices)).sort().map((name) => pdfNotices + name)],
  documents: [
    'node_modules/@zip.js/zip.js/LICENSE',
    'studio/assets/Saxes-LICENSE.txt',
    'node_modules/xmlchars/LICENSE',
  ],
  json: [],
};
const readers = {};
let offlineReaders = '';
for (const [name, paths] of Object.entries(notices)) {
  const license = (await Promise.all(paths.map((path) => readFile(path, 'utf8')))).join('\n');
  const result = await build({
    ...bundle,
    entryPoints: ['studio/readers/' + name + '.js'],
    define: { 'import.meta.url': 'self.location.href' },
  });
  const source = result.outputFiles[0].text + '\n/*\n' + license.replaceAll('*/', '* /') + '\n*/';
  const id = createHash('sha256').update(source).digest('hex').slice(0, 20);
  const path = name + '-' + id + '.js';
  readers[name] = path;
  await writeFile('dist/' + path, source);
  offlineReaders +=
    '<script type="application/octet-stream" id="reader-' +
    name +
    '">' +
    gzipSync(source, { level: 9 }).toString('base64') +
    '</script>';
}
await writeFile('dist/readers.json', JSON.stringify(readers));
const scripts = await build({
  ...bundle,
  entryPoints: ['studio/app.js'],
  define: {
    OFFLINE: 'true',
    WORKER_SOURCE: JSON.stringify(worker.outputFiles[0].text),
    READER_PATHS: JSON.stringify(readers),
  },
});
const sprites = await Promise.all(
  ['icons', 'sources', 'mark'].map(async (name) =>
    (await read('assets/' + name + '.svg'))
      .replaceAll(' id="', ' id="icon-')
      .replaceAll('url(#', 'url(#icon-')
      .replace('<svg ', '<svg hidden aria-hidden="true" '),
  ),
);
const licenses = await Promise.all(
  ['Inter', 'SpaceGrotesk', 'Lucide'].map((name) => read('assets/' + name + '-LICENSE.txt')),
);
const hash = (text) => createHash('sha256').update(text).digest('base64');
const script = scripts.outputFiles[0].text;
html = html
  // The fixed controls can be parsed with their icons already in place.
  .replace(
    /<i data-icon="([a-z0-9-]+)"><\/i>/g,
    (_, name) =>
      '<svg aria-hidden="true"><use href="#icon-' +
      name +
      '" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"></use></svg>',
  )
  .replace(/<link rel="stylesheet"[^>]*>/, () => '<style>' + css + '</style>')
  .replaceAll(/<script type="module".*?<\/script>/g, '')
  .replace('<body>', () => '<body>' + sprites.join(''))
  .replace('</body>', () => '<script>' + script + '</script>\n</body>')
  .replace(
    /<meta charset="utf-8"[^>]*>/,
    `<meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; media-src blob:; font-src data:; style-src 'sha256-${hash(css)}'; script-src 'sha256-${hash(script)}'; worker-src blob:; base-uri 'none'; form-action 'none'">`,
  );
if (
  !html.includes('Content-Security-Policy') ||
  !html.includes('data:font/woff2') ||
  /(?:src|href)="\.\/|url\(\.\//.test(html)
) {
  throw new Error('Offline build incomplete. Check the asset paths and HTML template.');
}
const license = await readFile('LICENSE', 'utf8');
const credits = '\n<!--\n' + [license, ...licenses].join('\n') + '\n-->\n';
await writeFile('dist/SafeExport.html', html.replace('</body>', () => offlineReaders + '</body>') + credits);
await writeFile('dist/index.html', html.replace('worker-src blob:', "worker-src 'self' blob:") + credits);
