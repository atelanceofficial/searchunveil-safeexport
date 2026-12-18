import { chromium, webkit } from 'playwright-core';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const browser = process.env.WEBKIT_PATH
  ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH })
  : await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' });
try {
  const page = await browser.newPage({
    viewport: { width: 1366, height: 800 },
    reducedMotion: 'reduce',
    hasTouch: true,
  });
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
  await page.evaluate(() => document.fonts.ready);
  const click = (sel) => page.locator(sel).click();
  const text = (sel) => page.locator(sel).textContent();
  async function download() {
    const [file] = await Promise.all([page.waitForEvent('download'), click('#download')]);
    return { name: file.suggestedFilename(), data: await readFile(await file.path(), 'utf8') };
  }
  assert.deepEqual(errors, []);
  assert.equal(await text('#summary'), '2 hücre korundu');
  assert.equal(await page.locator('#motion').isVisible(), false);
  assert.deepEqual(
    await page.locator('.assembly img').evaluateAll((images) => images.map((image) => image.naturalWidth)),
    [1200, 1200, 1200],
  );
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
  assert.equal(await page.isVisible('#copy .success'), true);
  assert.equal(await page.evaluate(() => window.csvText), (await download()).data);
  await page.selectOption('#separator', 'tab');
  assert.equal((await download()).data, '\ufeffA\tB\r\n1\t2\r\n');
  await upload('risk.csv', 'Ad,Özel,Etiket\n=Örnek,+gizli,@dahildeğil');
  await click('#confirm');
  await click('#columns');
  await page.getByLabel('Özel maskele').check();
  await page.getByLabel('Etiket', { exact: true }).uncheck();
  await click('#confirm');
  await click('#report');
  assert.doesNotMatch(await text('#content'), /gizli|dahildeğil/);
  assert.equal(await text('.guard-list code'), "'=Örnek");
  await click('.guard-list button');
  assert.equal(await page.inputValue('textarea'), '=Örnek');
  await page.fill('textarea', 'Örnek');
  await page.mouse.click(4, 4);
  assert.equal(await page.isVisible('#modal'), true);
  await click('#confirm');
  assert.equal(await text('#summary'), 'Riskli ön ek bulunamadı');
  assert.equal((await download()).data, '\ufeffAd,Özel\r\nÖrnek,[GİZLİ]\r\n');
  await click('#restore');
  await click('#confirm');
  await click('#theme');
  assert.equal(await text('.author'), 'By Atelance');
  for (const width of [320, 360, 390, 412, 600, 768, 920, 921, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForFunction(
      (w) => Boolean(document.querySelector('#sheet .settings')) === w <= 920,
      width,
    );
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    const name = await page.locator('.brand-name').boundingBox();
    const author = await page.locator('.author').boundingBox();
    assert.ok(author && author.y >= name.y + name.height && author.x === name.x);
  }
  for (const [width, height] of [
    [375, 667],
    [390, 844],
    [430, 932],
    [768, 1024],
  ]) {
    await page.setViewportSize({ width, height });
    await page.locator('.dock #download').waitFor();
    await page.waitForFunction(
      () =>
        document.querySelector('.pager').getBoundingClientRect().bottom <=
        document.querySelector('.dock').getBoundingClientRect().top,
    );
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const tap = (sel) => page.locator(sel).tap();
  await tap('#step');
  await page.waitForFunction(() => document.querySelector('#step').title === 'İlk sütuna dön');
  await tap('#step');
  await page.waitForFunction(() => document.querySelector('.scroll').scrollLeft === 0);
  await tap('#report');
  await tap('#confirm');
  await page.waitForFunction(() => {
    const cell = document.querySelector('tbody .guarded').getBoundingClientRect();
    const frame = document.querySelector('.scroll').getBoundingClientRect();
    return (
      cell.right <= frame.right + 1 &&
      cell.left >= document.querySelector('#step').getBoundingClientRect().right
    );
  });
  await tap('#clear');
  await tap('#options');
  await page.fill('#name', '');
  await tap('#dismiss');
  await tap('#download');
  await page.locator('#sheet[open] #name:focus').waitFor();
  assert.equal(await text('#toast'), 'Bir dosya adı girin.');
  await page.fill('#name', 'taşınabilir');
  await page.selectOption('#separator', ';');
  await tap('#bom');
  await tap('#raw');
  const preview = await page.inputValue('textarea');
  assert.match(preview, /^Kaynak;Sayfa;/);
  await tap('#confirm');
  await page.setViewportSize({ width: 1024, height: 720 });
  await page.locator('.workspace .settings').waitFor();
  assert.equal(await page.isVisible('#sheet'), false);
  assert.equal(await page.inputValue('#name'), 'taşınabilir');
  await page.setViewportSize({ width: 375, height: 812 });
  await page.locator('.dock #download').waitFor();
  // Textareas normalize the sample's CRLF record separators to LF.
  assert.deepEqual(await download(), { name: 'taşınabilir.csv', data: preview.replaceAll('\n', '\r\n') });
  await tap('#options');
  const handle = await page.locator('.setting-title').boundingBox();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + 12);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + 147, { steps: 8 });
  await page.mouse.up();
  await page.locator('.dock #download').waitFor();
  await tap('#options');
  assert.equal(await page.inputValue('#name'), 'taşınabilir');
  await page.keyboard.press('Escape');
  await page.locator('.dock #download').waitFor();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await click('#motion');
  assert.equal(
    await page.locator('.shield').evaluate((el) => getComputedStyle(el).animationPlayState),
    'paused',
  );
  await click('#motion');
  assert.equal(
    await page.locator('.shield').evaluate((el) => getComputedStyle(el).animationPlayState),
    'running',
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
