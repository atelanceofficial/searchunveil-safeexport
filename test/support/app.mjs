// Opens the finished file in a real browser, from disk, the way a person does.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export { launch } from './chromium.mjs';

const root = resolve(fileURLToPath(import.meta.url), '../../..');
export const APP = process.env.NIHANDAR ?? resolve(root, 'dist/Nihandar.html');

/** A file as Playwright takes it. */
export const file = (name, data, mimeType = 'application/octet-stream') => ({ name, mimeType, buffer: Buffer.from(data) });

/** Waits until nothing slides any more. */
export async function still(page) {
  await page.waitForTimeout(120);
  await page.evaluate(() => Promise.allSettled(document.getAnimations().filter(({ effect }) => effect.getTiming().iterations < 5).map(({ finished }) => finished)));
}

/** Runs `steps` on a fresh page and makes sure that nothing went wrong unseen. */
export async function visit(browser, steps, options) {
  const app = await openApp(browser, options);
  try {
    await steps(app, app.page);
    assert.deepEqual(app.problems, []);
  } finally {
    await app.close();
  }
}

/** A small CSV reader of its own, so that the tests do not trust the code they check. */
export function parse(text, delimiter = ',') {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const own = text.replace(/^\ufeff/, '');
  for (let i = 0; i < own.length; i++) {
    const char = own[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (own[i + 1] === '"') cell += own[++i];
      else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === delimiter) {
      row.push(cell);
      cell = '';
    } else if (char === '\n' || (char === '\r' && own[i + 1] === '\n')) {
      if (char === '\r') i++;
      rows.push([...row, cell]);
      row = [];
      cell = '';
    } else cell += char;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

/**
 * Two habits of Safari, for `SAFARI=1`: a button that is clicked does not take the focus, and a press comes to nothing
 * when what was pressed is gone at the release.
 */
function likeSafari() {
  const shy = 'button, a[href], input:is([type="checkbox"], [type="radio"], [type="range"], [type="button"], [type="file"])';
  const eager = '[tabindex], select, textarea, [contenteditable], input';
  let pressed = null;
  addEventListener('mousedown', (event) => {
    pressed = event.target;
    const own = pressed.closest(shy);
    if (!own || own.hasAttribute('tabindex') || event.defaultPrevented) return;
    event.preventDefault();
    const next = own.parentElement.closest(eager);
    if (next) next.focus({ preventScroll: true });
    else document.activeElement?.blur();
  });
  addEventListener(
    'mouseup',
    () => {
      if (pressed && !pressed.isConnected) console.error('Basılan öğe bırakılmadan kayboldu: ' + pressed.outerHTML.slice(0, 200));
      pressed = null;
    },
    true,
  );
}

/**
 * `problems` collects everything that must never happen: uncaught errors, refused scripts or styles, network traffic.
 * The picture beside the table is drawn without WebGL unless `gl` is set; the software renderer would slow every test down.
 */
export async function openApp(browser, { width = 1440, height = 900, theme = 'dark', touch = false, gl = false, before, url } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    colorScheme: theme,
    hasTouch: touch,
    isMobile: touch,
    acceptDownloads: true,
    permissions: ['clipboard-read', 'clipboard-write'],
    locale: 'tr-TR',
    timezoneId: 'Europe/Istanbul',
  });
  const page = await context.newPage();
  context.setDefaultTimeout(8000);
  const problems = [];
  page.on('pageerror', (error) => problems.push('Hata: ' + (error.stack ?? error)));
  page.on('console', (message) => message.type() === 'error' && problems.push('Konsol: ' + message.text()));
  page.on('request', (request) => !/^(file|data|blob):/.test(request.url()) && !request.url().startsWith(url ?? '\0') && problems.push('İstek: ' + request.url()));
  if (!gl)
    await page.addInitScript(() => {
      const own = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (kind, options) {
        return kind === 'webgl2' ? null : own.call(this, kind, options);
      };
    });
  if (process.env.SAFARI) await page.addInitScript(likeSafari);
  if (before) await page.addInitScript(before);
  await page.goto(url ?? pathToFileURL(APP).href);
  await page.waitForFunction(() => !document.body.classList.contains('starting'));

  let folder = null;
  /** A large file goes by its path: sent as data, it takes the browser seconds on a busy computer. */
  const handed = async (own) => {
    if (!(own.buffer?.length > 1e6)) return own;
    folder ??= await mkdtemp(join(tmpdir(), 'nihandar-open-'));
    const path = join(folder, own.name);
    await writeFile(path, own.buffer);
    return path;
  };
  const handOver = async (files) => {
    const all = await Promise.all(files.map(handed));
    const paths = all.filter((own) => typeof own === 'string');
    // The two kinds cannot be mixed in one call.
    return paths.length === all.length ? paths : files;
  };
  const text = (selector) => page.locator(selector).first().innerText();
  const app = {
    page,
    problems,
    context,
    text,
    close: async () => {
      await context.close();
      if (folder) await rm(folder, { recursive: true, force: true });
    },
    status: () => text('.status-text h2'),
    detail: () => text('.status-text p'),
    facts: () => text('#file-facts').then((own) => own.replace(/\s+/g, ' ')),
    toast: () => page.locator('.toast').last().innerText().then((own) => own.replace(/\s+/g, ' ')),
    /** The rows on the screen, as their visible texts. */
    rows: () =>
      page.evaluate(() =>
        [...document.querySelectorAll('.grid-row')]
          .filter((row) => row.style.visibility !== 'hidden' && row.isConnected && row.getBoundingClientRect().height)
          .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
          .map((row) => [...row.querySelectorAll('.cell')].map((cell) => (cell.querySelector('.value, ins') ?? cell).textContent)),
      ),
    heads: () => page.locator('.head-name').allInnerTexts(),
    async command(words, { enter = true } = {}) {
      await page.fill('#command-input', words);
      await page.waitForTimeout(260);
      if (enter) await page.press('#command-input', 'Enter');
      if (enter) await page.waitForTimeout(160);
    },
    async open(...files) {
      await page.setInputFiles('#file-input', await handOver(files));
    },
    name: () => text('#file-name'),
    dialog: page.locator('dialog.modal[open]'),
    /** Waits until the table of this file is on the screen and nothing is running or asking. */
    ready: (name) =>
      page.waitForFunction(
        (wanted) => !document.querySelector('dialog[open]') && document.querySelector('#file-name').textContent.trim() === wanted,
        name,
        { timeout: 20000 },
      ),
    /** A field of the open dialog. A closed one stays in the page until it has faded out. */
    field: (label) => page.locator('dialog.modal[open]').getByLabel(label, { exact: true }),
    /** Opens a file and reads the copy that would leave. */
    async opens(own, expected) {
      await app.open(own);
      await app.ready(own.name);
      assert.deepEqual(await app.csv(), expected, own.name);
    },
    async fileMenu(name) {
      await page.click('#file-name button');
      await page.getByRole('menuitem', { name }).click();
    },
    press: (name) => page.locator('dialog.modal[open]').getByRole('button', { name, exact: true }).click(),
    /** Chooses what stands in the strip below, as far as it is not folded away. */
    async choose(...names) {
      for (const name of names) {
        const own = page.locator('#export').getByRole('radio', { name, exact: true });
        if ((await own.isVisible()) && (await own.getAttribute('aria-checked')) === 'false') await own.click();
      }
    },
    /** Picks the format of the copy, also one that is kept in the menu. */
    async format(name) {
      const main = page.locator('#export').getByRole('radio', { name, exact: true });
      if (await main.count()) return main.click();
      await page.locator('#export .more').click();
      await page.getByRole('menuitemradio', { name }).click();
    },
    /** The finished copy as rows of cells; open personal data is let out on purpose. */
    async csv(delimiter = ',') {
      await app.choose('CSV', { ',': 'Virgül', ';': 'Noktalı virgül', '\t': 'Sekme' }[delimiter]);
      const { bytes } = await app.download(async () => {
        await page.click('#download');
        await app.agree();
      });
      return parse(bytes.toString('utf8'), delimiter);
    },
    /** Answers what is asked before something leaves: all rows, as they are. */
    async agree() {
      const answer = page.locator('.popover.guard:not([inert])').getByRole('button', { name: /^(?:Tüm [\d.]+ satırı|Maskelemeden|Olduğu gibi|Bu adla) (?:indir|kopyala)$/ });
      for (let asked = 0; asked < 3 && (await answer.isVisible()); asked++) await answer.click();
    },
    /** What `act` puts on the clipboard. Other pages share it, so what one of them has written over is copied again. */
    async copied(act, wanted) {
      let text = '';
      for (let tries = 0; tries < 8 && !wanted.test(text); tries++) {
        await act();
        await page.waitForTimeout(150);
        text = await page.evaluate(() => navigator.clipboard.readText());
      }
      assert.match(text, wanted);
      return text;
    },
    /** What `act` downloads: its name and its bytes. */
    async download(act) {
      const [found] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), act()]);
      return { name: found.suggestedFilename(), bytes: await readFile(await found.path()) };
    },
  };
  return app;
}
