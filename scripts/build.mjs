// Bundles the app into dist/Nihandar.html: one self-contained page that asks for nothing and lists the hash of every inline part.
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = resolve(root, 'app');
const target = ['chrome110', 'edge110', 'firefox115', 'safari16.4'];
const modules = resolve(root, 'node_modules');
/** Every reader carries the licences of the libraries inside it. */
const readers = {
  excel: async () => [resolve(modules, 'xlsx/LICENSE')],
  pdf: async () => {
    const folder = resolve(modules, 'unpdf/dist/licenses');
    return [resolve(modules, 'unpdf/LICENSE'), ...(await readdir(folder)).sort().map((name) => resolve(folder, name))];
  },
  documents: async () => [
    resolve(modules, '@zip.js/zip.js/LICENSE'),
    resolve(source, 'readers/saxes-LICENSE.txt'),
    resolve(modules, 'xmlchars/LICENSE'),
  ],
  json: async () => [],
};

/** `import code from 'bundle:./file.js'` gives the finished script as a string. */
const bundled = {
  name: 'bundled',
  setup(own) {
    own.onResolve({ filter: /^bundle:/ }, ({ path, resolveDir }) => ({
      path: resolve(resolveDir, path.slice(7)),
      namespace: 'bundled',
    }));
    own.onLoad({ filter: /.*/, namespace: 'bundled' }, async ({ path }) => {
      const { code, inputs } = await bundleScript(path);
      return { contents: code, loader: 'text', watchFiles: inputs };
    });
  },
};
/** `import css from 'style:./file.css'` gives the finished sheet as a string, fonts included. */
const styled = {
  name: 'styled',
  setup(own) {
    own.onResolve({ filter: /^style:/ }, ({ path, resolveDir }) => ({
      path: resolve(resolveDir, path.slice(6)),
      namespace: 'styled',
    }));
    own.onLoad({ filter: /.*/, namespace: 'styled' }, async ({ path }) => ({
      contents: await bundleStyle(path),
      loader: 'text',
    }));
  },
};

export async function bundleScript(entry, { minify = true, since = target } = {}) {
  const { outputFiles, metafile } = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    metafile: true,
    format: 'iife',
    target: since,
    minify,
    charset: 'utf8',
    legalComments: 'none',
    plugins: [bundled, styled],
  });
  return { code: outputFiles[0].text.trim(), inputs: Object.keys(metafile.inputs).map((path) => resolve(path)) };
}

export async function bundleStyle(entry, { minify = true } = {}) {
  const { outputFiles } = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    target,
    minify,
    charset: 'utf8',
    legalComments: 'none',
    loader: { '.woff2': 'dataurl' },
  });
  return outputFiles[0].text.trim();
}

/** A reader waits in the page as compressed data and only becomes code when a file needs it. */
export async function packReader(name) {
  const { outputFiles } = await build({
    entryPoints: [resolve(source, `readers/${name}.js`)],
    bundle: true,
    write: false,
    minify: true,
    charset: 'utf8',
    target: 'es2022',
    format: 'iife',
    define: { 'import.meta.url': 'self.location.href' },
  });
  const licences = await Promise.all((await readers[name]()).map((path) => readFile(path, 'utf8')));
  const code = `${outputFiles[0].text}\n/*\n${licences.join('\n').replaceAll('*/', '* /')}\n*/`;
  return gzipSync(code, { level: 9 }).toString('base64');
}

const hash = (text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
/** A closing tag inside a string would end the element early. */
const inScript = (code) => code.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');

export async function assemble({ withReaders = true, minify = true } = {}) {
  const [html, boot, app, style] = await Promise.all([
    readFile(resolve(source, 'index.html'), 'utf8'),
    // The first script runs in any browser: it is the one that says when a browser is too old for the others.
    bundleScript(resolve(source, 'ui/boot.js'), { minify, since: 'es2015' }),
    bundleScript(resolve(source, 'ui/app.js'), { minify }),
    bundleStyle(resolve(source, 'styles/app.css'), { minify }),
  ]);
  const scripts = { boot: inScript(boot.code), app: inScript(app.code) };
  const packed = withReaders
    ? await Promise.all(
        Object.keys(readers).map(
          async (name) =>
            `<script type="application/octet-stream" id="reader-${name}">${await packReader(name)}</script>`,
        ),
      )
    : [];
  const policy = [
    "default-src 'none'",
    'img-src data: blob:',
    'media-src blob:',
    'font-src data:',
    `style-src ${hash(style)}`,
    `script-src ${hash(scripts.boot)} ${hash(scripts.app)}`,
    'worker-src blob:',
    "base-uri 'none'",
    "form-action 'none'",
    "require-trusted-types-for 'script'",
    'trusted-types default',
  ].join('; ');
  const parts = {
    policy: `<meta http-equiv="Content-Security-Policy" content="${policy}">`,
    style: `<style>${style}</style>`,
    boot: `<script>${scripts.boot}</script>`,
    readers: packed.join('\n'),
    app: `<script>${scripts.app}</script>`,
  };
  const notices = await Promise.all(
    [resolve(root, 'LICENSE'), resolve(source, 'assets/fonts/LICENSE.txt')].map((path) => readFile(path, 'utf8')),
  );
  const page =
    html.replace(/<!-- ([a-z]+) -->/g, (whole, name) => parts[name] ?? whole).trimEnd() +
    `\n<!--\n${notices.join('\n').replaceAll('-->', '- ->').trim()}\n-->\n`;
  return { page, policy };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { page } = await assemble();
  await mkdir(resolve(root, 'dist'), { recursive: true });
  await writeFile(resolve(root, 'dist/Nihandar.html'), page);
  console.log(`dist/Nihandar.html  ${(Buffer.byteLength(page) / 1024).toFixed(0)} KB`);
}
