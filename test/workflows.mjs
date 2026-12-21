import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const file = (name, text) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });

// The offline build embeds the fictional sample files in its script. Check
// all UI markup, including hidden DOM, titles and ARIA labels, separately.
export const interfaceMarkup = (page) =>
  page.locator('body > :not(script)').evaluateAll((nodes) => nodes.map((node) => node.outerHTML).join(''));

export async function testWorkflows(page) {
  page.setDefaultTimeout(20000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const click = (selector) => page.locator(selector).click();
  const text = (selector) => page.locator(selector).textContent();
  const confirm = async () => {
    await click('#confirm');
    await page.locator('#modal').waitFor({ state: 'hidden' });
  };
  const loaded = (name) =>
    page.waitForFunction(
      (value) =>
        document.querySelector('#source').textContent === value &&
        !document.querySelector('.scroll').hasAttribute('aria-busy') &&
        !!document.querySelector('tbody tr'),
      name,
    );
  const rows = (number) =>
    page.waitForFunction(
      (n) =>
        !document.querySelector('.scroll').hasAttribute('aria-busy') &&
        document.querySelectorAll('tbody tr').length === n,
      number,
    );
  const download = async (selector) => {
    const [artifact] = await Promise.all([page.waitForEvent('download'), click(selector)]);
    return { name: artifact.suggestedFilename(), data: await readFile(await artifact.path(), 'utf8') };
  };
  const noOverflow = () =>
    page.evaluate(
      () =>
        ![
          document.documentElement,
          document.querySelector('#content'),
          document.querySelector('#filters'),
        ].some((el) => el.offsetWidth && el.scrollWidth > el.clientWidth + 1),
    );
  await page.setViewportSize({ width: 390, height: 844 });
  await click('#restore');
  await confirm();
  await loaded('trafik-raporu.csv');
  await page.evaluate(() => {
    navigator.clipboard.writeText = async (value) => {
      window.csvText = value;
    };
  });
  assert.equal(await text('#hit-count'), '2');
  await click('#inspect');
  assert.doesNotMatch(await text('#content'), /basin@|000 00/);
  assert.ok(await noOverflow());
  await click('#review-hits');
  await rows(2);
  assert.equal(await page.locator('tbody .sensitive').count(), 2);
  assert.ok(
    await page
      .locator('tbody .sensitive')
      .first()
      .evaluate((cell) => {
        const rect = cell.getBoundingClientRect();
        return (
          rect.right <= document.querySelector('.scroll').getBoundingClientRect().right + 1 &&
          rect.left >= document.querySelector('#step').getBoundingClientRect().right - 1
        );
      }),
  );
  await click('#export-results');
  assert.match(await text('#content'), /maskelenmemiş/);
  await click('#cancel');
  await click('#find');
  await page.fill('#query', 'atelance.test');
  await rows(1);
  assert.ok(await noOverflow());
  await click('#inspect');
  await click('.tool-heading button');
  assert.match(await text('.audit-summary'), /2 \/ 2/);
  assert.equal(await page.isVisible('#save-report'), false);
  await confirm();
  await page.locator('#hit-count').waitFor({ state: 'hidden' });
  assert.doesNotMatch(await interfaceMarkup(page), /basin@|0 \(500\) 000 00 00/);
  await click('#find');
  await page.fill('#query', 'gizli');
  await rows(2);
  assert.equal(await page.locator('tbody .masked button:disabled').count(), 2);
  await click('#copy');
  const redacted = await download('#download');
  assert.equal(redacted.data, await page.evaluate(() => window.csvText));
  assert.equal(redacted.data.match(/\[GİZLİ\]/g).length, 2);
  assert.doesNotMatch(redacted.data, /basin@|000 00/);
  await click('#csv-mode');
  assert.equal(await text('#csv-view pre'), redacted.data);
  await click('#table-mode');
  await page.fill('#query', 'atelance.test');
  await rows(0);
  assert.ok(await page.locator('#export-results').isDisabled());
  await click('#clear');
  await click('#inspect');
  const report = await download('#save-report');
  assert.equal(report.name, 'safeexport-kontrol.csv');
  assert.doesNotMatch(report.data, /basin@|Google|trafik-raporu|Ziyaretçi|Notlar|000 00/);
  assert.match(report.data, /Çıktı,Maskelenmemiş olası hassas hücre,0\r\n/);
  await page.keyboard.press('Control+z');
  await page.locator('#hit-count').waitFor();
  assert.equal(await text('#hit-count'), '2');

  await click('#merge');
  await click('#merge-demo');
  await page.locator('#confirm:enabled').waitFor();
  await confirm();
  await loaded('birlesik.csv');
  assert.equal(await text('#hit-count'), '7');
  assert.ok(await page.isVisible('#sample'));

  // Different separators, a repeated row and free-text PII. Reorder the
  // files, fix a source separator, then exercise both distinct export paths.
  const first = file('bir.csv', '\ufeffAd,İl,Not\n Ada , İzmir ,basin@example.test\nCem,Tire,İzmir\n,,\n');
  const second = file(
    'iki.tsv',
    'İl\tNot\tAd\nİzmir\tikinci@example.test\tAda\nİzmir\t=2\tEce\nİzmirli\t0 (500) 000 00 00\tCan',
  );
  const wrong = file('yanlis.csv', 'Ad,Kod\nA,12');
  await page.setViewportSize({ width: 320, height: 650 });
  await page.setInputFiles('#file', first);
  await loaded('bir.csv');
  // Two rows contain İzmir but only one has a pending email. An edit
  // removing the final hit must not widen the export to the other row.
  await click('#inspect');
  await click('#review-hits');
  await click('#find');
  await page.fill('#query', 'izmir');
  await rows(1);
  await click('tbody .sensitive');
  await page.fill('#content textarea', 'tamam');
  await confirm();
  await rows(0);
  assert.ok(await page.isVisible('#guardFilter'));
  assert.ok(await page.locator('#export-results').isDisabled());
  await click('#undo');
  await rows(1);
  assert.match(await text('tbody'), /basin@example\.test/);
  await click('#clear');
  await click('#merge');
  await click('#merge-current');
  await page.setInputFiles('#merge-files', second);
  await page.locator('#confirm:enabled').waitFor();
  assert.equal(await page.locator('.merge-list > div').count(), 2);
  assert.ok(!(await page.isVisible('#merge-current')));
  await click('#cancel');
  await click('#inspect');
  await page.check('#mask-1');
  await confirm();
  await click('#merge');
  assert.ok(!(await page.isVisible('#merge-current')));
  await click('#cancel');
  await page.setInputFiles('#file', [second, wrong, first]);
  await page.locator('.merge-list .invalid').waitFor();
  assert.ok(await page.locator('#confirm').isDisabled());
  assert.ok(!(await page.locator('#include-source').isChecked()));
  assert.ok(await noOverflow());
  await page.getByLabel('yanlis.csv listeden kaldır').click();
  await page.getByLabel('bir.csv yukarı taşı').click();
  await page.getByLabel('iki.tsv ayırıcı').selectOption(',');
  await page.locator('.merge-list .invalid').waitFor();
  assert.ok(await page.locator('#confirm').isDisabled());
  await page.getByLabel('iki.tsv ayırıcı').selectOption('\t');
  await page.locator('#confirm:enabled').waitFor();
  assert.match(await text('.merge-state'), /1 dosya hizalanacak/);
  await page.check('#include-source');
  await confirm();
  await loaded('birlesik.csv');
  await click('#changes');
  assert.match(await text('#content'), /bir.csv3 satıriki.tsv3 satır/);
  await confirm();
  const raw = await download('#download');
  assert.match(raw.data, /^\ufeffAd,İl,Not,Kaynak dosya\r\n" Ada "," İzmir ",basin@example.test,bir.csv/);
  assert.match(raw.data, /Ece,İzmir,'=2,iki.tsv\r\n/);
  await click('#columns');
  assert.ok(await page.getByLabel('İlk satırı başlık').isDisabled());
  await page.getByLabel('Kaynak dosya', { exact: true }).uncheck();
  await confirm();
  await click('#inspect');
  await click('.tool-heading button');
  await page.check('#trim');
  await page.check('#drop-empty');
  await page.check('#dedup');
  await confirm();
  await page.setViewportSize({ width: 1366, height: 800 });
  await rows(4);
  const csv =
    "\ufeffAd,İl,Not\r\nAda,İzmir,[GİZLİ]\r\nCem,Tire,İzmir\r\nEce,İzmir,'=2\r\nCan,İzmirli,[GİZLİ]\r\n";
  assert.equal((await download('#download')).data, csv);
  assert.match(await text('#changes'), /1 boş satır çıkarıldı · 1 tekrar çıkarıldı/);
  await click('#undo');
  await rows(6);
  assert.equal(await page.locator('thead th').count(), 4);
  await click('#inspect');
  await click('.tool-heading button');
  for (const id of ['trim', 'drop-empty', 'dedup']) await page.check('#' + id);
  await confirm();
  await rows(4);
  await click('#find');
  await page.fill('#query', 'izmir');
  await click('#search-config');
  await page.selectOption('#search-column', '1');
  await page.check('#search-exact');
  await confirm();
  await rows(2);
  assert.match(await text('#scope'), /İl · Tam eşleşme/);
  assert.match(await text('#download'), /Tümünü indir/);
  await click('#export-results');
  await page.fill('#subset-name', 'bölge.csv');
  assert.deepEqual(await download('#confirm'), {
    name: 'bölge.csv',
    data: "\ufeffAd,İl,Not\r\nAda,İzmir,[GİZLİ]\r\nEce,İzmir,'=2\r\n",
  });
  assert.equal((await download('#download')).data, csv);
  await click('#clear');
  await click('#report');
  await confirm();
  await rows(1);
  await click('#export-results');
  assert.equal((await download('#confirm')).data, "\ufeffAd,İl,Not\r\nEce,İzmir,'=2\r\n");
  await click('#clear');

  // A file that starts well but fails beyond the header preview must not
  // leave a partial merge. This explicitly goes through the worker bridge.
  const later = file('gec.csv', 'Ad,İl,Not\n' + 'Ece,İzmir,örnek\n'.repeat(15000) + 'Hata,eksik\n');
  await click('#merge');
  await page.setInputFiles('#merge-files', [later]);
  assert.ok(await page.locator('#confirm').isDisabled());
  const extra = await page.evaluateHandle(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(['Ad,İl,Not\nAda,İzmir,örnek'], 'ek.csv'));
    return dt;
  });
  await page.dispatchEvent('#modal', 'dragover', { dataTransfer: extra });
  assert.ok(await page.isVisible('#modal.merge-hover'));
  await page.dispatchEvent('#modal', 'drop', { dataTransfer: extra });
  assert.equal(await page.locator('.merge-list > div').count(), 2);
  assert.equal(await page.isVisible('#modal.merge-hover'), false);
  await page.locator('#confirm:enabled').waitFor();
  await click('#confirm');
  await page.locator('#error').waitFor();
  assert.match(await text('#error'), /gec.csv.*15002\. satır/);
  await click('#cancel');
  assert.equal((await download('#download')).data, csv);

  // A failed disk write must not silently broaden a subset to the full CSV.
  await page.evaluate(() => {
    window.showSaveFilePicker = async () => ({
      createWritable: async () => ({
        write() {
          throw new DOMException('No space', 'QuotaExceededError');
        },
        abort() {
          window.subsetAborted = true;
        },
      }),
    });
    const dt = new DataTransfer();
    dt.items.add(new File(['Ad,Not\n' + 'Deniz,deniz@example.test\n'.repeat(10000)], 'bir.csv'));
    dt.items.add(new File(['Not;Ad\n' + '=2;Ece\n'.repeat(45)], 'iki.csv'));
    document
      .querySelector('#hero')
      .dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  });
  await page.locator('#confirm:enabled').waitFor();
  await confirm();
  await loaded('birlesik.csv');
  assert.equal(await text('#hit-count'), '99+');
  await click('#inspect');
  await page.check('#mask-1');
  await confirm();
  await click('#find');
  await page.fill('#query', 'Ece');
  await page.waitForFunction(() => document.querySelector('#range').textContent.includes('/ 45 satır'));
  await click('#export-results');
  assert.match(await text('#content'), /45 eşleşen satır/);
  await page.check('#subset-disk');
  await click('#confirm');
  await page.locator('#error').waitFor();
  assert.match(await text('#error'), /Aynı sonuçlar/);
  assert.ok(await page.evaluate(() => window.subsetAborted));
  assert.ok(!(await page.isChecked('#subset-disk')));
  const retry = await download('#confirm');
  assert.equal(retry.name, 'birlesik-guvenli-sonuclar.csv');
  assert.equal(retry.data, '\ufeffAd,Not\r\n' + "Ece,'=2\r\n".repeat(45));
  const whole = await download('#download');
  assert.equal(
    whole.data === '\ufeffAd,Not\r\n' + 'Deniz,[GİZLİ]\r\n'.repeat(10000) + "Ece,'=2\r\n".repeat(45),
    true,
  );
  await click('#clear');
}
