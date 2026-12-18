// Build a self-contained file that works with file://, including SVG symbols,
// local fonts and third-party license notices. No network is needed at runtime.
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';

const read = (path) => readFile('studio/' + path, 'utf8');
async function uri(path, type) {
  return 'data:' + type + ';base64,' + (await readFile('studio/' + path)).toString('base64');
}

let html = (await read('index.html')).replaceAll('./assets/mark.svg#', '#icon-');
let css = await read('style.css');
for (const [, path] of css.matchAll(/url\(\.\/(assets\/[\w.-]+\.woff2)\)/g)) {
  css = css.replace('./' + path, await uri(path, 'font/woff2'));
}
for (const [, path] of html.matchAll(/(?:src|href)="\.\/(assets\/[\w.-]+\.svg)"/g)) {
  html = html.replaceAll('./' + path, await uri(path, 'image/svg+xml'));
}
const worker = await build({
  entryPoints: ['studio/worker.js'],
  bundle: true,
  write: false,
  target: 'es2022',
  format: 'iife',
});
const scripts = await build({
  stdin: { contents: "import './app.js';", resolveDir: process.cwd() + '/studio' },
  bundle: true,
  write: false,
  target: 'es2022',
  format: 'iife',
  define: { OFFLINE: 'true', WORKER_SOURCE: JSON.stringify(worker.outputFiles[0].text) },
});
const sprites = await Promise.all(
  ['icons', 'sources', 'mark'].map(async (name) =>
    (await read('assets/' + name + '.svg'))
      .replaceAll(' id="', ' id="icon-')
      .replaceAll('url(#', 'url(#icon-')
      .replace('<svg ', '<svg hidden aria-hidden="true" style="display:none" '),
  ),
);
const licenses = await Promise.all(
  ['Inter', 'SpaceGrotesk', 'Lucide'].map((name) => read('assets/' + name + '-LICENSE.txt')),
);
const hash = createHash('sha256').update(scripts.outputFiles[0].text).digest('base64');
html = html
  .replace(/<link rel="stylesheet"[^>]*>/, () => '<style>' + css + '</style>')
  .replaceAll(/<script type="module".*?<\/script>/g, '')
  .replace('<body>', () => '<body>' + sprites.join(''))
  .replace('</body>', () => '<script>' + scripts.outputFiles[0].text + '</script>\n</body>')
  .replace(
    /<meta charset="utf-8"[^>]*>/,
    `<meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src 'sha256-${hash}'; worker-src blob:; base-uri 'none'; form-action 'none'">`,
  );
if (
  !html.includes('Content-Security-Policy') ||
  !html.includes('data:font/woff2') ||
  /(?:src|href)="\.\/|url\(\.\//.test(html)
) {
  throw new Error('Offline build incomplete. Check the asset paths and HTML template.');
}
const license = await readFile('LICENSE', 'utf8');
await writeFile('dist/SafeExport.html', html + '\n<!--\n' + [license, ...licenses].join('\n') + '\n-->\n');
