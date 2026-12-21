import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Run in the same page as the studio tests, including in the offline build.
// No OS picker or clipboard access is needed for these tests.
export async function testCapacity(page) {
  page.setDefaultTimeout(45000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1366, height: 800 });
  const click = (selector) => page.locator(selector).click();
  const text = (selector) => page.locator(selector).textContent();
  const upload = (name, content) =>
    page.setInputFiles('#file', { name, mimeType: 'text/csv', buffer: Buffer.from(content) });
  const loaded = (name) =>
    page.waitForFunction(
      (n) =>
        document.querySelector('#source').textContent === n &&
        document.querySelector('tbody tr') &&
        !document.querySelector('.scroll').hasAttribute('aria-busy'),
      name,
    );
  const range = (needle) =>
    page.waitForFunction((n) => document.querySelector('#range').textContent.includes(n), needle);
  await click('#restore');
  await click('#confirm');
  await loaded('trafik-raporu.csv');
  await page.evaluate(() => {
    window.showSaveFilePicker = async ({ suggestedName }) => {
      const state = (window.disk = { suggestedName, parts: [], closed: false, aborted: false });
      return {
        async createWritable() {
          return {
            async write(chunk) {
              state.parts.push(chunk);
              if (window.outputMode === 'cancel') document.querySelector('#stop').click();
              if (window.outputMode === 'full') throw new DOMException('Device full', 'QuotaExceededError');
            },
            async close() {
              state.closed = true;
            },
            async abort() {
              state.aborted = true;
            },
          };
        },
      };
    };
    // Cancel after at least one successful read, before the final record.
    const observer = new MutationObserver(() => {
      const progress = document.querySelector('#work progress').value;
      if (progress > 0 && progress < 100) {
        window.sampleText = document.querySelector('#work .opening-preview').textContent;
        observer.disconnect();
        document.querySelector('#stop').click();
        window.didCancel = true;
      }
    });
    observer.observe(document.querySelector('#percent'), { childList: true });
  });

  const head = 'Kod,İl,Gizli,Not,Detay\r\n';
  const line = '001,İzmir,özel@yerel.test,"ilk\r\n""ikinci""",' + 'a'.repeat(60) + '\r\n';
  const end = '002,İstanbul,son@yerel.test,=son,son';
  const data = head + line.repeat(60_000) + end;
  assert.ok(Buffer.byteLength(data) > 5 * 1024 ** 2);
  await upload('iptal.csv', data);
  await page.waitForFunction(() => window.didCancel && !document.querySelector('#work').open);
  assert.equal(await text('#source'), 'trafik-raporu.csv');
  assert.equal(await page.isVisible('#modal'), false);
  assert.match(await page.evaluate(() => window.sampleText), /001İzmir\[GİZLİ\]/);
  assert.doesNotMatch(await page.evaluate(() => window.sampleText), /@/);
  assert.equal(await text('#work .opening-preview'), '');

  await upload('büyük.csv', data);
  await loaded('büyük.csv');
  assert.equal(await text('#work .opening-preview'), '');
  await range('60.001');
  assert.equal(await text('#summary'), '1 hücre korundu');
  assert.equal(await page.isVisible('#saveDisk'), true);
  await click('#range');
  await page.fill('#content input', await page.locator('#content input').getAttribute('max'));
  await click('#confirm');
  await page.locator('tbody .guarded').waitFor();
  assert.match(await text('tbody'), /002İstanbul/);
  await click('tbody .guarded');
  await page.fill('#content textarea', 'düzenlendi');
  await click('#confirm');
  await page.waitForFunction(() => document.querySelector('#undo').hidden === false);
  assert.equal(await text('#summary'), 'Riskli ön ek bulunamadı');
  await click('#undo');
  await page.waitForSelector('tbody .guarded');

  await click('#find');
  await page.fill('#query', 'izmir');
  await page.fill('#query', 'İSTANBUL');
  await range('1–1 / 1 satır');
  assert.match(await text('tbody'), /002İstanbul/);
  await click('#csv-mode');
  await page.locator('#csv-view pre .csv-header').waitFor();
  assert.equal(await page.isVisible('#csv-nav'), true);
  await click('#csv-section');
  await page.fill('#content input', await page.locator('#content input').getAttribute('max'));
  await click('#confirm');
  await page.waitForFunction(() =>
    document.querySelector('#csv-view pre').textContent.includes('002,İstanbul'),
  );
  assert.match(await text('#csv-view pre'), /,'=son,son\r\n$/);
  const expected = '\ufeff' + head + line.repeat(60_000) + end.replace('=son', "'=son") + '\r\n';
  const [download] = await Promise.all([page.waitForEvent('download'), click('#download')]);
  assert.equal((await readFile(await download.path(), 'utf8')) === expected, true);
  await click('#saveDisk');
  await page.waitForFunction(() => window.disk?.closed);
  const written = await page.evaluate(async () => {
    const { parts, suggestedName, aborted } = window.disk;
    const blob = new Blob(parts);
    return {
      text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(await blob.arrayBuffer()),
      count: parts.length,
      suggestedName,
      aborted,
    };
  });
  assert.ok(written.count > 1);
  assert.equal(written.suggestedName, 'büyük-guvenli.csv');
  assert.equal(written.aborted, false);
  assert.equal(written.text === expected, true);
  await page.evaluate(() => {
    window.outputMode = 'cancel';
  });
  await click('#saveDisk');
  await page.waitForFunction(() => window.disk.aborted && !document.querySelector('#work').open);
  assert.equal(await page.evaluate(() => window.disk.parts.length), 1);
  assert.equal(await page.evaluate(() => window.disk.closed), false);
  assert.equal(await page.isVisible('#modal'), false);
  await page.evaluate(() => {
    window.outputMode = 'full';
  });
  await click('#saveDisk');
  await page.waitForSelector('#modal[open]');
  assert.equal(await page.evaluate(() => window.disk.aborted && !window.disk.closed), true);
  assert.match(await text('#content'), /yeterli alan yok/);
  assert.equal(await text('#confirm'), 'CSV indir');
  const [retry] = await Promise.all([page.waitForEvent('download'), click('#confirm')]);
  assert.equal((await readFile(await retry.path(), 'utf8')) === expected, true);
  assert.equal(retry.suggestedFilename(), written.suggestedName);
  assert.equal(await text('#source'), 'büyük.csv');
  await page.evaluate(() => {
    window.outputMode = '';
    window.csvText = null;
    navigator.clipboard.writeText = async (text) => {
      window.csvText = text;
    };
  });
  await click('#copy');
  await page.waitForFunction(() => window.csvText?.includes('002,İstanbul'));
  assert.equal((await page.evaluate(() => window.csvText)) === expected, true);
  if (await page.evaluate(() => !!window.ClipboardItem)) {
    await page.evaluate(() => {
      window.csvText = null;
      navigator.clipboard.write = async ([item]) => {
        const blob = await item.getType('text/plain');
        window.csvText = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await blob.arrayBuffer());
      };
    });
    await click('#copy');
    await page.waitForFunction(
      () =>
        window.csvText?.includes('002,İstanbul') ||
        document.querySelector('#toast').textContent.includes('Pano kullanılamadı'),
    );
    assert.equal((await page.evaluate(() => window.csvText)) === expected, true);
  }
  await click('#columns');
  await page.getByLabel('Gizli maskele').check();
  await page.getByLabel('Çıktıda aynı', { exact: false }).check();
  await click('#confirm');
  await page.waitForFunction(() => document.querySelector('#changes').textContent.includes('59.999'));
  await page.waitForSelector('#csv-view pre .csv-header');
  assert.equal(await page.isVisible('#csv-nav'), false);
  assert.doesNotMatch(await text('#csv-view pre'), /@yerel/);
  assert.match(await text('#csv-view pre'), /002,İstanbul,\[GİZLİ\],'=son/);

  await upload('bozuk.csv', head + line.repeat(3000) + 'eksik');
  await page.waitForSelector('#error');
  assert.match(await text('#error'), /3002\. satırda/);
  await click('#cancel');
  assert.equal(await text('#source'), 'büyük.csv');

  // Windowing a very wide table must never affect export selection.
  const labels = Array.from({ length: 303 }, (_, i) => 'S' + (i + 1));
  const values = labels.map((_, i) => (i === 302 ? '=risk' : 'a'));
  await upload('geniş.csv', labels.join(',') + '\n' + values.join(','));
  await click('#confirm');
  await loaded('geniş.csv');
  assert.ok((await page.locator('thead th').count()) < 100);
  await click('#column-section');
  await page.fill('#content input', '303');
  await click('#confirm');
  await page.locator('tbody .guarded').waitFor();
  assert.match(await text('thead'), /S303/);
  await page.waitForFunction(() => {
    const cell = document.querySelector('tbody .guarded').getBoundingClientRect();
    const rect = document.querySelector('.scroll').getBoundingClientRect();
    return cell.right <= rect.right + 1 && cell.left >= rect.left;
  });
  await click('#columns');
  await page.getByLabel('S303 maskele').check();
  await click('#confirm');
  await click('#csv-mode');
  assert.ok((await text('#csv-view pre')).endsWith(',[GİZLİ]\r\n'));

  await page.setViewportSize({ width: 360, height: 740 });
  await page.evaluate(() => {
    // Test the same large-file path when workers are disabled by the host.
    window.Worker = undefined;
    const event = new Event('paste', { bubbles: true, cancelable: true });
    const rows = 'A;B\n' + ('ok;' + 'x'.repeat(90) + '\n').repeat(60_000);
    Object.defineProperty(event, 'clipboardData', { value: { getData: () => rows } });
    document.body.dispatchEvent(event);
  });
  await click('#confirm');
  await loaded('veri.csv');
  await range('60.000');
  await click('#csv-mode');
  await page.locator('#csv-view pre .csv-header').waitFor();
  assert.ok((await text('#csv-view pre')).startsWith('\uFEFFA,B\r\nok,x'));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360);
}
