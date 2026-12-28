// Opens code in a real browser the way the finished app runs: bundled by scripts/build.mjs, from disk, under the same policy.
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { bundleScript } from '../../scripts/build.mjs';

export { launch } from './chromium.mjs';

const root = resolve(fileURLToPath(import.meta.url), '../../..');

const hash = (text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
/** A closing tag inside a string would end the element early. */
const inScript = (code) => code.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');

/** Path of a source file for the imports of a page: `import x from '${source('ui/host.js')}'`. */
export const source = (path) => resolve(root, 'app', path);

/**
 * Bundles `code` as the script of an empty page and opens it through file://.
 * `errors` collects everything the page did not catch. `folder` may hold files of a test; `close` removes it.
 */
export async function openPage(browser, code, { workerSource = 'blob:' } = {}) {
  const folder = await mkdtemp(join(tmpdir(), 'nihandar-page-'));
  const entry = join(folder, 'entry.js');
  await writeFile(entry, code);
  const script = inScript((await bundleScript(entry)).code);
  const policy = [
    "default-src 'none'",
    'img-src data: blob:',
    `script-src ${hash(script)}`,
    `worker-src ${workerSource}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  await writeFile(
    join(folder, 'page.html'),
    '<!doctype html><html lang="tr"><meta charset="utf-8">' +
      `<meta http-equiv="Content-Security-Policy" content="${policy}"><title>Deneme</title>` +
      `<input type="file" multiple><script>${script}</script></html>`,
  );
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.stack ?? String(error)));
  page.on('crash', () => errors.push('Sayfa çöktü'));
  await page.goto(pathToFileURL(join(folder, 'page.html')).href);
  return {
    page,
    errors,
    folder,
    async close() {
      await page.close();
      await rm(folder, { recursive: true, force: true });
    },
  };
}
