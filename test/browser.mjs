import { chromium } from 'playwright-core';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' });
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 800 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  const url = process.env.STUDIO_URL || 'https://offline.test/';
  if (!process.env.STUDIO_URL) {
    await page.route('**/*', (route) =>
      route.request().url() === url
        ? route.fulfill({ contentType: 'text/html', path: 'dist/SafeExport.html' })
        : route.abort(),
    );
  }
  const requests = [];
  page.on('request', (req) => requests.push(req.url()));
  page.setDefaultTimeout(10000);
  await page.goto(url);
  const click = (sel) => page.locator(sel).click();
  const text = (sel) => page.locator(sel).textContent();
  async function download() {
    const [file] = await Promise.all([page.waitForEvent('download'), click('#download')]);
    return { name: file.suggestedFilename(), data: await readFile(await file.path(), 'utf8') };
  }
  assert.deepEqual(errors, []);
  assert.equal(await text('#summary'), '2 hücre korundu');
  assert.equal(await page.locator('#motion').isVisible(), false);
  assert.equal(await page.locator('#open svg').evaluate((el) => el.getBBox().width > 0), true);
  await click('#report');
  await click('#confirm');
  assert.equal(await page.locator('tbody tr').count(), 2);
  await click('#clear');
  await click('#next');
  assert.match(await text('#range'), /^8–14/);
  await click('#range');
  await page.fill('#content input', '3');
  await click('#confirm');
  assert.match(await text('#range'), /^15–21/);
  await click('#expand');
  assert.equal(await page.locator('tbody tr').count(), 21);
  await page.keyboard.press('Escape');
  await click('#paste');
  await page.fill(
    'textarea',
    'Ad;Adres;Not\nÇağrı;test@example.org;  =4\nÇağrı;foo@example.org;  =4\nÖykü;ö@example.net;"çok\nsatır"',
  );
  await click('#confirm');
  assert.equal(await text('#summary'), '2 hücre korundu');
  await click('#columns');
  await page.getByLabel('Adres maskele').check();
  await page.getByLabel('Çıktıda aynı', { exact: false }).check();
  await click('#confirm');
  assert.equal(await text('#summary'), '1 hücre korundu');
  assert.equal(await page.locator('tbody tr').count(), 2);
  assert.doesNotMatch(await text('body'), /@example/);
  await click('#find');
  await page.fill('#query', 'ÖYKÜ');
  assert.equal(await page.locator('tbody tr').count(), 1);
  await click('tbody td:nth-child(2) button');
  await page.fill('textarea', 'Cem');
  await click('#confirm');
  await click('#undo');
  assert.match(await text('tbody'), /Öykü/);
  await page.selectOption('#separator', ';');
  await page.fill('#name', 'şirket.csv');
  const result = await download();
  assert.equal(result.name, 'şirket.csv');
  assert.equal(result.data, '\ufeffAd;Adres;Not\r\nÇağrı;[GİZLİ];\'  =4\r\nÖykü;[GİZLİ];"çok\nsatır"\r\n');
  await click('#bom');
  assert.equal((await download()).data, result.data.slice(1));
  await click('#raw');
  assert.doesNotMatch(await page.inputValue('textarea'), /@example/);
  await click('#confirm');
  await click('#reset');
  assert.equal(await page.locator('#bom').isChecked(), true);
  const upload = (name, content) =>
    page.setInputFiles('#file', { name, mimeType: 'text/csv', buffer: Buffer.from(content) });
  await upload('test.csv', 'a,b\n"bozuk');
  await page.locator('#error').waitFor();
  await click('#cancel');
  assert.equal(await text('#source'), 'veri.csv');
  await upload('veri.tsv', 'Ürün\tStok\r\n<svg onload=alert(1)>\t0010');
  await click('#confirm');
  assert.equal(await text('#source'), 'veri.tsv');
  await click('#bomInfo');
  await click('#confirm');
  assert.equal(await page.locator('#bom').isChecked(), true);
  await click('#columns');
  await page.getByLabel('Stok', { exact: true }).uncheck();
  await click('#confirm');
  assert.doesNotMatch((await download()).data, /0010/);
  await click('#changes');
  await page.getByLabel('Stok', { exact: true }).check();
  await click('#confirm');
  assert.equal(await page.locator('tbody svg').count(), 0);
  assert.match((await download()).data, /0010/);
  const transfer = await page.evaluateHandle(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(['A,B\n1,2'], 'drop.csv', { type: 'text/csv' }));
    return dt;
  });
  await page.dispatchEvent('#hero', 'dragover', { dataTransfer: transfer });
  assert.equal(await page.isVisible('#drop'), true);
  await page.dispatchEvent('#hero', 'drop', { dataTransfer: transfer });
  await click('#confirm');
  assert.equal(await text('#source'), 'drop.csv');
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (value) => (window.csvText = value) },
    }),
  );
  await click('#copy');
  assert.equal(await page.evaluate(() => window.csvText), (await download()).data);
  await page.selectOption('#separator', 'tab');
  assert.equal((await download()).data, '\ufeffA\tB\r\n1\t2\r\n');
  await click('#restore');
  await click('#confirm');
  await click('#theme');
  assert.equal(await text('.author'), 'By Atelance');
  for (const width of [320, 360, 390, 412, 600, 768, 920, 921, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    const name = await page.locator('.brand-name').boundingBox();
    const author = await page.locator('.author').boundingBox();
    assert.ok(author && author.y >= name.y + name.height && author.x === name.x);
  }
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await click('#motion');
  assert.equal(
    await page.locator('.shield').evaluate((el) => getComputedStyle(el).animationPlayState),
    'paused',
  );
  assert.deepEqual(errors, []);
  if (!process.env.STUDIO_URL)
    assert.deepEqual(
      requests.filter((s) => !s.startsWith('data:')),
      [url],
    );
  console.log('Studio passed browser checks:', url);
} finally {
  await browser.close();
}
