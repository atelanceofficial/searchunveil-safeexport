// Every size from a small phone to a wide monitor, and the gestures of a touch screen.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { file, launch, still, visit } from '../support/app.mjs';
import { customers } from '../support/customers.mjs';

let browser;
before(async () => {
  browser = await launch();
});
after(() => browser.close());
const run = (steps, options) => visit(browser, steps, options);
const phone = { width: 390, height: 844, touch: true };

/** Everything that sticks out of the page, is cut off, or lies on top of something else. */
const faults = () => {
  const found = [];
  const { innerWidth: w, innerHeight: h } = window;
  if (document.documentElement.scrollWidth > w) found.push(`page is ${document.documentElement.scrollWidth} wide`);
  if (document.documentElement.scrollHeight > h) found.push(`page is ${document.documentElement.scrollHeight} high`);
  const visible = (element) => element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const named = (element) => element.id || element.getAttribute('aria-label') || element.textContent.trim().slice(0, 30) || element.className;
  for (const element of document.querySelectorAll('button, input, select, h1, h2, #status p, #file-name, .brand *')) {
    if (!visible(element) || element.closest('#grid, #text-view, .popover, dialog, .panel-body')) continue;
    const box = element.getBoundingClientRect();
    if (!box.width || !box.height) continue;
    if (box.left < -0.5 || box.right > w + 0.5 || box.top < -0.5 || box.bottom > h + 0.5) found.push(`${named(element)} leaves the page: ${[box.left, box.top, box.right, box.bottom].map(Math.round)}`);
  }
  const buttons = [...document.querySelectorAll('header button, header a, #command-input, .tools button, #export button, #export input, #status button, #view-choice button, .panel-foot button')].filter((element) => visible(element) && element.getBoundingClientRect().width);
  for (const [i, one] of buttons.entries())
    for (const other of buttons.slice(i + 1)) {
      if (one.contains(other) || other.contains(one)) continue;
      const a = one.getBoundingClientRect();
      const b = other.getBoundingClientRect();
      const across = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (across > 1 && down > 1) found.push(`${named(one)} and ${named(other)} overlap by ${Math.round(across)} x ${Math.round(down)}`);
    }
  return found;
};

