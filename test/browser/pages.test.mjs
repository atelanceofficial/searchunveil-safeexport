import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { bundleScript, bundleStyle } from '../../scripts/build.mjs';
import { launch } from '../support/chromium.mjs';

const source = resolve(import.meta.dirname, '../../app');
const PASSWORD = 'badem-kalem-orman';
const HOSTILE = '</script><img src=x onerror="document.title=\'ele geçirildi\'">';

let folder;
let browser;
let pages;
let fontCss;
let svg;

const hex = (bytes) => createHash('sha256').update(bytes).digest('hex');
const content = Buffer.from('Ad;Tutar\nŞule;12,50\n=1+1;3\n'.repeat(90000));

before(async () => {
  folder = await mkdtemp(join(tmpdir(), 'pages-'));
  const from = (names, path) => `import { ${names} } from ${JSON.stringify(join(source, path))};\n`;
  const entry = join(folder, 'entry.js');
  await writeFile(
    entry,
    from('vaultPage', 'pages/vault.js') +
      from('certificatePage', 'pages/certificate.js') +
      from('sealSvg', 'ui/body/seal.js') +
      from('seal', 'engine/vault.js') +
      'globalThis.pages = { vaultPage, certificatePage, sealSvg, seal };',
  );
  vm.runInThisContext((await bundleScript(entry)).code);
  pages = globalThis.pages;
  fontCss = await bundleStyle(join(source, 'styles/fonts.css'));
  svg = pages.sealSvg({ sha256: hex(content) });
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await rm(folder, { recursive: true, force: true });
});

const write = async (name, parts) => {
  await writeFile(join(folder, name), Array.isArray(parts) ? parts.join('') : parts);
  return pathToFileURL(join(folder, name)).href;
};
const describe = (more) => ({
  name: 'satışlar 2026.csv',
  type: 'text/csv',
  size: content.length,
  rows: 180000,
  columns: 2,
  sha256: hex(content),
  preview: { columns: ['Ad', 'Tutar'], rows: [['Şule', '12,50'], ['=1+1', '3']] },
  ...more,
});
async function vault({ meta = {}, hint = '', iterations = 20000, change = (sealed) => sealed } = {}) {
  const sealed = await pages.seal({ chunks: [content], meta: describe(meta), password: PASSWORD, iterations });
  return pages.vaultPage({ sealed: change(sealed), hint, size: content.length, svg, fontCss });
}

/** Opens a document and fails the test on any request, error or policy violation. */
async function visit(t, url, { init, allowed = 0, ...options } = {}) {
  const context = await browser.newContext({ locale: 'tr-TR', acceptDownloads: true, ...options });
  const page = await context.newPage();
  const troubles = [];
  page.on('request', (request) => {
    if (!/^(?:data|blob):/.test(request.url()) && request.url() !== url) troubles.push('istek: ' + request.url());
  });
  page.on('console', (entry) => ['error', 'warning'].includes(entry.type()) && troubles.push(entry.text()));
  page.on('pageerror', (error) => troubles.push(String(error)));
  if (options.javaScriptEnabled !== false)
    await page.addInitScript(() => {
      addEventListener('securitypolicyviolation', (event) => console.error(event.violatedDirective));
    });
  if (init) await page.addInitScript(init);
  t.after(async () => {
    await context.close();
    assert.equal(troubles.length, allowed, troubles.join('\n'));
  });
  await page.goto(url);
  return page;
}
const open = async (page, password = PASSWORD) => {
  await page.fill('#password', password);
  await page.click('#open');
};
async function downloaded(page, press) {
  const waiting = page.waitForEvent('download');
  await press();
  const download = await waiting;
  return { name: download.suggestedFilename(), bytes: await readFile(await download.path()) };
}

