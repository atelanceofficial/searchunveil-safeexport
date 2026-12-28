// Files too large for the page itself: reading in the background, stopping, searching, writing and very wide tables.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { file, launch, parse, visit } from '../support/app.mjs';

let browser;
before(async () => {
  browser = await launch();
});
after(() => browser.close());
const run = (steps, options) => visit(browser, steps, options);

const LINES = 40_000;
const head = 'Kod,İl,Gizli,Not,Detay\r\n';
const line = '001,İzmir,özel@yerel.test,"ilk\r\n""ikinci""",' + 'a'.repeat(60) + '\r\n';
const end = '002,İstanbul,son@yerel.test,=son,son';
const data = head + line.repeat(LINES) + end;
const expected = '\ufeff' + head + line.repeat(LINES) + end.replace('=son', "'=son") + '\r\n';
const big = file('büyük.csv', data);
const settled = (page, pattern) =>
  page.waitForFunction((source) => new RegExp(source).test(document.querySelector('#file-facts').textContent), pattern, { timeout: 30000 });

describe('büyük dosyalar', { concurrency: 3 }, () => {
  it('açılırken durdurulabilir; eski tablo yerinde kalır, önizleme kişisel veri göstermez', () =>
    run(
      async (app, page) => {
        await app.open(file('iptal.csv', head + line.repeat(LINES * 2) + end));
        await page.waitForFunction(() => window.stopped, null, { timeout: 30000 });
        await page.waitForFunction(() => !document.querySelector('dialog[open]'));
        assert.equal(await app.name(), 'trafik-raporu.csv');
        const seen = await page.evaluate(() => window.seen);
        assert.match(seen, /001İzmir\[GİZLİ\]/);
        assert.doesNotMatch(seen, /@/);
        assert.equal(await page.locator('.toast').count(), 0, 'Stopping on purpose needs no message');
      },
      {
        // Presses "Durdur" as soon as the first progress is on the screen.
        before: () =>
          new MutationObserver(() => {
            const bar = document.querySelector('dialog.busy[open] [aria-valuenow]');
            const rows = document.querySelector('.busy-rows');
            if (window.stopped || !bar || !rows || rows.hidden || !Number(bar.getAttribute('aria-valuenow'))) return;
            window.stopped = true;
            window.seen = rows.textContent;
            bar.closest('dialog').querySelector('button').click();
          }).observe(document, { subtree: true, childList: true, attributes: true }),
      },
    ));

  it('sonuna gidilir, düzenlenir, geri alınır; indirilen dosya bire bir aynıdır', () =>
    run(async (app, page) => {
      await app.open(big);
      await app.ready(big.name);
      await settled(page, '40\\.001 satır');
      await app.command('40001. satıra git');
      const cell = page.locator('.cell.guarded, .cell', { hasText: '=son' }).last();
      await cell.waitFor();
      assert.match((await app.rows()).at(-1).join('|'), /002\|İstanbul/);
      await cell.dblclick();
      await page.keyboard.press('Control+a');
      await page.keyboard.type('düzenlendi');
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => /düzenlendi/.test(document.querySelector('#grid').textContent));
      await page.keyboard.press('Control+z');
      await page.waitForFunction(() => /=son/.test(document.querySelector('#grid').textContent));
      await page.click('#download');
      const { bytes } = await app.download(() => page.locator('.popover.guard').getByRole('button', { name: 'Maskelemeden indir' }).click());
      assert.ok(bytes.toString('utf8') === expected, 'The copy equals the source except for the guarded formula');
    }));

  it('yazarken aranır, bölüm bölüm okunur', () =>
    run(async (app, page) => {
      await app.open(big);
      await app.ready(big.name);
      await page.keyboard.press('Control+f');
      // A second word replaces a search that is still running.
      await page.locator('#find-input').fill('izmir');
      await page.locator('#find-input').fill('İSTANBUL');
      await page.waitForFunction(() => document.querySelector('#find-count').textContent === '1 satır', null, { timeout: 20000 });
      assert.match((await app.rows())[0].join('|'), /002\|İstanbul/);
      await page.click('#find-close');
      await page.getByRole('radio', { name: 'Çıktı önizleme' }).click();
      const sections = page.locator('.text-tools select');
      await sections.waitFor();
      await page.waitForFunction(() => /^Kod,İl/.test(document.querySelector('.text-body').textContent));
      await sections.selectOption({ index: (await sections.locator('option').count()) - 1 });
      await page.waitForFunction(() => /'=son,son\r\n$/.test(document.querySelector('.text-body').textContent));
    }));

  it('maskeler ve tekrar temizliği tüm dosyaya işler', () =>
    run(async (app, page) => {
      await app.open(big);
      await app.ready(big.name);
      await app.command('gizli sütununu maskele');
      await page.waitForFunction(() => /veri bulunmadı/.test(document.querySelector('.status-text h2').textContent), null, { timeout: 20000 });
      await app.command('tekrarları kaldır');
      await settled(page, '^\\D*2 satır');
      const { bytes } = await app.download(() => page.click('#download'));
      assert.deepEqual(parse(bytes.toString('utf8')), [
        ['Kod', 'İl', 'Gizli', 'Not', 'Detay'],
        ['001', 'İzmir', '[GİZLİ]', 'ilk\r\n"ikinci"', 'a'.repeat(60)],
        ['002', 'İstanbul', '[GİZLİ]', "'=son", 'son'],
      ]);
    }));

  it('maskelenmiş kopya bire bir iner; hazırlanırken durdurulursa hiçbir dosya inmez', () =>
    run(
      async (app, page) => {
        await app.open(big);
        await app.ready(big.name);
        await app.command('hepsini maskele');
        await page.waitForFunction(() => /veri bulunmadı/.test(document.querySelector('.status-text h2').textContent), null, { timeout: 20000 });
        let given = 0;
        page.on('download', () => given++);
        await page.evaluate(() => (window.mode = 'stop'));
        await page.click('#download');
        await page.waitForFunction(() => window.stopped && !document.querySelector('dialog[open], .export.working'), null, { timeout: 20000 });
        assert.equal(await app.status(), 'Açık kişisel veri bulunmadı');
        assert.equal(await page.locator('.toast').count(), 0, 'Stopping on purpose needs no message');
        await page.evaluate(() => (window.mode = 'go'));
        const { name, bytes } = await app.download(() => page.click('#download'));
        assert.equal(name, 'büyük-nihandar.csv');
        assert.ok(bytes.toString('utf8') === expected.replaceAll(/[^\s,]+@yerel\.test/g, '[GİZLİ]'));
        assert.equal(await app.status(), 'İndirildi');
        assert.equal(given, 1);
      },
      {
        before: () =>
          new MutationObserver(() => {
            if (window.mode !== 'stop' || window.stopped) return;
            const button = document.querySelector('dialog.busy[open] button');
            if (!button) return;
            window.stopped = true;
            button.click();
          }).observe(document, { subtree: true, childList: true, attributes: true }),
      },
    ));

  it('panoya tamamı kopyalanır', () =>
    run(async (app, page) => {
      await app.open(file('orta.csv', head + line.repeat(4000) + end));
      await app.ready('orta.csv');
      await page.click('#copy');
      await page.getByRole('button', { name: 'Maskelemeden kopyala' }).click();
      await page.waitForFunction(() => /4\.001 satır panoya kopyalandı/.test(document.querySelector('.toast')?.textContent), null, { timeout: 20000 });
      const text = await page.evaluate(() => navigator.clipboard.readText());
      assert.ok(text.replaceAll('\r\n', '\n') === (head + line.repeat(4000) + end.replace('=son', "'=son") + '\r\n').replaceAll('\r\n', '\n'));
    }));

  it('bozuk satırı söyler ve açık tabloya dokunmaz', () =>
    run(async (app, page) => {
      await app.open(file('bozuk.csv', head + line.repeat(6000) + 'eksik'));
      await app.dialog.waitFor({ timeout: 20000 });
      assert.match(await app.dialog.innerText(), /6002\. satır/);
      await page.keyboard.press('Escape');
      assert.equal(await app.name(), 'trafik-raporu.csv');
    }));

  it('üç yüz sütunlu tabloda yalnızca görünenler çizilir, çıktı eksilmez', () =>
    run(async (app, page) => {
      const labels = Array.from({ length: 303 }, (_, i) => 'S' + (i + 1));
      await app.open(file('geniş.csv', labels.join(',') + '\n' + labels.map((_, i) => (i === 302 ? '=risk' : 'a')).join(',')));
      await app.ready('geniş.csv');
      assert.ok((await page.locator('.head-cell').count()) < 60);
      await page.click('#audit');
      await page.locator('.guard-line').click();
      await page.waitForFunction(() => {
        const cell = document.querySelector('.cell.guarded, .cell.active')?.getBoundingClientRect();
        const frame = document.querySelector('#grid').getBoundingClientRect();
        return cell && cell.right <= frame.right + 1 && cell.left >= frame.left - 1;
      });
      assert.match((await app.heads()).join(), /S303/);
      await app.command('S303 sütununu maskele');
      const rows = await app.csv();
      assert.equal(rows[1].length, 303);
      assert.equal(rows[1].at(-1), '[GİZLİ]');
    }));

  it('arka planda çalışma izni yoksa sayfada sürer; uzun metin yapıştırılabilir', () =>
    run(
      async (app, page) => {
        const rows = 'A;B\n' + ('ok;' + 'x'.repeat(90) + '\n').repeat(12_000);
        await page.evaluate((text) => {
          const event = new Event('paste', { bubbles: true, cancelable: true });
          Object.defineProperty(event, 'clipboardData', { value: { getData: () => text, files: [], items: [], types: ['text/plain'] } });
          document.body.dispatchEvent(event);
        }, rows);
        await app.dialog.waitFor();
        await app.press('Tabloyu aç');
        await settled(page, '12\\.000 satır');
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360);
        const { bytes } = await app.download(() => page.click('#download'));
        assert.equal(bytes.toString('utf8').split('\r\n').length, 12_002);
      },
      { width: 360, height: 740, touch: true, before: () => (window.Worker = undefined) },
    ));
});