describe('ekran boyutları', { concurrency: 3 }, () => {
  for (const [name, sizes] of [
    ['telefon', [[320, 568], [320, 650], [360, 640], [360, 740], [375, 667], [390, 844], [412, 915], [430, 932]]],
    ['yatay telefon ve tablet', [[568, 320], [667, 375], [844, 390], [600, 960], [768, 1024], [820, 1180], [1024, 768], [1180, 820]]],
    ['masaüstü', [[1024, 600], [1280, 620], [1280, 720], [1366, 768], [1440, 900], [1920, 1080], [2560, 1440]]],
  ])
    it(`${name}: hiçbir şey taşmaz ya da üst üste binmez`, () =>
      run(
        async (app, page) => {
          const bad = [];
          for (const [width, height] of sizes) {
            await page.setViewportSize({ width, height });
            await still(page);
            for (const fault of await page.evaluate(faults)) bad.push(`${width} x ${height}: ${fault}`);
            assert.ok(await page.getByRole('img', { name: 'Nihandar', exact: true }).isVisible(), `${width} x ${height}: the name`);
            assert.match(await page.locator('.brand').innerText(), /By Atelance/);
            // The way out is always in reach.
            const box = await page.locator('#download').boundingBox();
            assert.ok(box && box.y + box.height <= height && box.height >= 36, `${width} x ${height}: download button`);
            const rows = await page.locator('.grid-row').count();
            assert.ok(rows >= 2, `${width} x ${height}: ${rows} rows`);
          }
          assert.deepEqual(bad, []);
        },
        { touch: name !== 'masaüstü' },
      ));

  it('dizüstü: yanıtın düğmeleri ile geçmişin okları üst üste binmez', () =>
    run(async (app, page) => {
      await app.command('hepsini maskele');
      await app.command('notlar sütununu gizle');
      await app.command('kaynağa göre toplam ziyaretçi');
      await page.locator('#panel .bars').waitFor();
      for (const [width, height] of [[1240, 700], [1280, 800], [1366, 768], [1440, 900]]) {
        await page.setViewportSize({ width, height });
        await still(page);
        assert.deepEqual(await page.evaluate(faults), [], `${width} x ${height}`);
        assert.ok(await page.locator('#status').getByRole('button', { name: /^Geri al/ }).isVisible());
      }
    }));

  it('telefon: açılan sayfanın düğmelerini hiçbir not örtmez', () =>
    run(async (app, page) => {
      await app.command('kaynak sütununu gizle');
      await page.locator('.toast', { hasText: 'Geri al' }).waitFor();
      await page.locator('#download').tap();
      await page.getByRole('button', { name: 'Maskele ve indir' }).waitFor();
      await still(page);
      assert.equal(await page.locator('.toast').count(), 0);
    }, phone));

  it('telefon: çıktı ayarları sayfası, sürükleyerek kapanır ve ayarları korur', () =>
    run(async (app, page) => {
      await app.command('hepsini maskele');
      await page.locator('.export-summary').tap();
      const sheet = page.locator('dialog.export-sheet[open]');
      await sheet.getByLabel('Dosya adı').fill('taşınabilir');
      await sheet.getByRole('radio', { name: 'Noktalı virgül' }).tap();
      const grip = await sheet.locator('.panel-grip').boundingBox();
      const middle = grip.x + grip.width / 2;
      // Let go too early: it springs back.
      await page.mouse.move(middle, grip.y + 8);
      await page.mouse.down();
      await page.mouse.move(middle, grip.y + 60, { steps: 12 });
      await page.waitForTimeout(120);
      await page.mouse.up();
      await page.waitForTimeout(700);
      assert.ok(await sheet.isVisible());
      assert.ok(Math.abs((await sheet.locator('.panel-grip').boundingBox()).y - grip.y) < 1);
      await page.mouse.move(middle, grip.y + 8);
      await page.mouse.down();
      await page.mouse.move(middle, grip.y + 330, { steps: 10 });
      await page.mouse.up();
      await page.waitForFunction(() => !document.querySelector('dialog[open]'));
      assert.match(await app.text('.export-summary'), /taşınabilir\.csv/);
      const { name, bytes } = await app.download(() => page.locator('#download').tap());
      assert.equal(name, 'taşınabilir.csv');
      assert.match(bytes.toString('utf8'), /^\ufeffKaynak;Sayfa;/);
      // On a wide window the same settings stand in the strip again.
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.waitForTimeout(200);
      assert.equal(await page.locator('#export').getByLabel('Dosya adı').inputValue(), 'taşınabilir');
      assert.equal(await page.locator('#export').getByRole('radio', { name: 'Noktalı virgül' }).getAttribute('aria-checked'), 'true');
    }, phone));

  it('telefon: açık ayar sayfası, ekran genişleyince kendi yerine döner', () =>
    run(async (app, page) => {
      await page.locator('.export-summary').tap();
      await page.locator('dialog.export-sheet[open]').getByLabel('Dosya adı').fill('döndü');
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.waitForFunction(() => !document.querySelector('dialog[open]'));
      assert.equal(await page.locator('#export').getByLabel('Dosya adı').inputValue(), 'döndü');
    }, phone));

  for (const [title, id, words] of [
    ['Veri kontrolü', '#audit', /E-posta/],
    ['Sütunlar', '#columns', /Ziyaretçi/],
    ['Tarifler', '#recipes', /Tarif adı|tarif/],
  ])
    it(`telefon: ${title} aşağıdan açılır, çekerek, dokunarak ve Escape ile kapanır`, () =>
      run(async (app, page) => {
        const panel = page.locator('#panel');
        const open = async () => {
          await page.locator(id).tap();
          await page.waitForTimeout(320);
          assert.match(await panel.innerText(), words);
        };
        const gone = () => page.waitForFunction(() => document.querySelector('#panel').hidden);
        await open();
        const wide = await panel.evaluate((element) => [element, element.querySelector('.panel-body')].some((own) => own.scrollWidth > own.clientWidth + 1));
        assert.equal(wide, false, 'Nothing sticks out sideways');
        const grip = await panel.locator('.panel-grip').boundingBox();
        await page.mouse.move(grip.x + grip.width / 2, grip.y + 8);
        await page.mouse.down();
        await page.mouse.move(grip.x + grip.width / 2, grip.y + 400, { steps: 10 });
        await page.mouse.up();
        await gone();
        await page.waitForTimeout(260);
        await open();
        await page.locator('.panel-scrim').tap({ position: { x: 20, y: 20 } });
        await gone();
        await page.waitForTimeout(260);
        await open();
        await page.keyboard.press('Escape');
        await gone();
      }, phone));

  it('telefon: tablo kayar, metin görünümü satırları sarar', () =>
    run(async (app, page) => {
      const before = await page.locator('#grid').boundingBox();
      await page.locator('#grid').evaluate((grid) => grid.scrollTo({ top: 200 }));
      await page.waitForFunction(() => document.body.classList.contains('deep'));
      await still(page);
      const after = await page.locator('#grid').boundingBox();
      // The table slides up over the picture.
      assert.ok(after.y < before.y - 80, `${before.y} to ${after.y}`);
      await app.fileMenu('Çıktıyı metin olarak gör');
      const text = page.locator('.text-body');
      await page.waitForFunction(() => /^Kaynak,Sayfa/.test(document.querySelector('.text-body').textContent));
      const content = await text.evaluate((element) => element.textContent);
      await page.getByRole('button', { name: 'Uzun satırları alta geçir' }).tap();
      assert.ok(await text.evaluate((element) => element.scrollWidth <= element.clientWidth + 1));
      assert.equal(await text.evaluate((element) => element.textContent), content);
      await page.locator('.text-back').tap();
      assert.ok(await page.locator('#grid').isVisible());
    }, phone));

  it('telefon: dokunma alanları yeterince büyük', () =>
    run(async (app, page) => {
      const small = await page.evaluate(() =>
        [...document.querySelectorAll('header button, header a, .tools button, #export button, #status button, #command button')]
          .filter((element) => element.checkVisibility() && element.getBoundingClientRect().width)
          .map((element) => {
            const box = element.getBoundingClientRect();
            const x = box.left + box.width / 2;
            const y = box.top + box.height / 2;
            // The area that answers a finger may be larger than what is drawn.
            const reaches = (dx, dy) => element.contains(document.elementFromPoint(x + dx, y + dy));
            const tall = [-21, 21].every((dy) => y + dy < 0 || y + dy > innerHeight || reaches(0, dy));
            const wide = [-21, 21].every((dx) => x + dx < 0 || x + dx > innerWidth || reaches(dx, 0));
            return tall && wide ? null : `${element.id || element.textContent.trim() || element.getAttribute('aria-label')}: ${Math.round(box.width)} x ${Math.round(box.height)}`;
          })
          .filter(Boolean),
      );
      assert.deepEqual(small, []);
    }, phone));

  it('hareket azaltılmışsa hiçbir şey kaymaz, her şey çalışır', () =>
    run(async (app, page) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.locator('#audit').tap();
      assert.ok(await page.locator('#panel').isVisible());
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => document.querySelector('#panel').hidden && !document.querySelector('.panel-scrim'));
      await page.locator('#theme').tap();
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light');
      await app.command('ziyaretçiye göre büyükten küçüğe sırala');
      assert.ok((await app.rows())[0].includes('12.480'));
    }, phone));

  it('telefon: liste ekrandan geniş değildir, tutarlar ve “Maskele” kesilmez', () =>
    run(
      async (app, page) => {
        const wide = file('uzun.csv', `Müşteri Unvanı,Bütçe Kodu Açıklaması,Gerçekleşen Tutar (TL),Kalan Bütçe Tutarı (TL),E-posta\n${Array.from({ length: 90 }, (_, i) => `Çok Uzun Unvanlı Ticaret Limited Şirketi ${i},Açıklama metni ${i},"${1 + i}.234.567,89 TL","${100 + i}.765.432,10 TL",ad.soyad${i}@example.test`).join('\n')}\n`);
        for (const own of [customers(120), wide]) {
          await app.open(own);
          await app.ready(own.name);
          for (const width of [320, 360, 375, 390, 430]) {
            await page.setViewportSize({ width, height: 740 });
            await still(page);
            const cut = await page.evaluate(() => {
              const grid = document.querySelector('#grid');
              const right = grid.getBoundingClientRect().right + 0.5;
              const found = getComputedStyle(grid).overflowX === 'hidden' ? [] : ['the list scrolls sideways'];
              for (const element of grid.querySelectorAll('.cell.numeric .value, .mask')) {
                if (!element.checkVisibility()) continue;
                if (element.scrollWidth > element.clientWidth + 1 && element.matches('.value')) found.push(`${element.textContent} is cut`);
                if (element.getBoundingClientRect().right > right) found.push(`${element.textContent || 'ring'} leaves the list`);
              }
              return found;
            });
            assert.deepEqual(cut, [], `${own.name} at ${width}`);
          }
        }
      },
      { ...phone, width: 390 },
    ));

  it('telefon: durum cümlesi kesilmez, önizlemede yeni değer bütün görünür', () =>
    run(async (app, page) => {
      const cut = (selector) => page.locator(selector).evaluateAll((all) => all.filter((own) => own.checkVisibility() && own.scrollWidth > own.clientWidth + 1).map((own) => own.textContent));
      await app.open(customers());
      await app.ready('müşteriler.csv');
      for (const width of [320, 390, 768]) {
        await page.setViewportSize({ width, height: 844 });
        await still(page);
        assert.deepEqual(await cut('#status p, #status h2'), [], `${width}: status`);
        await app.command('paylaşıma hazırla', { enter: false });
        await page.waitForSelector('.cell ins');
        assert.deepEqual(await cut('.cell ins'), [], `${width}: new values`);
        await page.fill('#command-input', '');
        await page.waitForFunction(() => !document.querySelector('.cell ins'));
      }
    }, phone));

  it('en dar telefon: okunması istenen sütunun adı ve ne yapılacağı bütün görünür', () =>
    run(
      async (app, page) => {
        const notes = ['Eşi yarın öğleden sonra tekrar arayacağını bize söyledi', 'Kargo yarın sabah teslim edilecek dedi ve kapattı', 'Fatura adresi güncellendi ve yeni sipariş bekleniyor'];
        const own = file('servis.csv', `Ad Soyad,Telefon,Görüşme\n${notes.map((note, i) => `Ayşe Yılmaz,0532 111 22 1${i},${note}`).join('\n')}\n`);
        await app.open(own);
        await app.ready(own.name);
        await app.command('hepsini maskele');
        await page.getByRole('heading', { name: 'Açık veri bulunmadı' }).waitFor();
        for (const [width, height] of [[320, 568], [340, 640], [360, 740], [390, 844]]) {
          await page.setViewportSize({ width, height });
          await still(page);
          const cut = await page.locator('#status :is(h2, p)').evaluateAll((all) => all.filter((own) => own.scrollHeight > own.clientHeight + 1 || own.scrollWidth > own.clientWidth + 1).map((own) => own.textContent));
          assert.deepEqual(cut, [], `${width} x ${height}`);
          assert.deepEqual(await page.evaluate(faults), [], `${width} x ${height}`);
        }
        assert.match(await app.detail(), /^“Görüşme” sütununu okuyun/);
      },
      { ...phone, width: 320, height: 568 },
    ));

  it('telefon: “Sıradakini göster” satırı işaretler, satırdan hücre ve sütun menüsüne geçilir', () =>
    run(async (app, page) => {
      const own = customers(120);
      await app.open(own);
      await app.ready(own.name);
      const marked = page.locator('.grid-row.current');
      assert.equal(await marked.count(), 0);
      await page.locator('#status').getByRole('button', { name: 'Sıradakini göster' }).tap();
      await marked.waitFor();
      assert.equal(await marked.count(), 1);
      await page.locator('.grid-row').nth(2).tap();
      const panel = page.locator('#panel');
      await panel.getByRole('button', { name: 'E-posta: hücre işlemleri' }).tap();
      const menu = page.getByRole('menu', { name: 'Hücre işlemleri' });
      assert.match(await menu.innerText(), /Düzenle[\s\S]*Tüm e-postaları maskele/);
      await menu.getByRole('menuitem', { name: 'Düzenle' }).tap();
      assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'E-posta');
      await page.keyboard.press('Escape');
      assert.ok(await panel.isVisible(), 'Escape leaves the field, not the row');
      await page.waitForTimeout(300);
      await panel.getByRole('button', { name: 'Tutar', exact: true }).tap();
      const column = page.locator('.column-popover');
      await column.waitFor();
      assert.match(await column.innerText(), /Ortanca[\s\S]*Toplam/);
      const chart = await column.locator('svg').first().boundingBox();
      assert.ok(chart.x >= 0 && chart.x + chart.width <= 390, 'The picture of the values fits');
    }, phone));

  it('telefon: sütunlar paneli döndürünce dolar, parmağa göre büyük alanlar', () =>
    run(async (app, page) => {
      const own = file('genis.csv', `${Array.from({ length: 60 }, (_, i) => `Sütun adı ${i + 1}`)}\n${Array.from({ length: 60 }, (_, i) => i)}\n`);
      await app.open(own);
      await app.ready(own.name);
      await page.setViewportSize({ width: 844, height: 390 });
      await page.locator('#columns').tap();
      const lines = page.locator('#panel .column-line');
      await lines.first().waitFor();
      await still(page);
      const few = await lines.count();
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForFunction((least) => document.querySelectorAll('#panel .column-line').length > least, few);
      await still(page);
      const small = await page.evaluate(() =>
        [...document.querySelectorAll('#panel .switch, #panel .column-open, #panel .grip, #panel .panel-foot .link')]
          .filter((element) => {
            const body = document.querySelector('#panel .panel-body').getBoundingClientRect();
            const box = element.getBoundingClientRect();
            return element.closest('.panel-foot') || (box.top > body.top + 24 && box.bottom < body.bottom - 24);
          })
          .map((element) => {
            const box = element.getBoundingClientRect();
            const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
            const reaches = (dx, dy) => element.contains(document.elementFromPoint(x + dx, y + dy));
            const extent = (at) => Array.from({ length: 87 }, (_, i) => i - 43).filter(at).length;
            return extent((d) => reaches(d, 0)) >= 43 && extent((d) => reaches(0, d)) >= 43 ? null : `${element.className} ${element.getAttribute('aria-label') ?? element.textContent}: ${Math.round(box.width)} x ${Math.round(box.height)}`;
          })
          .filter(Boolean),
      );
      assert.deepEqual(small, []);
      // Even on the smallest phone a name can be told from the next one.
      await page.setViewportSize({ width: 320, height: 640 });
      await still(page);
      const cut = await page.evaluate(() => [...document.querySelectorAll('#panel .column-open > span')].filter((name) => name.scrollWidth > name.clientWidth).length);
      assert.equal(cut, 0);
    }, phone));
});
