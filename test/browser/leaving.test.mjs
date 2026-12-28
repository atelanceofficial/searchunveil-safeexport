// What is asked before anything leaves the page, and how far an answer goes.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { file, launch, parse, visit } from '../support/app.mjs';

let browser;
before(async () => {
  browser = await launch();
});
after(() => browser.close());
const run = (steps, options) => visit(browser, steps, options);

const people = file('liste.csv', 'Şehir,E-posta,Telefon\nİzmir,ada@example.test,0532 111 22 33\nVan,can@example.test,0533 111 22 33\n');
const calls = file(
  'aramalar.csv',
  [
    'No,Görüşme',
    '1,Müşteri teslimatın geciktiğini söyledi ve yarın yeniden aranmak istedi',
    '2,"Fatura adresinin değişmesini istedi, yeni adresi yarın gönderecek"',
    '3,"Ürünü çok beğenmiş, kardeşi için bir tane daha sipariş etmeyi düşünüyor"',
  ].join('\n'),
);
/** The question itself; on a narrow screen the last one is still sliding away. */
const guard = (page) => page.locator('.popover.guard:not([inert])');
const asked = async (page) => ((await guard(page).isVisible()) ? (await guard(page).innerText()).replace(/\s+/g, ' ') : '');
const answer = (page, name) => guard(page).getByRole('button', { name, exact: true }).click();
const rowsOf = ({ bytes }) => parse(bytes.toString('utf8'));
const pending = (page, count) => page.waitForFunction((own) => new RegExp(`^${own} hücre`).test(document.querySelector('.status-text h2').textContent), count);
/** Copies with the keyboard and waits for the note, which comes after the clipboard has been filled. */
const noted = (page, words) => page.waitForFunction((own) => document.querySelector('.toast:last-child')?.textContent.includes(own), words);

