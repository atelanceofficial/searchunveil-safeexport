// Browsers of the last few years: one that lacks a newer function still does the work, one that is too old says so.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { APP, file, launch, openApp } from '../support/app.mjs';

let browser;
before(async () => (browser = await launch()));
after(() => browser?.close());

const people = file('kisiler.csv', 'Ad;Telefon\nAyşe Yılmaz;0532 111 22 33\nMehmet Kaya;0533 444 55 66');
const withoutVisibility = () => delete Element.prototype.checkVisibility;

for (const [name, size] of [
  ['geniş ekranda', { width: 1440, height: 900 }],
  ['telefonda', { width: 390, height: 844, touch: true }],
])
  test(`Safari 17.4 öncesinde de dosya ${name} parolayla kilitlenir`, async () => {
    const app = await openApp(browser, { ...size, before: withoutVisibility });
    await app.open(people);
    await app.ready('kisiler.csv');
    const { page } = app;
    if (size.touch) await page.locator('.export-summary').click();
    await page.getByRole('switch', { name: 'Parola ile kilitle' }).click();
    await page.getByRole('textbox', { name: 'Parola', exact: true }).fill('mavi-deniz-42');
    await page.getByRole('button', { name: 'Parolayı kullan' }).click();
    await page.waitForFunction(() => document.querySelector('[role="switch"][aria-checked="true"], .export-summary')?.isConnected);
    assert.deepEqual(app.problems, []);
    await page.close();
  });

const TOO_OLD = 'Bu tarayıcı Nihandar için eski. Güncel bir Chrome, Edge, Firefox ya da Safari ile açın. Dosyanız yine de bu cihazdan çıkmaz.';
for (const [name, lacking] of [
  ['sıkıştırma işlevi olmayan', () => delete window.CompressionStream],
  // Stands for a word of the script the browser cannot read: the app never gets to its end.
  ['kodu yarıda bırakan', () => (Document.prototype.createElementNS = undefined)],
])
  test(`${name} tarayıcı boş bir sayfa yerine nedenini gösterir`, async () => {
    const page = await browser.newPage();
    await page.addInitScript(lacking);
    await page.goto(`file://${APP}`);
    const note = page.locator('.no-script');
    await note.waitFor();
    assert.equal(await note.textContent(), TOO_OLD);
    const { width, height } = await note.boundingBox();
    assert.deepEqual([width, height], Object.values(page.viewportSize()));
    await page.close();
  });

test('güncel tarayıcıda bu not çıkmaz', async () => {
  const app = await openApp(browser);
  assert.equal(await app.page.locator('.no-script').count(), 0);
  await app.page.close();
});