test('sealed, opened, previewed and saved without losing a byte', async (t) => {
  const page = await visit(t, await write('round.html', await vault({ hint: 'Doğduğunuz şehir' })));
  assert.equal(await page.textContent('h1'), 'Kilitli dosya');
  assert.equal(await page.textContent('.note'), 'Göndericinin notuDoğduğunuz şehir');
  await open(page);
  await page.waitForSelector('#opened:not([hidden])');
  assert.equal(await page.textContent('#name'), 'satışlar 2026.csv');
  assert.equal(await page.title(), 'Açık dosya', 'browser history must not learn the name');
  assert.match(await page.textContent('#facts'), /^CSV · 2,\d MB · 180\.000 satır, 2 sütun$/);
  assert.deepEqual(await page.locator('tbody td').allTextContents(), ['Şule', '12,50', '=1+1', '3']);
  assert.equal(await page.textContent('#preview-title'), 'İlk 2 satır');
  await page.waitForSelector('#digest:not([hidden])');
  assert.equal(await page.textContent('#digest'), hex(content));
  assert.equal(await page.textContent('#check'), 'Dosya, kilitlendiği andakiyle aynı. SHA-256 özeti:');
  const file = await downloaded(page, () => page.click('#save'));
  assert.equal(file.name, 'satışlar 2026.csv');
  assert.ok(content.equals(file.bytes));

  await page.click('#relock');
  assert.ok(await page.isHidden('#opened'));
  assert.equal(await page.inputValue('#password'), '');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'password');
  assert.doesNotMatch(await page.textContent('#opened'), /Şule|satışlar/);
  assert.equal(await page.title(), 'Kilitli dosya');
  await open(page);
  await page.waitForSelector('#opened:not([hidden])');
});

test('a wrong password keeps the field and explains itself', async (t) => {
  const page = await visit(t, await write('wrong.html', await vault()));
  await open(page, 'badem kalem orman');
  await page.waitForSelector('.message.wrong');
  assert.equal(
    await page.textContent('#message'),
    'Parola doğru değil. Boşluklara, büyük ve küçük harflere bakıp yeniden deneyin.',
  );
  assert.equal(await page.evaluate(() => document.activeElement.id), 'password');
  assert.equal(await page.inputValue('#password'), 'badem kalem orman');
  assert.equal(await page.getAttribute('#password', 'aria-invalid'), 'true');
  for (const password of ['ikinci', 'üçüncü']) {
    await page.waitForFunction(() => !document.querySelector('[aria-busy]'));
    await open(page, password);
    await page.waitForFunction(() => !document.querySelector('[aria-busy]'));
  }
  assert.match(await page.textContent('#message'), / Parolanın doğru olduğundan eminseniz dosyayı göndericiden yeniden isteyin\.$/);
  await open(page);
  await page.waitForSelector('#opened:not([hidden])');
});

test('changed, missing and cut off pieces are reported as damage', async (t) => {
  const swap = (sealed) => ({ ...sealed, body: sealed.body.with(1, 'A' + sealed.body[1].slice(1, -8) + 'AAAAAAA=') });
  const page = await visit(t, await write('changed.html', await vault({ change: swap })));
  await open(page);
  await page.waitForSelector('#lead[role=alert]');
  assert.equal(await page.textContent('h1'), 'Dosya bozulmuş');
  assert.match(await page.textContent('#lead'), /eksik ya da değiştirilmiş/);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'title');
  assert.ok(await page.isHidden('#form'));

  const shorter = (sealed) => ({ ...sealed, body: sealed.body.slice(0, -1) });
  const second = await visit(t, await write('missing.html', await vault({ change: shorter })));
  await open(second);
  await second.waitForSelector('#lead[role=alert]');

  const whole = (await vault()).join('');
  const third = await visit(t, await write('cut.html', whole.slice(0, -400000)));
  await third.waitForSelector('#lead[role=alert]');
  assert.match(await third.textContent('#lead'), /yarıda kalmış/);
});

test('a file that differs from its recorded hash is called out', async (t) => {
  const page = await visit(t, await write('other.html', await vault({ meta: { sha256: hex('başka') } })));
  await open(page);
  await page.waitForSelector('#check.wrong');
  assert.match(await page.textContent('#check'), /farklı/);
});