describe('çıkmadan önce', { concurrency: 3 }, () => {
  it('verilen izin yalnız sorulan veriyi kapsar', () =>
    run(async (app, page) => {
      await app.open(people);
      await app.ready(people.name);
      await app.command('telefonları maskele');
      await pending(page, 2);
      await page.click('#download');
      assert.match(await asked(page), /^2 hücre maskelenmemiş Bu değerler dosyayı alan herkese açık olur\. Maskele ve indir Maskelemeden indir$/);
      assert.deepEqual(rowsOf(await app.download(() => answer(page, 'Maskelemeden indir')))[1], ['İzmir', 'ada@example.test', '[GİZLİ]']);
      // The same again needs no answer, but the phone numbers were never part of it.
      await app.download(() => page.click('#download'));
      await page.locator('#grid').focus();
      await page.keyboard.press('Control+z');
      await pending(page, 4);
      await page.click('#download');
      assert.match(await asked(page), /^4 hücre maskelenmemiş/);
      await page.keyboard.press('Escape');
      await page.click('#copy');
      assert.match(await asked(page), /^4 hücre maskelenmemiş .* Maskele ve kopyala Maskelemeden kopyala$/);
      assert.deepEqual(rowsOf(await app.download(async () => (await page.keyboard.press('Escape'), await page.click('#download'), await answer(page, 'Maskele ve indir'))))[2], [
        'Van',
        '[GİZLİ]',
        '[GİZLİ]',
      ]);
    }));

  it('sorunun adı ve açıklaması ekran okuyucuya söylenir, odak güvenli yanıttadır', () =>
    run(async (app, page) => {
      await app.open(people);
      await app.ready(people.name);
      await page.click('#download');
      const { role, name, text, focus } = await guard(page).evaluate((own) => ({
        role: own.getAttribute('role'),
        name: document.getElementById(own.getAttribute('aria-labelledby'))?.textContent,
        text: document.getElementById(own.getAttribute('aria-describedby'))?.textContent,
        focus: document.activeElement.textContent,
      }));
      assert.deepEqual([role, name, text, focus], ['dialog', '4 hücre maskelenmemiş', 'Bu değerler dosyayı alan herkese açık olur.', 'Maskele ve indir']);
    }));

  it('tablodan kopyalanan liste de sorulur, tek satır sorulmaz', () =>
    run(async (app, page) => {
      await app.open(people);
      await app.ready(people.name);
      await page.locator('.grid-row [data-place="0"]').first().click();
      await page.keyboard.press('Shift+End');
      await page.keyboard.press('Control+c');
      await noted(page, '3 hücre kopyalandı. 2 hücre maskelenmemiş');
      await page.keyboard.press('Control+a');
      await page.keyboard.press('Control+c');
      await guard(page).waitFor();
      assert.match(await asked(page), /^4 hücre maskelenmemiş Bu değerler yapıştırdığınız yerde açıkça görünür\./);
      await answer(page, 'Maskele ve kopyala');
      await noted(page, '6 hücre kopyalandı');
      assert.doesNotMatch(await app.toast(), /maskelenmemiş/);
      assert.deepEqual(
        (await app.rows()).map((row) => row.slice(1)),
        [
          ['İzmir', '[GİZLİ]', '[GİZLİ]'],
          ['Van', '[GİZLİ]', '[GİZLİ]'],
        ],
      );
      assert.equal(await page.evaluate(() => document.activeElement.id), 'grid', 'The keyboard is back in the table');
    }));

  it('“tümünü seç” sayfanın yazılarını değil tabloyu seçer', () =>
    run(async (app, page) => {
      await app.open(people);
      await app.ready(people.name);
      await page.click('#audit');
      await page.locator('#panel').waitFor();
      await page.keyboard.press('Control+a');
      await page.waitForFunction(() => /^6 hücre seçili/.test(document.querySelector('.status-text h2').textContent));
      assert.equal(await page.evaluate(() => String(getSelection())), '');
      await page.keyboard.press('Control+c');
      await guard(page).waitFor();
      // Whatever the browser itself selects, the cells are not in it.
      await page.keyboard.press('Escape');
      const native = await page.evaluate(() => (getSelection().selectAllChildren(document.body), String(getSelection())));
      assert.doesNotMatch(native, /ada@example\.test|0532/);
    }));

  it('metin önizlemesinden kopyalanan da sorulur', () =>
    run(async (app, page) => {
      await app.open(people);
      await app.ready(people.name);
      await page.getByRole('radio', { name: 'Çıktı önizleme' }).click();
      await page.waitForFunction(() => /ada@/.test(document.querySelector('.text-body').textContent));
      await page.getByRole('button', { name: 'Tümünü seç' }).click();
      await page.keyboard.press('Control+c');
      await guard(page).waitFor();
      assert.match(await asked(page), /^4 hücre maskelenmemiş .* Maskele ve kopyala/);
      await page.keyboard.press('Escape');
      await page.evaluate(() => {
        const text = document.querySelector('.text-body');
        const own = document.createRange();
        own.setStart(text.lastChild, 0);
        own.setEnd(text.lastChild, text.lastChild.length - 2);
        getSelection().removeAllRanges();
        getSelection().addRange(own);
        text.focus();
      });
      await page.keyboard.press('Control+c');
      await guard(page).waitFor();
      assert.match(await asked(page), /^Seçtiğiniz metinde maskelenmemiş veri olabilir .* Tümünü maskele Maskelemeden kopyala$/);
      await answer(page, 'Tümünü maskele');
      await page.waitForFunction(() => /\[GİZLİ\],\[GİZLİ\]/.test(document.querySelector('.text-body').textContent));
    }));

  it('metin sütunu aynı soruda gizlenebilir', () =>
    run(async (app, page) => {
      const mixed = file('karma.csv', calls.buffer.toString().split('\n').map((line, i) => line + (i ? `,kisi${i}@example.test` : ',E-posta')).join('\n'));
      await app.open(mixed);
      await app.ready(mixed.name);
      await page.click('#download');
      assert.match(await asked(page), /^3 hücre maskelenmemiş .*“Görüşme” sütununu da maskele Metindeki adların hepsi tanınmaz\./);
      // Without the switch the column stays, and the status asks a person to read it.
      const first = rowsOf(await app.download(() => answer(page, 'Maskele ve indir')));
      assert.match(first[1][1], /^Müşteri teslimatın/);
      assert.equal(first[1][2], '[GİZLİ]');
      assert.match(await app.detail(), /^“Görüşme” sütununu bir de siz okuyun\./);
      await page.locator('#status').getByRole('button', { name: 'Metni göster' }).click();
      await page.keyboard.press('Control+z');
      await pending(page, 3);
      await page.click('#download');
      assert.doesNotMatch(await asked(page), /Görüşme/, 'Said once for every file');
      await page.keyboard.press('Escape');
      await app.open(file('yeni.csv', mixed.buffer));
      if (await app.dialog.count()) await app.press('Dosyayı aç');
      await app.ready('yeni.csv');
      await page.click('#download');
      await guard(page).getByRole('switch', { name: /Görüşme/ }).click();
      const second = rowsOf(await app.download(() => answer(page, 'Maskele ve indir')));
      assert.deepEqual(second.slice(1).map((row) => row.slice(1)), Array(3).fill(['[GİZLİ]', '[GİZLİ]']));
    }));

  it('yalnız metin sütunu varsa bir kez sorulur', () =>
    run(async (app, page) => {
      await app.open(calls);
      await app.ready(calls.name);
      await page.click('#download');
      assert.match(await asked(page), /^“Görüşme” sütununu bir de siz okuyun .* Metni göster Sütunu maskele ve indir Olduğu gibi indir$/);
      await app.download(() => answer(page, 'Olduğu gibi indir'));
      await app.download(() => page.click('#download'));
      await page.click('#copy');
      await noted(page, '3 satır panoya kopyalandı');
    }));

  it('dosya adı birini ele veriyorsa söylenir ve değiştirilebilir', () =>
    run(async (app, page) => {
      await app.open(file('ada@example.test.csv', 'Şehir,Tutar\nİzmir,5\nVan,6\n'));
      await app.ready('ada@example.test.csv');
      await page.click('#download');
      assert.match(await asked(page), /^Dosya adında kişisel veri olabilir .* Adı değiştir Bu adla indir$/);
      await answer(page, 'Adı değiştir');
      await page.keyboard.type('özet');
      assert.equal((await app.download(() => page.click('#download'))).name, 'özet.csv');
    }));

  it('panoya giden metin dosyanın adını ele vermez', () =>
    run(async (app, page) => {
      await app.open(file('Ayşe Yılmaz bordro.csv', 'Ay,Tutar\nOcak,5\nŞubat,6\n'));
      await app.ready('Ayşe Yılmaz bordro.csv');
      const copied = async (format) => {
        await app.format(format);
        await page.evaluate(() => navigator.clipboard.writeText('henüz değil'));
        await page.click('#copy');
        await page.waitForFunction(async () => (await navigator.clipboard.readText()) !== 'henüz değil');
        assert.equal(await asked(page), '');
        return page.evaluate(() => navigator.clipboard.readText());
      };
      assert.match(await copied('SQL'), /CREATE TABLE "tablo"/);
      await noted(page, '2 satır panoya kopyalandı. Kişisel veri olabileceği için dosya adı yazılmadı.');
      assert.match(await copied('Web sayfası'), /<title>Tablo<\/title>[^]*<h1 id="title">Tablo<\/h1>/);
      await page.locator('#export .name input').fill('Mart özeti');
      assert.match(await copied('SQL'), /CREATE TABLE "mart_ozeti"/);
    }));

  it('kopyalanan satır, başlıktaki açık adları da sayar', () =>
    run(async (app, page) => {
      await app.open(file('puantaj.csv', 'Tarih;Ayşe Yılmaz Giriş;Ayşe Yılmaz Çıkış\n01.03.2026;08:00;17:00\n02.03.2026;08:05;17:10\n'));
      await app.ready('puantaj.csv');
      await page.locator('#grid').getByRole('rowheader').first().click();
      await page.locator('#panel').getByRole('button', { name: 'Kopyala', exact: true }).click();
      await noted(page, 'Satır kopyalandı. 2 hücre maskelenmemiş');
      assert.match(await page.evaluate(() => navigator.clipboard.readText()), /^Tarih: 01\.03\.2026\nAyşe Yılmaz Giriş: 08:00/);
    }));

  it('arama satır gizliyorsa hangi satırların çıkacağı sorulur', () =>
    run(async (app, page) => {
      await app.open(people);
      await app.ready(people.name);
      await page.click('#find-open');
      await page.keyboard.type('Van');
      await page.waitForFunction(() => /1 satır/.test(document.querySelector('#find-count').textContent));
      const both = /^1 satır görünüyor, tabloda 2 satır var Bulunan 1 satırı (indir|kopyala) Tüm 2 satırı \1$/;
      await page.click('#copy');
      assert.match(await asked(page), both);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Control+s');
      assert.match(await asked(page), both);
      await answer(page, 'Bulunan 1 satırı indir');
      assert.match(await asked(page), /^1 satırda maskelenmemiş veri var/);
      const found = await app.download(() => answer(page, 'Maskelemeden indir'));
      assert.equal(found.name, 'liste-nihandar-sonuclar.csv');
      assert.deepEqual(rowsOf(found).slice(1), [['Van', 'can@example.test', '0533 111 22 33']]);
      // What was agreed to for one row is no answer for the whole table.
      await page.click('#download');
      await answer(page, 'Tüm 2 satırı indir');
      assert.match(await asked(page), /^4 hücre maskelenmemiş/);
      assert.equal(rowsOf(await app.download(() => answer(page, 'Maskele ve indir'))).length, 3);
      // The text shows every row, so there the button can only mean all of them.
      await page.getByRole('radio', { name: 'Çıktı önizleme' }).click();
      await app.download(() => page.click('#download'));
    }));

  it('maskeleme sürerken gelen komut dosyayı açık bırakamaz', () =>
    run(async (app, page) => {
      const many = file('çok.csv', 'No,Telefon\n' + Array.from({ length: 120000 }, (_, i) => `${i},0532 ${100 + (i % 900)} 22 ${10 + (i % 90)}`).join('\n'));
      await app.open(many);
      await app.ready(many.name);
      const out = [];
      page.on('download', (own) => out.push(own));
      await page.fill('#command-input', '');
      await page.click('#download');
      await answer(page, 'Maskele ve indir');
      // Given before the masks are on: both commands end up in one step.
      await app.command('telefonların maskesini kaldır');
      await page.waitForFunction(() => !document.querySelector('.export.working') && !document.querySelector('dialog[open]'), null, { timeout: 25000 });
      if (await guard(page).isVisible()) {
        assert.match(await asked(page), /^120\.000 hücre maskelenmemiş/);
        assert.equal(out.length, 0);
      } else {
        // On a fast computer the copy was already out, and then it has to be the masked one.
        const { bytes } = { bytes: await (await import('node:fs/promises')).readFile(await out[0].path()) };
        assert.doesNotMatch(bytes.toString('utf8'), /0532/);
      }
    }));

  it('süren bir değişiklik beklenir: kopya da pano da eski tabloyu taşıyamaz', () =>
    run(async (app, page) => {
      const many = file('stok.csv', 'No,Ürün,Hasta No,Tutar\n' + Array.from({ length: 60000 }, (_, i) => `${i + 1},Ürün ${i % 50},H${100000 + i},${(i * 7) % 900}`).join('\n'));
      await app.open(many);
      await app.ready(many.name);
      const out = [];
      page.on('download', (own) => out.push(own));
      await app.command('hasta no sütununu gizle', { enter: false });
      // Both in one breath, as with the keyboard: the change has not even begun to run when the copy is asked for.
      const first = await app.download(() =>
        page.evaluate(() => {
          document.querySelector('#command-input').form.requestSubmit();
          document.querySelector('#download').click();
          document.querySelector('#download').click();
        }),
      );
      assert.deepEqual(rowsOf(first)[0], ['No', 'Ürün', 'Tutar']);
      await page.waitForTimeout(400);
      assert.equal(out.length, 1, 'Pressed twice while it waits, it leaves once');
      // Straight out of a cell that is still being written in.
      const write = async (row, text) => {
        await page.locator('.grid-row .cell', { hasText: new RegExp(`^Ürün ${row}$`) }).first().dblclick();
        await page.locator('textarea.editor').waitFor();
        await page.keyboard.press('Control+a');
        await page.keyboard.type(text);
      };
      await write(0, 'masa');
      assert.equal(rowsOf(await app.download(() => page.click('#download')))[1][1], 'masa');
      await write(1, 'sandalye');
      assert.deepEqual(rowsOf(await app.download(() => page.keyboard.press('Control+s'))).slice(1, 3).map((row) => row[1]), ['masa', 'sandalye']);
      assert.equal(await page.locator('textarea.editor').count(), 0);
      // The same in the panel of a row, where the field has a button of its own to keep it.
      const row = page.locator('#panel');
      await page.locator('.grid-row .cell').first().click();
      await row.getByRole('button', { name: 'Ürün değerini düzenle' }).click();
      await row.getByLabel('Ürün', { exact: true }).fill('dolap');
      await row.getByRole('button', { name: 'Sonraki satır' }).click();
      await row.getByRole('button', { name: 'Ürün değerini düzenle' }).click();
      await row.getByLabel('Ürün', { exact: true }).fill('lamba');
      assert.deepEqual(rowsOf(await app.download(() => page.click('#download'))).slice(1, 3).map((own) => own[1]), ['dolap', 'lamba']);
    }));

  it('durdurulan bir değişiklikten sonra hiçbir şey çıkmaz', () =>
    run(async (app, page) => {
      const many = file('uzun.csv', 'No,Ürün,Hasta No\n' + Array.from({ length: 400000 }, (_, i) => `${i + 1},Ürün ${i % 50},H${100000 + i}`).join('\n'));
      await app.open(many);
      await app.ready(many.name);
      const out = [];
      page.on('download', (own) => out.push(own));
      await app.command('hasta no sütununu gizle', { enter: false });
      await page.press('#command-input', 'Enter');
      await page.click('#download');
      const stop = page.locator('dialog[open], #status').getByRole('button', { name: 'Durdur' }).first();
      if (await stop.click({ timeout: 3000 }).then(() => true, () => false)) {
        await page.waitForTimeout(1500);
        const left = out.length ? rowsOf({ bytes: await (await import('node:fs/promises')).readFile(await out[0].path()) })[0] : null;
        // Whoever stops too late has the change; the table from before never leaves.
        assert.ok(!left || !left.includes('Hasta No'), String(left));
      }
    }));

  it('başlıktaki kişisel veri de sorulur, arama açıkken bile', () =>
    run(async (app, page) => {
      const asks = file('liste.csv', 'Şehir,Telefonunuz (örn. 0532 123 45 67),Tutar\nİzmir,var,10\nVan,yok,20\nİzmir,var,30\n');
      await app.open(asks);
      await app.ready(asks.name);
      await page.click('#find-open');
      await page.keyboard.type('İzmir');
      await page.waitForFunction(() => /2 satır/.test(document.querySelector('#find-count').textContent));
      await page.click('#download');
      await answer(page, 'Bulunan 2 satırı indir');
      assert.match(await asked(page), /^Başlıkta maskelenmemiş veri var Bu değerler dosyayı alan herkese açık olur\. Maskele ve indir Maskelemeden indir$/);
      await page.keyboard.press('Escape');
      await page.click('.take');
      const popover = page.locator('.popover:not([inert])');
      assert.match(await popover.innerText(), /Başlıkta maskelenmemiş veri var\./);
      const found = rowsOf(await app.download(() => popover.getByRole('button', { name: 'Maskele ve indir', exact: true }).click()));
      assert.deepEqual(found, [['Şehir', 'Telefonunuz (örn. [GİZLİ])', 'Tutar'], ['İzmir', 'var', '10'], ['İzmir', 'var', '30']]);
    }));

  it('sonuçlara verilen ad dosyanın içine de yazılır, eskisi kalmaz', () =>
    run(async (app, page) => {
      const own = file('Mehmet Yılmaz bordro.csv', 'Şehir,Tutar\nİzmir,10\nVan,20\nİzmir,30\n');
      await app.open(own);
      await app.ready(own.name);
      await page.click('#find-open');
      await page.keyboard.type('İzmir');
      await page.waitForFunction(() => /2 satır/.test(document.querySelector('#find-count').textContent));
      for (const kind of [/Web sayfası/, /SQL/]) {
        await page.locator('#export .more').click();
        await page.getByRole('menuitemradio', { name: kind }).click();
        await page.click('.take');
        const popover = page.locator('.popover:not([inert])');
        await popover.locator('input').fill('özet');
        const { name, bytes } = await app.download(() => popover.locator('form button.full').first().click());
        assert.match(name, /^özet\.(?:html|sql)$/);
        assert.doesNotMatch(bytes.toString('utf8'), /Mehmet|Yılmaz|bordro/i);
        assert.match(bytes.toString('utf8'), /<title>özet<\/title>|CREATE TABLE "ozet"/);
      }
    }));

  it('yanıttaki adlar, tablonun sütunundan bilinir: azı görünse de sorulur', () =>
    run(async (app, page) => {
      const names = 'Ayşe Demir,Mehmet Kaya,Fatma Çelik,Ali Şahin,Zeynep Yıldız,Hasan Aydın,Elif Arslan,Murat Doğan,Emine Kılıç,Hüseyin Aslan,Hatice Çetin,İbrahim Kara,Meryem Koç,Osman Kurt,Rojda Kxylm,Berzan Qoser,Şerwan Tatos,Dilgeş Amedi'.split(',');
      const own = file('kayıt.csv', 'Kod,Alan,Tutar\n' + names.map((name, i) => `${i + 1},${name},${i < 14 ? 10 : 100 + i}`).join('\n'));
      await app.open(own);
      await app.ready(own.name);
      await app.command('alana göre toplam tutar en yüksek 3');
      const panel = page.locator('#panel');
      await panel.getByRole('button', { name: 'Kopyala', exact: true }).click();
      assert.match(await asked(page), /^3 hücre maskelenmemiş/);
      await answer(page, 'Maskele ve kopyala');
      await noted(page, 'kopyalandı');
      const text = await page.evaluate(() => navigator.clipboard.readText());
      assert.doesNotMatch(text, /Dilgeş|Amedi|Tatos|Qoser/);
      assert.equal(text.match(/\[GİZLİ\]/g).length, 3);
      // Opened as a table of its own, the answer still knows whom it is about.
      await panel.getByRole('button', { name: 'Tablo olarak aç', exact: true }).click();
      await page.waitForFunction(() => /^3 hücre maskelenmemiş/.test(document.querySelector('.status-text h2').textContent));
    }));

  for (const [where, options, prepare] of [
    ['kontrol paneli açıkken', {}, (page) => page.click('#audit')],
    ['tablo büyütülmüşken', {}, (page) => page.click('#expand')],
    ['yatay telefonda', { width: 844, height: 390, touch: true }, null],
    ['arama açık telefonda', { width: 390, height: 844, touch: true }, async (page) => (await page.tap('#find-open'), page.keyboard.type('Müşteri'))],
    ['alçak pencerede', { width: 720, height: 450 }, null],
  ])
    it(`okunması gereken metin ${where} de söylenir`, () =>
      run(async (app, page) => {
        await app.open(calls);
        await app.ready(calls.name);
        await prepare?.(page);
        await page.waitForTimeout(300);
        await app.download(async () => {
          await page.click('#download');
          await app.agree();
        });
        await page.waitForFunction(
          () =>
            [...document.querySelectorAll('.toast:last-child, .status-text p')].some((own) => {
              const box = own.getBoundingClientRect();
              return /“Görüşme” sütununu (?:bir de siz )?okuyun/.test(own.textContent) && box.height > 0 && box.bottom <= innerHeight + 1 && box.top >= 0 && own.checkVisibility({ visibilityProperty: true });
            }),
          null,
          { timeout: 4000 },
        );
      }, options));
});
