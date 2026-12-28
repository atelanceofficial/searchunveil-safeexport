// Several files at once: joined into one table, or listed.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { gzipSync } from 'node:zlib';
import { file, launch, visit } from '../support/app.mjs';
import { hiddenBook, image, workbook, zip } from '../support/fixtures.mjs';

let browser;
before(async () => {
  browser = await launch();
});
after(() => browser.close());
const run = (steps, options) => visit(browser, steps, options);

const cities = [
  ['İl', 'Kod'],
  ['İzmir', '001'],
];
const book = [
  ['İl', 'Kod', 'Not'],
  ['İzmir', '001', "'=3+4"],
  ['Ankara', '002', 'arda@example.test'],
];

describe('birleştirme', { concurrency: 3 }, () => {
  const join = async (app) => {
    await app.dialog.getByRole('button', { name: 'Birleştir', exact: true }).and(app.page.locator(':enabled')).click();
    await app.ready('birlesik.csv');
  };

  it('örnek dosyalar', () =>
    run(async (app, page) => {
      await page.click('#merge');
      await page.getByRole('button', { name: 'İki örnek dosyayla dene' }).click();
      await join(app);
      assert.match(await app.facts(), /^Örnek veri/);
      assert.equal(await app.status(), '7 hücre maskelenmemiş');
    }));

  it('farklı biçimler, sütun sırası ve bölüm seçimi', () =>
    run(async (app, page) => {
      await app.open(
        file('dönemler.xlsx', workbook('xlsx', true)),
        file('il.csv', 'Kod,Not,İl\n099,kayıt,Van'),
        file('liste.json', '[{"İl":"Muş","Kod":42,"Not":"x"}]'),
      );
      await app.field('dönemler.xlsx dosyasının bölümü').selectOption('1');
      await join(app);
      assert.deepEqual(await app.csv(), [...book, ['Van', '099', 'kayıt'], ['Muş', '42', 'x']]);
      assert.match(await app.facts(), /^3 dosyadan/);
    }));

  it('yanlış başlık, sıra, ayırıcı ve kaynak sütunu', () =>
    run(
      async (app, page) => {
        const first = file('bir.csv', '\ufeffAd,İl,Not\n Ada , İzmir ,basin@example.test\nCem,Tire,İzmir\n,,\n');
        const second = file('iki.tsv', 'İl\tNot\tAd\nİzmir\tikinci@example.test\tAda\nİzmir\t=2\tEce\nİzmirli\t0 (500) 000 00 00\tCan');
        await app.open(second, file('yanlis.csv', 'Ad,Kod\nA,12'), first);
        const go = app.dialog.getByRole('button', { name: 'Birleştir', exact: true });
        await app.dialog.locator('li small.issue').first().waitFor();
        assert.ok(await go.isDisabled());
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        await app.dialog.getByRole('button', { name: 'yanlis.csv dosyasını listeden çıkar' }).click();
        await app.dialog.getByRole('button', { name: 'bir.csv dosyasını yukarı taşı' }).click();
        await app.field('iki.tsv dosyasının ayırıcısı').selectOption(',');
        await app.dialog.locator('li small.issue').first().waitFor();
        assert.ok(await go.isDisabled());
        await app.field('iki.tsv dosyasının ayırıcısı').selectOption('\t');
        await page.waitForFunction(() => /1 dosyanın sütunları yeniden sıralanacak/.test(document.querySelector('.merge-state')?.textContent));
        await page.getByText('Dosya adlarını ayrı bir sütuna ekle').click();
        await join(app);
        assert.deepEqual(await app.csv(), [
          ['Ad', 'İl', 'Not', 'Kaynak dosya'],
          [' Ada ', ' İzmir ', 'basin@example.test', 'bir.csv'],
          ['Cem', 'Tire', 'İzmir', 'bir.csv'],
          ['', '', '', 'bir.csv'],
          ['Ada', 'İzmir', 'ikinci@example.test', 'iki.tsv'],
          ['Ece', 'İzmir', "'=2", 'iki.tsv'],
          ['Can', 'İzmirli', '0 (500) 000 00 00', 'iki.tsv'],
        ]);
      },
      { width: 390, height: 844, touch: true },
    ));

  it('açık dosya eklenir, hatalı dosya yarım birleştirme bırakmaz', () =>
    run(async (app, page) => {
      await app.opens(file('bir.csv', 'Ad,İl,Not\nAda,İzmir,a'), [
        ['Ad', 'İl', 'Not'],
        ['Ada', 'İzmir', 'a'],
      ]);
      await page.click('#merge');
      await page.getByRole('button', { name: 'Açık dosyayı ekle' }).click();
      await app.dialog.locator('input[type=file]').setInputFiles([file('gec.csv', 'Ad,İl,Not\n' + 'Ece,İzmir,örnek\n'.repeat(15000) + 'Hata,eksik\n')]);
      await app.dialog.getByRole('button', { name: 'Birleştir', exact: true }).and(page.locator(':enabled')).click();
      await page.waitForFunction(() => /gec\.csv.*15\.?002\. satır/s.test([...document.querySelectorAll('dialog .issue:not([hidden])')].map((own) => own.textContent).join()), null, { timeout: 20000 });
      await page.keyboard.press('Escape');
      await app.ready('bir.csv');
      assert.equal((await app.csv()).length, 2);
    }));

  it('JSON sayıları birleşince de aynı kalır', () =>
    run(async (app) => {
      await app.open(file('bir.json', '[{"x":1.125}]'), file('iki.json', '[{"x":3000.5}]'));
      await join(app);
      const { bytes } = await app.download(() => app.command('json olarak indir'));
      assert.deepEqual(JSON.parse(bytes.toString('utf8')).map(({ x }) => x), [1.125, 3000.5]);
    }));

  it('ortak yazıma çevrilen sütunlar söylenir', () =>
    run(async (app) => {
      await app.open(
        file('ana.csv', 'Şehir;Tutar\nVan;1.234,56\nMuş;2.000,10'),
        file('ek.csv', 'Şehir,Tutar\nKars,"3,456.78"\nIğdır,"4,000.25"'),
      );
      await join(app);
      assert.match(await app.toast(), /ek\.csv: Tutar sütunu 1\.234,56 yazımına çevrildi/);
      assert.deepEqual((await app.csv()).at(-1), ['Iğdır', '4.000,25']);
      await app.page.click('#history');
      assert.match(await app.page.locator('#panel').innerText(), /2 dosya birleştirildi/);
      await app.page.locator('#panel').getByRole('button', { name: 'Kapat' }).click();
      // The certificate says so too, without the names of the files.
      await app.download(() => app.page.click('#download'));
      const paper = await app.download(() => app.page.locator('#status').getByRole('button', { name: 'Mühür belgesi' }).click());
      const html = paper.bytes.toString('utf8');
      assert.match(html, /<li>2 dosya birleştirildi<\/li><li>1 sütunun sayı ya da tarih yazımı ortak yazıma çevrildi<\/li>/);
      assert.doesNotMatch(html, /değişiklik yapılmadı|ek\.csv|ana\.csv/);
    }));

  it('başka bir dosyaya göre okunan sütun da söylenir', () =>
    run(async (app, page) => {
      await app.open(file('ana.csv', 'Gün,Tutar\n01/25/2025,1.50'), file('ek.csv', 'Gün,Tutar\n01/02/2025,3.50'));
      await join(app);
      assert.match(await app.toast(), /ek\.csv: Gün sütunu 11\/03\/2025 yazımıyla okundu/);
      await page.click('#history');
      assert.match(await page.locator('#panel').innerText(), /ek\.csv: Gün sütunu/);
    }));

  it('dosyaların başlık üstündeki satırları birleşen tabloya girmez', () =>
    run(async (app) => {
      await app.open(
        file('kasim.csv', 'Kasım listesi;;\n;;\nAd Soyad;Tutar;Şehir\nAli Kaya;1.250,50;Van\n'),
        file('aralik.csv', 'Aralık listesi;;\nTutar;Ad Soyad;Şehir\n1.100,00;Ece Su;Muş\n'),
      );
      await app.dialog.getByText('3 sütun, noktalı virgül, başlığın üstündeki satır alınmadı').first().waitFor();
      await join(app);
      assert.deepEqual(await app.heads(), ['Ad Soyad', 'Tutar', 'Şehir']);
      assert.deepEqual((await app.rows()).map((row) => row.slice(1)), [
        ['Ali Kaya', '1.250,50', 'Van'],
        ['Ece Su', '1.100,00', 'Muş'],
      ]);
      assert.equal(await app.toast(), 'Başlığın üstündeki 2 satır tabloya alınmadı.');
    }));

  it('birleşen dosyalardaki gizli satır ve sütunlar tek adımda çıkarılır', () =>
    run(async (app, page) => {
      await app.open(file('bir.xlsx', hiddenBook()), file('ara.csv', 'Not,Ürün,Adet,Fiyat,Toplam\ndört,Cetvel,1,5,5'), file('iki.xlsx', hiddenBook()));
      for (const name of ['bir.xlsx', 'iki.xlsx']) await app.field(`${name} dosyasının bölümü`).selectOption('1');
      await app.dialog.getByText('5 sütun, Excel, gizli 1 satır ve 1 sütun var').first().waitFor();
      await join(app);
      // The column is hidden in two files only, so it stays.
      assert.match(await app.toast(), /2 formülün sonucu dosyada yok\..*Dosyada gizli 2 satır da açıldı\. Gizlileri çıkar$/);
      await page.locator('.toast').getByRole('button', { name: 'Gizlileri çıkar' }).click();
      await page.waitForFunction(() => !/Kalem/.test(document.querySelector('#grid').textContent));
      assert.deepEqual((await app.csv()).map(([name]) => name), ['Ürün', 'Defter', 'Silgi', 'Cetvel', 'Defter', 'Silgi']);
    }));

  it('sıra değiştirince odak aynı dosyanın düğmesinde kalır', () =>
    run(async (app, page) => {
      await app.open(file('a.csv', 'x,y\n1,2'), file('b.csv', 'x,y\n3,4'), file('c.csv', 'x,y\n5,6'));
      const up = app.dialog.getByRole('button', { name: 'c.csv dosyasını yukarı taşı' });
      await up.focus();
      await page.keyboard.press('Enter');
      assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'c.csv dosyasını yukarı taşı');
    }));

  it('günlük satırları alt alta gelir', () =>
    run(async (app) => {
      await app.open(file('a.log', '\ufeffBirinci satır\nİkinci satır'), file('b.log', '\ufeffÜçüncü satır'));
      await join(app);
      assert.deepEqual(await app.csv(), [['Metin'], ['Birinci satır'], ['İkinci satır'], ['Üçüncü satır']]);
    }));

  it('tablo olmayan dosyalar listelenir', () =>
    run(async (app) => {
      await app.open(file('foto.png', image), file('veri.bin', Buffer.from([0, 1, 2, 3])), file('=rapor.txt', 'test'));
      await app.dialog.getByRole('radio', { name: 'Dosya listesi', checked: true }).waitFor();
      await app.press('Listeyi aç');
      await app.ready('dosya-listesi.csv');
      assert.deepEqual((await app.csv()).slice(1).map((row) => row[0]), ['foto.png', 'veri.bin', "'=rapor.txt"]);
    }));

  it('ZIP ve GZIP içinden seçilen dosyalar birleşir', () =>
    run(async (app, page) => {
      await app.open(
        file('veri.csv.gz', gzipSync('İl,Kod\nİzmir,001')),
        file('mart.zip', await zip({ 'notlar/a.csv': 'Kod;İl\n202;Van', 'özel.exe': 'gizli' })),
      );
      await app.field('mart.zip dosyasının bölümü').selectOption('1');
      await app.field('veri.csv.gz dosyasının bölümü').selectOption('0');
      await join(app);
      assert.deepEqual(await app.csv(), [...cities, ['Van', '202']]);
    }));
});