test('hostile names, notes and cells stay text', async (t) => {
  const meta = {
    name: HOSTILE + '\u202Evsc.exe',
    preview: { columns: [HOSTILE, 'B'], rows: [[HOSTILE, "=cmd|' /C calc'!A0"], [null, '@SUM(A1)']] },
  };
  const page = await visit(t, await write('hostile.html', await vault({ meta, hint: HOSTILE })));
  assert.equal(await page.textContent('.note p'), HOSTILE);
  await open(page);
  await page.waitForSelector('#opened:not([hidden])');
  assert.equal(await page.textContent('#name'), HOSTILE + 'vsc.exe');
  assert.deepEqual(await page.locator('tbody td').allTextContents(), [HOSTILE, "=cmd|' /C calc'!A0", '', '@SUM(A1)']);
  assert.equal(await page.locator('img').count(), 0);
  const { name } = await downloaded(page, () => page.click('#save'));
  assert.match(name, /^__script__img src=x onerror=_document[^<>/\\"\u202E]*vsc\.exe$/);
});

test('the preview says when rows or columns are left out', async (t) => {
  const wide = (columns, rows) => ({
    columns: Array.from({ length: columns }, (_, i) => `S${i}`),
    rows: Array.from({ length: rows }, () => Array(columns).fill('1')),
  });
  const cases = [
    [{ rows: 5, columns: 200, preview: wide(200, 5) }, 'İlk 100 sütun', 100],
    [{ rows: 900, columns: 40, preview: wide(12, 8) }, 'İlk 8 satır, 12 sütun', 12],
    [{ rows: 1, columns: 1, preview: wide(1, 1) }, 'Önizleme', 1],
    [{ rows: 0, columns: 3, preview: wide(3, 0) }, 'Önizleme', 3],
  ];
  for (const [i, [meta, title, columns]] of cases.entries()) {
    const page = await visit(t, await write(`preview${i}.html`, await vault({ meta })));
    await open(page);
    await page.waitForSelector('#opened:not([hidden])');
    assert.equal(await page.textContent('#preview-title'), title);
    assert.equal(await page.locator('thead th').count(), columns);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
});

test('an unknown version is not blamed on the password', async (t) => {
  const change = (sealed) => ({ ...sealed, header: sealed.header.replace('"v":1', '"v":2') });
  const page = await visit(t, await write('version.html', await vault({ change })));
  assert.match(await page.textContent('#lead'), /Kilidin bilgileri okunamıyor/);
  assert.ok(await page.isHidden('#form'));
});

test('works without a preview', async (t) => {
  const page = await visit(t, await write('plain.html', await vault({ meta: { preview: undefined } })));
  await open(page);
  await page.waitForSelector('#opened:not([hidden])');
  assert.ok(await page.isHidden('#preview'));
});

test('the keyboard alone is enough', async (t) => {
  const page = await visit(t, await write('keys.html', await vault()));
  const focused = () => page.evaluate(() => document.activeElement.id);
  assert.equal(await focused(), 'password');
  await page.keyboard.type(PASSWORD);
  await page.keyboard.press('Tab');
  assert.equal(await focused(), 'reveal');
  await page.keyboard.press('Space');
  assert.equal(await page.getAttribute('#password', 'type'), 'text');
  assert.equal(await focused(), 'password');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#opened:not([hidden])');
  assert.equal(await page.getAttribute('#password', 'type'), 'password');
  assert.equal(await focused(), 'name');
  await page.keyboard.press('Tab');
  assert.equal(await focused(), 'save');
  const file = await downloaded(page, () => page.keyboard.press('Enter'));
  assert.ok(content.equals(file.bytes));
  await page.keyboard.press('Tab');
  assert.equal(await focused(), 'relock');
  await page.keyboard.press('Tab');
  assert.equal(await focused(), 'scroller');
  await page.focus('#relock');
  await page.keyboard.press('Enter');
  assert.equal(await focused(), 'password');
});

test('says what to do without scripts or without encryption support', async (t) => {
  const url = await write('states.html', await vault());
  const still = await visit(t, url, { javaScriptEnabled: false });
  assert.match(await still.innerText('main'), /Telefonda önizleme yerine “Tarayıcıda aç” seçeneğini kullanın/);
  assert.ok(await still.isHidden('#form'));
  const init = () => Object.defineProperty(Crypto.prototype, 'subtle', { get: () => undefined });
  const old = await visit(t, url, { init });
  assert.match(await old.textContent('#lead'), /Bu tarayıcı kilidi açamıyor/);
  assert.ok(await old.isHidden('#form'));
});

test('says what to do when its script does not run', async (t) => {
  const html = (await vault()).join('');
  const at = html.lastIndexOf('<script>') + '<script>'.length;
  // The policy refuses a changed script: one message from the browser, one from the listener in visit().
  const changed = html.slice(0, at) + ';' + html.slice(at);
  const page = await visit(t, await write('stuck.html', changed), { allowed: 2 });
  assert.match(await page.innerText('main'), /güncel bir tarayıcıda açılır/);
  assert.ok(await page.isHidden('#form'));
});

test('fields and buttons keep their edges in forced colours', async (t) => {
  const page = await visit(t, await write('forced.html', await vault()), { forcedColors: 'active' });
  const edge = (selector) => page.locator(selector).evaluate((node) => getComputedStyle(node).borderTopWidth);
  assert.equal(await edge('#password'), '1px');
  assert.equal(await edge('#open'), '1px');
  assert.equal(await page.locator('#password').evaluate((node) => getComputedStyle(node).outlineStyle), 'solid');
});

test('the password field is in view at 200% zoom', async (t) => {
  const viewport = { width: 720, height: 450 };
  const page = await visit(t, await write('zoom.html', await vault({ hint: 'Salonun adı' })), { viewport });
  for (const id of ['#password', '#open']) {
    const box = await page.locator(id).boundingBox();
    assert.ok(box.y + box.height <= 450, `${id} ends at ${box.y + box.height}`);
  }
});

test('follows the system theme while open and fits a narrow phone', async (t) => {
  const page = await visit(t, await write('theme.html', await vault({ hint: 'ş'.repeat(300) })), {
    colorScheme: 'light',
    viewport: { width: 320, height: 640 },
  });
  const field = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  assert.equal(await field(), 'rgb(248, 250, 251)');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForSelector('html[data-theme=dark]');
  assert.equal(await field(), 'rgb(7, 9, 11)');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});

const certificate = (more = {}) =>
  pages.certificatePage({
    file: { name: 'satışlar 2026.csv', size: content.length, sha256: hex(content), format: 'CSV' },
    table: { rows: 180000, columns: 2 },
    steps: ['3 sütun çıkarıldı.'],
    notes: ['2 olası telefon numarası açık bırakıldı.'],
    when: new Date('2026-12-26T09:05:00Z'),
    svg,
    fontCss,
    ...more,
  });

test('neither document can reach a server', async (t) => {
  for (const [name, parts] of [
    ['doors-vault.html', await vault()],
    ['doors-certificate.html', certificate()],
  ]) {
    const page = await visit(t, await write(name, parts));
    assert.deepEqual(await page.evaluate(() => [window.RTCPeerConnection, window.webkitRTCPeerConnection]), [undefined, undefined]);
  }
});

test('the certificate accepts the right file and rejects a changed one', async (t) => {
  const page = await visit(t, await write('certificate.html', certificate()));
  const changed = Buffer.from(content);
  changed[content.length - 5] ^= 1;
  await page.setInputFiles('#file', { name: 'aynı.csv', mimeType: 'text/csv', buffer: content });
  await page.waitForSelector('.same');
  assert.equal(await page.textContent('.same'), 'Aynı dosya.');
  await page.setInputFiles('#file', { name: HOSTILE, mimeType: 'text/csv', buffer: changed });
  await page.waitForSelector('.result .wrong');
  assert.equal(
    await page.textContent('.result .wrong'),
    'Bu dosya farklı. İçeriği belgeden sonra değişmiş ya da başka bir dosya seçilmiş.',
  );
  assert.equal(await page.locator('img').count(), 0);

  const data = await page.evaluateHandle((text) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([text], 'bırakılan.csv'));
    return transfer;
  }, content.toString());
  await page.dispatchEvent('body', 'dragover', { dataTransfer: data });
  await page.dispatchEvent('body', 'drop', { dataTransfer: data });
  await page.waitForSelector('.same');
  assert.match(await page.textContent('#result'), /bırakılan\.csv/);
});

test('the certificate chooser opens from the keyboard', async (t) => {
  const page = await visit(t, await write('chooser.html', certificate()));
  // Listening starts first: the browser needs a moment before it hands choosers over.
  const waiting = page.waitForEvent('filechooser');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'choose');
  await page.keyboard.press('Enter');
  await (await waiting).setFiles({ name: 'aynı.csv', mimeType: 'text/csv', buffer: content });
  await page.waitForSelector('.same');
});

