import { chromium, webkit } from 'playwright-core';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { testCapacity } from './capacity.mjs';
import { testWorkflows, interfaceMarkup } from './workflows.mjs';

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
    await page.route(/^https?:/, (route) =>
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
  assert.equal(await page.locator('#protection-map .protected').count(), 2);
  const output = page.locator('#csv-view pre');
  assert.equal(await output.isVisible(), false);
  await click('#csv-mode');
  assert.equal(await output.isVisible(), true);
  assert.equal(await page.locator('#expand').getAttribute('aria-label'), 'CSV’yi genişlet');
  assert.equal(await page.isVisible('table'), false);
  assert.equal(await page.locator('#csv-mode').getAttribute('aria-pressed'), 'true');
  await click('#select-csv');
  assert.ok(
    await output.evaluate((area) => window.getSelection().toString().trim() === area.textContent.trim()),
  );
  await click('#table-mode');
  assert.equal(await output.textContent(), '');
  assert.equal(await page.locator('#open svg').evaluate((el) => el.getBBox().width > 0), true);
  const mark = page.locator('.brand-mark');
  const markColor = () => mark.evaluate((svg) => getComputedStyle(svg).fill);
  const initialColor = await markColor();
  assert.deepEqual(
    await mark
      .locator('use')
      .evaluateAll((parts) =>
        parts.map((part) => part.getBBox().width > 0 && getComputedStyle(part).animationName === 'none'),
      ),
    [true, true, true],
  );
  await page.locator('link[rel="icon"]').evaluate(async (link) => {
    const icon = new Image();
    icon.src = link.href;
    await icon.decode();
  });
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
  const paste = (value, selector = 'body') =>
    page.evaluate(
      ({ value, selector }) => {
        const e = new Event('paste', { bubbles: true, cancelable: true });
        Object.defineProperty(e, 'clipboardData', { value: { getData: () => value } });
        return document.querySelector(selector).dispatchEvent(e);
      },
      { value, selector },
    );
  assert.equal(await paste('değişmez', '#name'), true);
  assert.equal(await page.isVisible('#modal'), false);
  assert.equal(await paste('A,B\n1,2'), false);
  assert.equal(await page.inputValue('#content textarea'), 'A,B\n1,2');
  await click('#cancel');
  assert.equal(await text('#source'), 'trafik-raporu.csv');
  await click('#paste');
  await page.fill(
    '#content textarea',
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
  assert.doesNotMatch(await interfaceMarkup(page), /@example/);
  await page.keyboard.press('/');
  assert.equal(await page.locator('#query').evaluate((el) => el === document.activeElement), true);
  await page.fill('#query', 'example.org');
  assert.equal(await page.locator('tbody tr').count(), 0);
  await page.fill('#query', 'ÖYKÜ');
  assert.equal(await page.locator('tbody tr').count(), 1);
  await click('tbody td:nth-child(2) button');
  await page.fill('#content textarea', 'Cem');
  await click('#confirm');
  await click('#undo');
  assert.match(await text('tbody'), /Öykü/);
  await page.locator('#separator input[value=";"]').check();
  await page.fill('#name', 'şirket.csv');
  const result = await download();
  assert.equal(result.name, 'şirket.csv');
  assert.equal(result.data, '\ufeffAd;Adres;Not\r\nÇağrı;[GİZLİ];\'  =4\r\nÖykü;[GİZLİ];"çok\nsatır"\r\n');
  await click('#csv-mode');
  assert.equal(await page.isVisible('#filters'), false);
  assert.equal(await output.textContent(), result.data);
  await click('#bom');
  assert.equal((await download()).data, result.data.slice(1));
  assert.equal(await output.textContent(), result.data.slice(1));
  assert.doesNotMatch(await output.textContent(), /@example/);
  await click('#reset');
  assert.match(await output.textContent(), /^\ufeffAd,Adres,Not/);
  await click('#find');
  assert.equal(await page.inputValue('#query'), 'ÖYKÜ');
  assert.equal(await page.locator('tbody tr').count(), 1);
  await page.keyboard.press('Escape');
  await click('#csv-mode');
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
  assert.equal(await text('#source-format'), 'TSV');
  assert.equal(await page.isVisible('table'), true);
  assert.equal(await output.textContent(), '');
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
  await page.locator('#separator input[value="tab"]').check();
  assert.equal((await download()).data, '\ufeffA\tB\r\n1\t2\r\n');
  await upload('risk.csv', 'Ad,Özel,Etiket\n=Örnek,+gizli,@dahildeğil');
  await click('#confirm');
  await click('#csv-mode');
  assert.match(await output.textContent(), /gizli/);
  await click('#columns');
  await page.getByLabel('Özel maskele').check();
  await page.getByLabel('Etiket', { exact: true }).uncheck();
  await click('#confirm');
  assert.doesNotMatch(await output.textContent(), /gizli|dahildeğil/);
  await click('#report');
  assert.doesNotMatch(await text('#content'), /gizli|dahildeğil/);
  assert.equal(await text('.guard-list code'), "'=Örnek");
  await click('.guard-list button');
  assert.equal(await page.inputValue('#content textarea'), '=Örnek');
  await page.fill('#content textarea', 'Örnek');
  await page.mouse.click(4, 4);
  assert.equal(await page.isVisible('#modal'), true);
  await click('#confirm');
  assert.equal(await text('#summary'), 'Riskli ön ek bulunamadı');
  assert.equal((await download()).data, '\ufeffAd,Özel\r\nÖrnek,[GİZLİ]\r\n');
  assert.equal(await page.locator('#protection-map .protected').count(), 0);
  await click('#restore');
  await click('#confirm');
  await click('#theme');
  assert.notEqual(await markColor(), initialColor);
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
  await tap('#csv-mode');
  assert.ok(await output.isVisible());
  const beforeWrap = await output.textContent();
  await tap('#wrap-csv');
  assert.equal(await output.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), true);
  assert.equal(await output.textContent(), beforeWrap);
  await tap('#wrap-csv');
  await tap('#expand');
  assert.equal(await page.locator('#expand').getAttribute('aria-expanded'), 'true');
  assert.ok((await output.boundingBox()).height > 600);
  await tap('#expand');
  await tap('#table-mode');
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
  await page.locator('#separator input[value=";"]').check();
  await tap('#bom');
  await tap('#raw');
  const preview = await text('#content pre');
  assert.match(preview, /^Kaynak;Sayfa;/);
  await tap('#confirm');
  await page.setViewportSize({ width: 1024, height: 720 });
  await page.locator('.workspace .settings').waitFor();
  assert.equal(await page.isVisible('#sheet'), false);
  assert.equal(await page.inputValue('#name'), 'taşınabilir');
  await page.setViewportSize({ width: 375, height: 812 });
  await page.locator('.dock #download').waitFor();
  assert.deepEqual(await download(), { name: 'taşınabilir.csv', data: preview });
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
  await tap('#csv-mode');
  assert.equal(await output.textContent(), preview);
  await tap('#options');
  await page.locator('#separator input[value="tab"]').check();
  await tap('#dismiss');
  assert.match(await output.textContent(), /^Kaynak\tSayfa/);
  await tap('#report');
  await tap('#confirm');
  assert.equal(await page.locator('tbody tr').count(), 2);
  assert.equal(await output.textContent(), '');
  // Cross multiple rendering blocks, including a line break inside a field.
  const records = Array.from({ length: 500 }, (_, i) =>
    i === 159 ? '159,"iki\r\nsatır"' : i + ',Kayıt ' + i,
  );
  await upload('çok-parçalı.csv', ['Sıra,Metin', ...records].join('\r\n'));
  await page.getByText('çok-parçalı.csv', { exact: true }).waitFor();
  await tap('#csv-mode');
  await output.locator('span').nth(3).waitFor({ state: 'attached' });
  const large = await download();
  assert.equal(large.data, await output.textContent());
  assert.match(large.data, /159,"iki\r\nsatır"\r\n160,Kayıt 160/);
  await tap('#select-csv');
  assert.equal(
    await output.evaluate((area) => {
      const e = new Event('copy', { bubbles: true, cancelable: true });
      let captured;
      Object.defineProperty(e, 'clipboardData', { value: { setData: (_, value) => (captured = value) } });
      area.dispatchEvent(e);
      return e.defaultPrevented && captured === area.textContent;
    }),
    true,
  );
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => {
      throw new Error('Permission denied');
    };
  });
  await tap('#copy');
  assert.equal(await text('#content pre'), large.data);
  await tap('#confirm');
  await testWorkflows(page);
  await testCapacity(page);
  assert.deepEqual(errors, []);
  if (!process.env.STUDIO_URL)
    assert.deepEqual(
      requests.filter((s) => !s.startsWith('data:') && !s.startsWith('blob:')),
      [url],
    );
  console.log('Studio passed browser checks:', url);
} finally {
  await browser.close();
}