test('the certificate prints on one light A4 page, also from a dark system', async (t) => {
  const sentence = (_, i) => `${i + 2}. sütundaki değerler takma adla değiştirildi, biçim korundu.`;
  const steps = Array.from({ length: 9 }, sentence);
  const name = 'müşteri hareketleri 2026 dördüncü çeyrek maskelenmiş kopya.csv';
  const file = { name, size: content.length, sha256: hex(content), format: 'CSV' };
  const page = await visit(t, await write('print.html', certificate({ steps, file })), { colorScheme: 'dark' });
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1');
  assert.equal(pdf.match(/\/Type\s*\/Page\b(?!s)/g).length, 1);
  await page.emulateMedia({ media: 'print' });
  assert.ok(await page.isHidden('#verify'));
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).color), 'rgb(15, 23, 27)');
});

test('the seal stays clear of the name beside it on a narrow phone', async (t) => {
  const page = await visit(t, await write('narrow.html', certificate()), { viewport: { width: 320, height: 640 } });
  const [name, seal] = [await page.locator('.head svg').first().boundingBox(), await page.locator('.seal svg').boundingBox()];
  const [x, y] = [seal.x + seal.width / 2 - name.x - name.width, seal.y + seal.height / 2 - name.y - name.height];
  assert.ok(Math.hypot(x, y) > seal.width / 2);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});
