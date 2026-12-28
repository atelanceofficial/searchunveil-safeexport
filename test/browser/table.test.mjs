// Working on the table: commands, masks, editing, columns, search, history, recipes and the keyboard.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, describe, it } from 'node:test';
import { file, launch, parse, still, visit } from '../support/app.mjs';
import { customers } from '../support/customers.mjs';

let browser;
before(async () => {
  browser = await launch();
});
after(() => browser.close());
const run = (steps, options) => visit(browser, steps, options);
const people = file(
  'kişiler.csv',
  'Kod,Şehir,Not,Tutar\nA1, İzmir ,basin@example.test,"1.250,50"\nA2,Tire,İzmir,300\nA3,İzmir,=2+2,75\n,,,\nA3,İzmir,=2+2,75\nA4,Van,0 (500) 000 00 00,12\n',
);
const open = async (app) => {
  await app.open(people);
  await app.ready(people.name);
};
const cell = (page, row, place) => page.locator('.grid-row').nth(row).locator('.cell').nth(place + 1);
/** Rows without their numbers. */
const values = async (app) => (await app.rows()).map((row) => row.slice(1));
/** Where the keyboard is: the name of the place, or BODY when it got lost. */
const focused = (page) => page.evaluate(() => document.activeElement.id || document.activeElement.tagName);
const undo = (page) => page.keyboard.press('Control+z');

describe('tablo', { concurrency: 3 }, () => {
  it('komut önce gösterilir, sonra uygulanır, geri alınır ve yinelenir', () =>
    run(async (app, page) => {
      assert.equal(await app.status(), '2 hücre maskelenmemiş');
      await app.command('e-postaları maskele', { enter: false });
      assert.equal(await app.status(), '1 e-posta maskelenecek');
      assert.match(await app.detail(), /henüz uygulanmadı/);
      await page.press('#command-input', 'Escape');
      await page.waitForFunction(() => /2 hücre/.test(document.querySelector('.status-text h2').textContent));
      await app.command('e-postaları maskele');
      assert.equal(await app.status(), '1 hücre maskelenmemiş');
      await page.locator('#grid').focus();
      await undo(page);
      await page.waitForFunction(() => /2 hücre/.test(document.querySelector('.status-text h2').textContent));
      await page.keyboard.press('Control+Shift+z');
      await page.waitForFunction(() => /1 hücre/.test(document.querySelector('.status-text h2').textContent));
    }));

  it('sorunun yanıtı tabloyu değiştirmez ve yeni dosya olarak açılır', () =>
    run(async (app, page) => {
      await app.command('kaynağa göre toplam ziyaretçi');
      const panel = page.locator('#panel');
      await panel.waitFor();
      const text = await panel.innerText();
      assert.match(text, /Google/);
      assert.match(text, /17\.299/, '12.480 + 1.980 + 1.403 + 933 + 503');
      assert.equal(await app.status(), '2 hücre maskelenmemiş');
      assert.match(await app.facts(), /21 satır/);
      // "The highest 3" shows three, and the rest is one press away.
      await app.command('en çok ziyaretçi alan 3 kaynak');
      const bars = panel.locator('.bars li');
      await page.waitForFunction(() => document.querySelectorAll('#panel .bars li').length === 3);
      assert.match(await bars.first().innerText(), /Google/);
      assert.match(await panel.innerText(), /6 gruptan 3 tanesi/);
      const { name, bytes } = await app.download(() => panel.getByRole('button', { name: 'CSV indir' }).click());
      assert.match(name, /\.csv$/);
      assert.equal(parse(bytes.toString('utf8')).length, 4);
      await panel.getByRole('button', { name: '6 grubun tümünü göster' }).click();
      assert.equal(await bars.count(), 6);
      await panel.getByRole('button', { name: 'Tablo olarak aç' }).click();
      await page.waitForFunction(() => /6 satır/.test(document.querySelector('#file-facts').textContent));
    }));

  it('toplam satırı hesaplara girmez, söylenir, istenirse girer', () =>
    run(async (app, page) => {
      const { name, buffer } = file('ciro.csv', 'Şube;Tutar\nKadıköy;1.000,00 TL\nBornova;2.000,00 TL\nÇankaya;3.000,00 TL\nGENEL TOPLAM;6.000,00 TL\n');
      await app.open({ name, buffer, mimeType: 'text/csv' });
      await app.ready('ciro.csv');
      await app.command('toplam tutar', { enter: false });
      await page.locator('#command-list').getByText('6.000,00 TL, toplam satırı hariç').waitFor();
      await page.press('#command-input', 'Enter');
      const panel = page.locator('#panel');
      await panel.getByText('4. satır toplam satırı olduğu için hesaba katılmadı.').waitFor();
      assert.equal(await panel.locator('.answer-value').innerText(), '6.000,00 TL');
      await panel.getByRole('button', { name: 'Hesaba kat', exact: true }).click();
      await panel.getByText('12.000,00 TL').waitFor();
      await panel.getByRole('button', { name: 'Hesaba katma', exact: true }).click();
      await panel.getByText('6.000,00 TL', { exact: true }).waitFor();
      await page.keyboard.press('Escape');
      await page.locator('.head-cell[data-column="1"] .head-button').click();
      assert.match(await page.locator('.popover:not([inert]) .column-facts').innerText(), /3 dolu, 3 farklı değer, toplam satırı hariç$/);
      await page.keyboard.press('Escape');
      await app.command('tutara göre büyükten küçüğe sırala');
      assert.deepEqual((await app.rows()).map((row) => row[1]), ['Çankaya', 'Bornova', 'Kadıköy', 'GENEL TOPLAM']);
      await app.command('tutarı 1500den büyük olanlar');
      assert.deepEqual((await app.rows()).map((row) => row[1]), ['Çankaya', 'Bornova']);
      assert.match(await page.locator('#history').innerText(), /1 satır ve toplam satırı çıkarıldı/);
    }));

  it('yanıt, seçilen biçimde iner ve kopyalanınca formül olarak çalışmaz', () =>
    run(async (app, page) => {
      await app.open(file('etiket.csv', 'Etiket;Tutar\n=1+2;5\nsade;7\n=1+2;6\n'));
      await app.ready('etiket.csv');
      await app.command('etikete göre toplam tutar');
      const panel = page.locator('#panel');
      const { bytes } = await app.download(() => panel.getByRole('button', { name: 'CSV indir' }).click());
      const rows = parse(bytes.toString('utf8'), ';');
      assert.deepEqual(rows.slice(1), [["'=1+2", '11'], ['sade', '7']]);
      await panel.getByRole('button', { name: 'Kopyala' }).click();
      await page.getByText('Yanıt kopyalandı').waitFor();
      assert.deepEqual((await page.evaluate(() => navigator.clipboard.readText())).split('\n').slice(1), ["'=1+2\t11", 'sade\t7']);
      await app.choose('Excel');
      const book = await app.download(() => panel.getByRole('button', { name: 'Excel indir' }).click());
      assert.match(book.name, /\.xlsx$/);
      assert.equal(book.bytes.subarray(0, 2).toString(), 'PK');
    }));

  it('yanıtta açık kişisel veri varsa inmeden önce sorulur', () =>
    run(async (app, page) => {
      await app.open(file('satış.csv', 'Müşteri,Tutar\nAyşe Yılmaz,5\nCan Kaya,7\nAyşe Yılmaz,6\n'));
      await app.ready('satış.csv');
      await app.command('müşteriye göre toplam tutar');
      const panel = page.locator('#panel');
      const press = (name) => page.locator('.popover.guard').getByRole('button', { name }).click();
      const take = async (how) => {
        const { bytes } = await app.download(async () => {
          await panel.getByRole('button', { name: 'CSV indir' }).click();
          await press(how);
        });
        return parse(bytes.toString('utf8')).slice(1);
      };
      assert.deepEqual(await take('Maskele ve indir'), [['[GİZLİ]', '11'], ['[GİZLİ]', '7']]);
      assert.deepEqual(await take('Maskelemeden indir'), [['Ayşe Yılmaz', '11'], ['Can Kaya', '7']]);
      await panel.getByRole('button', { name: 'Kopyala' }).click();
      await press('Maskele ve kopyala');
      await page.getByText('Yanıt kopyalandı').waitFor();
      assert.deepEqual((await page.evaluate(() => navigator.clipboard.readText())).split('\n').slice(1), ['[GİZLİ]\t11', '[GİZLİ]\t7']);
    }));

  it('başlıktaki kişi yanıtla birlikte çıkmadan önce sorulur, dosya adında da kalmaz', () =>
    run(async (app, page) => {
      // "Ayşe" alone could be a dress. The heading beside it has told that she is not, and the answer has only one of them.
      await app.open(file('vardiya.csv', 'Gün;Ayşe;Mehmet\nPazartesi;5;6\nSalı;7;8\nPazartesi;6;4\n'));
      await app.ready('vardiya.csv');
      await app.command('güne göre Ayşe toplamı');
      const panel = page.locator('#panel');
      const guard = page.locator('.popover.guard:not([inert])');
      const take = async (how) => {
        const { name, bytes } = await app.download(async () => {
          await panel.getByRole('button', { name: 'CSV indir' }).click();
          assert.match(await guard.innerText(), /^1 hücre maskelenmemiş/);
          await guard.getByRole('button', { name: how }).click();
        });
        return [name, parse(bytes.toString('utf8'), ';')[0]];
      };
      assert.deepEqual(await take('Maskele ve indir'), ['yanit.csv', ['Gün', '[GİZLİ] toplamı']]);
      assert.deepEqual(await take('Maskelemeden indir'), ['Gün sütununa göre Ayşe toplamı.csv', ['Gün', 'Ayşe toplamı']]);
      await app.copied(async () => {
        await panel.getByRole('button', { name: 'Kopyala' }).click();
        await guard.getByRole('button', { name: 'Maskele ve kopyala' }).click();
      }, /^Gün\t\[GİZLİ\] toplamı\n/);
      await panel.getByRole('button', { name: 'Tablo olarak aç' }).click();
      await app.ready('Gün sütununa göre Ayşe toplamı.csv');
      assert.match(await app.status(), /^1 hücre maskelenmemiş/);
      await page.click('#download');
      assert.match(await guard.innerText(), /^1 hücre maskelenmemiş[^]*Dosya adında kişisel veri olabilir/);
    }));

  it('yanıt, sorunun anlaşılmayan yerini de söyler', () =>
    run(async (app, page) => {
      // Once the headings are masked nobody knows whose hours these are, so the answer must not pass for hers.
      await app.open(file('mesai.csv', 'Gün;Ayşe Yılmaz;Mehmet Demir\nPazartesi;8;9\nSalı;8;5\n'));
      await app.ready('mesai.csv');
      await app.command('kişisel verileri maskele');
      await app.command('güne göre Mehmet Demir toplamı');
      const intro = page.locator('#panel p').first();
      assert.equal(await intro.innerText(), '“Mehmet Demir” anlaşılmadı. 2 satırdan hesaplandı');
      await page.locator('#panel').getByLabel('Sütun').selectOption('2');
      await page.waitForFunction(() => /^2 satırdan/.test(document.querySelector('#panel p').textContent));
    }));

  it('komutla bir sütuna gidilir', () =>
    run(async (app, page) => {
      await app.command('notlar sütununa git');
      await page.waitForSelector('.cell.active');
      assert.equal(await page.locator('.cell.active').getAttribute('aria-colindex'), await page.locator('.head-cell', { hasText: 'Notlar' }).getAttribute('aria-colindex'));
      assert.equal(await page.evaluate(() => document.activeElement.id), 'grid');
    }));

  it('hücre yerinde düzenlenir, aslı değişmez', () =>
    run(async (app, page) => {
      await open(app);
      await cell(page, 1, 1).dblclick();
      await page.keyboard.press('Control+a');
      await page.keyboard.type('=Tire');
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.querySelector('#grid').textContent.includes('=Tire'));
      assert.match(await app.toast(), /Dosyanızın aslı aynı kaldı/);
      const rows = await app.csv();
      assert.equal(rows[2][1], "'=Tire");
      await page.click('#history');
      const panel = page.locator('#panel');
      assert.match(await panel.innerText(), /2\. satır, Şehir/);
      await panel.getByRole('button', { name: 'Dosyadaki değere döndür' }).click();
      await page.waitForFunction(() => !document.querySelector('#grid').textContent.includes('=Tire'));
    }));

  it('yazının üstüne çift tıklanınca düzenleyici açılır, basılan yazı yerinde kalır', () =>
    run(async (app, page) => {
      await open(app);
      const value = cell(page, 1, 1).locator('.value');
      const node = await value.elementHandle();
      const box = await value.boundingBox();
      const point = [box.x + box.width / 2, box.y + box.height / 2];
      await page.mouse.move(...point);
      await page.mouse.down();
      assert.ok(await node.evaluate((own) => own.isConnected && !!own.closest('.cell.active')));
      await page.mouse.up();
      await page.mouse.dblclick(...point);
      await page.locator('.grid textarea').waitFor();
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('.grid textarea').count(), 0);
      assert.ok(await node.evaluate((own) => own.isConnected));
    }));

  it('maskeli hücre düzenlenmez, nedeni söylenir', () =>
    run(async (app, page) => {
      await open(app);
      await app.command('hepsini maskele');
      await cell(page, 0, 2).dblclick();
      assert.match(await app.toast(), /Bu hücre maskeli/);
      assert.equal(await page.locator('.grid textarea, .grid input').count(), 0);
    }));

  it('sütun menüsü: ad, sıralama, koşul, maske, yazım, gizleme', () =>
    run(async (app, page) => {
      await open(app);
      const menu = page.locator('.column-popover');
      const show = async (name) => {
        if (await menu.isVisible()) await page.keyboard.press('Escape');
        await page.waitForTimeout(420);
        await page.locator('.head-cell', { hasText: name }).click();
        await menu.waitFor();
      };
      await show('Tutar');
      assert.match(await menu.innerText(), /Toplam[\s\S]*1\.712,5/);
      await menu.getByRole('button', { name: 'Büyükten küçüğe' }).click();
      await page.waitForFunction(() => document.querySelector('.grid-row:last-child .cell.number')?.textContent === '4');
      assert.deepEqual((await values(app)).map((row) => row[3]), ['1.250,50', '300', '75', '75', '12', '']);
      await menu.getByLabel('Koşul', { exact: true }).selectOption('gte');
      await menu.getByLabel('Değer', { exact: true }).fill('75');
      await menu.getByLabel('Değer', { exact: true }).press('Enter');
      await page.waitForFunction(() => /4 satır/.test(document.querySelector('#file-facts').textContent));
      await menu.getByRole('button', { name: 'Koşulu kaldır' }).click();
      await page.waitForFunction(() => /6 satır/.test(document.querySelector('#file-facts').textContent));
      const field = menu.getByLabel('Sütun adı');
      await field.fill('Bedel');
      await field.press('Enter');
      await page.waitForFunction(() => [...document.querySelectorAll('.head-name')].some((own) => own.textContent === 'Bedel'));
      await show('Şehir');
      await menu.getByLabel('Yazımı değiştir').selectOption('upper');
      await page.waitForFunction(() => document.querySelector('#grid').textContent.includes('TİRE'));
      await menu.getByRole('radio', { name: 'Tam' }).click();
      await page.waitForFunction(() => !document.querySelector('#grid').textContent.includes('TİRE'));
      await menu.getByRole('button', { name: 'Sütunu gizle' }).click();
      await page.waitForFunction(() => document.querySelectorAll('.head-name').length === 3);
      assert.deepEqual((await app.csv())[0], ['Kod', 'Not', 'Bedel']);
      assert.match(await app.text('#columns'), /3\/4/);
    }));

  it('sütunlar paneli: sıra, görünürlük, maske, başlık satırı', () =>
    run(async (app, page) => {
      await open(app);
      await page.click('#columns');
      const panel = page.locator('#panel');
      const line = (name) => panel.locator('.column-line', { hasText: name });
      // With the keyboard.
      await line('Tutar').locator('.grip').focus();
      await page.keyboard.press('ArrowUp');
      await page.waitForFunction(() => [...document.querySelectorAll('.head-name')].map((own) => own.textContent).join() === 'Kod,Şehir,Tutar,Not');
      // The line that moved keeps the focus.
      assert.equal(await page.evaluate(() => document.activeElement.closest('.column-line')?.dataset.column), '3');
      // With the pointer.
      const grip = await line('Kod').locator('.grip').boundingBox();
      await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
      await page.mouse.down();
      await page.mouse.move(grip.x + grip.width / 2, grip.y + 130, { steps: 8 });
      await page.mouse.up();
      await page.waitForFunction(() => [...document.querySelectorAll('.head-name')].map((own) => own.textContent).join() === 'Şehir,Tutar,Kod,Not');
      await panel.getByLabel('Not maskesi').selectOption('full');
      await page.waitForFunction(() => document.querySelector('#grid').textContent.includes('[GİZLİ]'));
      await panel.getByLabel('Kod: çıktıda göster').click();
      await page.waitForFunction(() => document.querySelectorAll('.head-name').length === 3);
      await panel.getByRole('button', { name: 'İlki dışındakileri gizle' }).click();
      await page.waitForFunction(() => document.querySelectorAll('.head-name').length === 1);
      await panel.getByLabel('Şehir: çıktıda göster').click();
      assert.match(await app.toast(), /En az bir sütun görünür kalmalı/);
      await panel.getByRole('button', { name: 'Tümünü göster' }).click();
      await page.waitForFunction(() => document.querySelectorAll('.head-name').length === 4);
      await panel.getByLabel('İlk satır başlık').click();
      await page.waitForFunction(() => /7 satır/.test(document.querySelector('#file-facts').textContent));
    }));

  it('veri kontrolü: türler, biçimler ve temizlik', () =>
    run(async (app, page) => {
      await open(app);
      await page.click('#audit');
      const panel = page.locator('#panel');
      assert.match(await panel.innerText(), /E-posta[\s\S]*Telefon/);
      await panel.getByLabel('E-posta: maskele').click();
      await page.waitForFunction(() => /1 hücre/.test(document.querySelector('.status-text h2').textContent));
      await panel.getByRole('radio', { name: 'Kısmen göster' }).click();
      await page.waitForFunction(() => document.querySelector('#grid').textContent.includes('@example.test') && !document.querySelector('#grid').textContent.includes('basin@'));
      await panel.getByRole('button', { name: 'Tümünü maskele' }).click();
      await page.waitForFunction(() => /veri bulunmadı/.test(document.querySelector('.status-text h2').textContent));
      for (const name of ['Kenar boşluklarını kırp', 'Boş satırları çıkar', /Tekrarları kaldır|Tekrar eden satırları çıkar/]) await panel.getByLabel(name).click();
      await page.waitForFunction(() => /4 satır/.test(document.querySelector('#file-facts').textContent));
      const rows = await app.csv();
      assert.deepEqual(rows.map((row) => row[1]), ['Şehir', 'İzmir', 'Tire', 'İzmir', 'Van']);
      await page.locator('#grid').focus();
      for (let i = 0; i < 6; i++) await undo(page);
      await page.waitForFunction(() => /2 hücre/.test(document.querySelector('.status-text h2').textContent));
      assert.deepEqual((await app.csv()).length, 7);
    }));

  it('uygulamanın adı da durumu gösterir: açık veri varken İ’nin noktası yanar, hepsi gizlenince D’nin içine girer', () =>
    run(async (app, page) => {
      const mark = async () => {
        await still(page);
        return page.evaluate(() => {
          const [word, dot] = ['.brand svg', '.brand-dot'].map((part) => document.querySelector(part).getBoundingClientRect());
          // Where the İ stands in the word, and the open space inside the D.
          const within = (left, right) => dot.left >= word.left + left && dot.right <= word.left + right;
          return {
            burns: getComputedStyle(document.querySelector('.brand-dot')).fill !== getComputedStyle(document.querySelector('.brand svg')).fill,
            dot: dot.bottom < word.top && within(18, 22.5) ? 'over the İ' : dot.top > word.top + 1 && dot.bottom < word.bottom - 1 && within(83.5, 90.35) ? 'in the D' : 'on its way',
          };
        });
      };
      assert.deepEqual(await mark(), { burns: true, dot: 'over the İ' });
      await app.command('hepsini maskele');
      assert.deepEqual(await mark(), { burns: false, dot: 'in the D' });
      await page.keyboard.press('Control+z');
      assert.deepEqual(await mark(), { burns: true, dot: 'over the İ' });
      assert.ok(await page.getByRole('img', { name: 'Nihandar', exact: true }).isVisible());
    }));

  it('arama: Türkçe harfler, sütun, tam eşleşme, açık satırlar', () =>
    run(async (app, page) => {
      await open(app);
      await page.keyboard.press('Control+f');
      const input = page.locator('#find-input');
      const count = (text) => page.waitForFunction((wanted) => document.querySelector('#find-count').textContent === wanted, text);
      await input.fill('İZMİR');
      await count('4 satır');
      await page.click('#find-settings');
      await page.getByLabel('Aranacak sütun').selectOption({ label: 'Şehir' });
      await count('3 satır');
      await page.locator('.popover').getByLabel('Tam hücre eşleşmesi').click();
      // " İzmir " has spaces around it, so it is not exactly the word.
      await count('2 satır');
      await input.fill('izmi');
      await count('Sonuç yok');
      assert.match(await app.text('#grid-empty'), /“izmi” bulunamadı/);
      await page.getByRole('button', { name: 'Aramayı temizle' }).click();
      await page.waitForFunction(() => document.querySelectorAll('.grid-row').length >= 6);
      await page.click('#find-open');
      await page.click('#find-settings');
      await page.getByRole('radio', { name: 'Maskelenmemiş' }).click();
      await count('2 satır, maskelenmemiş');
      // Masking the last open cell must not widen what would be exported.
      await page.keyboard.press('Escape');
      await app.command('hepsini maskele');
      await page.waitForFunction(() => /veri bulunmadı/.test(document.querySelector('.status-text h2').textContent));
    }));

  it('maskelenen değer aramayla bulunamaz', () =>
    run(async (app, page) => {
      await app.command('hepsini maskele');
      await page.keyboard.press('Escape');
      await page.click('#find-open');
      await page.locator('#find-input').fill('atelance.test');
      await page.waitForFunction(() => /Sonuç yok/.test(document.querySelector('#find-count').textContent));
      const markup = await page.evaluate(() => document.querySelector('#main').outerHTML + document.querySelector('#status').outerHTML);
      assert.doesNotMatch(markup, /basin@|0 \(500\) 000/);
    }));

  it('tarif kaydedilir, yeni dosyaya uygulanır, indirilir ve geri eklenir', () =>
    run(async (app, page) => {
      await open(app);
      await app.command('hepsini maskele');
      await app.command('tutar sütununu gizle');
      await page.click('#recipes');
      const panel = page.locator('#panel');
      await panel.getByLabel('Tarif adı').fill('Aylık liste');
      await panel.getByRole('button', { name: 'Kaydet' }).click();
      const kept = await page.evaluate(() => JSON.stringify(localStorage));
      assert.match(kept, /Aylık liste/);
      assert.doesNotMatch(kept, /basin@|İzmir|0 \(500\)|1\.250/, 'A recipe must not hold any cell');
      const { name, bytes } = await app.download(() => panel.getByRole('button', { name: 'Aylık liste tarifini indir' }).click());
      assert.equal(name, 'Aylık liste.json');
      const next = file('ocak.csv', 'Tutar,Kod,Not,Şehir\n5,B1,yeni@example.test,Muş\n');
      await app.open(next);
      await app.press('Dosyayı aç');
      await app.ready(next.name);
      await app.command('hepsini maskele', { enter: false });
      await page.press('#command-input', 'Escape');
      if (!(await panel.isVisible())) await page.click('#recipes');
      await panel.getByRole('button', { name: 'Uygula' }).click();
      await page.waitForFunction(() => document.querySelectorAll('.head-name').length === 3);
      assert.deepEqual(await app.csv(), [
        ['Kod', 'Şehir', 'Not'],
        ['B1', 'Muş', '[GİZLİ]'],
      ]);
      await panel.getByRole('button', { name: 'Aylık liste tarifini sil' }).click();
      assert.match(await panel.innerText(), /Henüz tarif yok/);
      await panel.locator('input[type=file]').setInputFiles([{ name, mimeType: 'application/json', buffer: bytes }]);
      await page.waitForFunction(() => /Aylık liste/.test(document.querySelector('#panel').textContent));
      await panel.locator('input[type=file]').setInputFiles([file('bozuk.json', '{"a":1}')]);
      await page.waitForFunction(() => /tarif/i.test(document.querySelector('.toast')?.textContent) && /bozuk\.json/.test(document.querySelector('.toast')?.textContent));
    }));

  it('tarif, elle çıkarılan satırı geri getirmez; gizlenen sütunu açarsa söyler', () =>
    run(async (app, page) => {
      const list = file('liste.csv', 'Kod,Maliyet,Not\nK1,10,bir\nK2,20,iki\nK3,30,üç\n');
      await app.open(list);
      await app.ready(list.name);
      await page.click('#recipes');
      const panel = page.locator('#panel');
      await panel.getByLabel('Tarif adı').fill('Sade');
      await panel.getByRole('button', { name: 'Kaydet' }).click();
      await page.keyboard.press('Escape');
      await app.command('maliyet sütununu gizle');
      await app.command('not sütununu maskele');
      await page.locator('.grid-row [data-place="0"]').nth(1).click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Satırı çıkar' }).click();
      await page.waitForFunction(() => /2 satır/.test(document.querySelector('#file-facts').textContent));
      await page.click('#recipes');
      await panel.getByRole('button', { name: 'Uygula' }).click();
      await page.waitForFunction(() => /“Sade” uygulandı/.test(document.querySelector('.toast:last-child')?.textContent));
      assert.match(await app.toast(), /“Maliyet” ve “Not” yeniden açıldı/);
      assert.deepEqual(await app.csv(), [
        ['Kod', 'Maliyet', 'Not'],
        ['K1', '10', 'bir'],
        ['K3', '30', 'üç'],
      ]);
    }));

  it('birden çok koşulla silme: önizlemedeki sayı kadar satır gider, koşul görünür, kaldırılır ve geri alınır', () =>
    run(async (app, page) => {
      const orders = file('siparisler.csv', 'Kod,Şehir,Durum,Tutar\nK1,İzmir,İptal,100\nK2,İzmir,Kargoda,2500\nK3,Ankara,İptal,50\nK4,,İptal,75\nK5,İzmir,,belli değil\nK6,Bursa,Kargoda,900\n');
      await app.open(orders);
      await app.ready(orders.name);
      const codes = async () => (await app.csv()).slice(1).map(([code]) => code);
      const first = page.locator('.command-option').first();
      await app.command('şehri izmir ve durumu iptal olanları sil', { enter: false });
      assert.equal(await first.locator('.what').innerText(), 'Şehir sütunu İzmir ve Durum sütunu İptal olan satırları çıkar');
      assert.match(await first.locator('.outcome').innerText(), /^1 satır çıkarılacak/);
      // Every condition of a longer one can be read before it is applied.
      await app.command('şehri izmir ve durumu iptal ve tutarı 1000 altı olanları sil', { enter: false });
      assert.match(await first.locator('.what').innerText(), /^Şehir sütunu İzmir, Durum sütunu İptal ve Tutar sütunu 1000’den küçük olan satırları çıkar$/);
      const isCut = (own) => own.scrollWidth > own.clientWidth + 1 || own.scrollHeight > own.clientHeight + 1 || getComputedStyle(own).textOverflow === 'ellipsis';
      for (const part of ['.what', '.outcome']) assert.equal(await first.locator(part).evaluate(isCut), false, part);
      await app.command('şehri izmir ve durumu iptal olanları sil', { enter: false });
      await page.press('#command-input', 'Enter');
      await page.waitForFunction(() => /5 satır/.test(document.querySelector('#file-facts').textContent));
      assert.deepEqual(await codes(), ['K2', 'K3', 'K4', 'K5', 'K6']);
      // The amount that cannot be read and the empty city stay.
      await app.command('tutarı 1000 altı olan bursa siparişlerini sil', { enter: false });
      assert.match(await first.locator('.outcome').innerText(), /^1 satır çıkarılacak/);
      await page.press('#command-input', 'Enter');
      await page.waitForFunction(() => /4 satır/.test(document.querySelector('#file-facts').textContent));
      assert.deepEqual(await codes(), ['K2', 'K3', 'K4', 'K5']);
      // Both columns of a condition show it, and taking it back brings the rows back.
      const menu = page.locator('.column-popover');
      for (const name of ['Tutar', 'Şehir']) {
        await page.locator('.head-cell', { hasText: name }).click();
        await menu.waitFor();
        assert.match(await menu.innerText(), /Çıkarılanlar: Tutar 1000’den küçük ve Şehir Bursa/);
        if (name === 'Tutar') await page.keyboard.press('Escape');
        await page.waitForTimeout(420);
      }
      assert.match(await menu.innerText(), /Çıkarılanlar: Şehir İzmir ve Durum İptal/);
      await menu.getByRole('button', { name: 'Koşulu kaldır' }).first().click();
      await page.waitForFunction(() => /5 satır/.test(document.querySelector('#file-facts').textContent));
      await page.keyboard.press('Escape');
      await page.waitForTimeout(420);
      assert.deepEqual(await codes(), ['K1', 'K2', 'K3', 'K4', 'K5']);
      await page.locator('#grid').focus();
      for (let i = 0; i < 3; i++) await undo(page);
      await page.waitForFunction(() => /6 satır/.test(document.querySelector('#file-facts').textContent));
      // What else goes along is said in front of the count.
      await app.command('kargoda dışındakileri sil', { enter: false });
      assert.match(await first.locator('.outcome').innerText(), /^Hücresi boş olanlar da çıkar\. 4 satır/);
    }));

  it('sütunu bulunamayan tarif kuralı adıyla söylenir, yazı kapatılana kadar durur', () =>
    run(async (app, page) => {
      const january = file('ocak.csv', 'Kod,Durum,Tutar\nK1,İptal,100\nK2,Kargoda,200\nK3,Kargoda,300\n');
      await app.open(january);
      await app.ready(january.name);
      await app.command('iptalleri sil');
      await app.command('tutarı 250 üstü olanları sil');
      await page.click('#recipes');
      const panel = page.locator('#panel');
      await panel.getByLabel('Tarif adı').fill('Aylık');
      await panel.getByRole('button', { name: 'Kaydet' }).click();
      const february = file('subat.csv', 'Kod,Statü,Tutar\nB1,İptal,50\nB2,Kargoda,60\n');
      await app.open(february);
      await app.press('Dosyayı aç');
      await app.ready(february.name);
      if (!(await panel.isVisible())) await page.click('#recipes');
      const apply = () => panel.getByRole('button', { name: 'Uygula' }).click();
      await apply();
      await app.dialog.waitFor();
      const text = await app.dialog.innerText();
      assert.match(text, /“Aylık” eksik uygulandı/);
      assert.match(text, /Durum: İptal dışındakiler/);
      assert.match(text, /Çıkması gereken satırlar tabloda kalmış olabilir\./);
      await page.waitForTimeout(600);
      assert.ok(await app.dialog.isVisible());
      await app.press('Geri al');
      await page.waitForFunction(() => document.querySelectorAll('.head-name').length === 3);
      // With the heading of the recipe every rule applies.
      await app.command('statü sütununun adını Durum yap');
      if (!(await panel.isVisible())) await page.click('#recipes');
      await apply();
      await page.waitForFunction(() => /1 satır/.test(document.querySelector('#file-facts').textContent));
      assert.equal(await app.dialog.count(), 0);
      assert.deepEqual(await app.csv(), [
        ['Kod', 'Durum', 'Tutar'],
        ['B2', 'Kargoda', '60'],
      ]);
    }));

  it('geçmişte bir adıma dönülür, oradan yeni yol açılır', () =>
    run(async (app, page) => {
      await open(app);
      await app.command('tutar sütununu gizle');
      await app.command('not sütununu gizle');
      await page.click('#history');
      const panel = page.locator('#panel');
      const steps = panel.locator('.steps li');
      assert.equal(await steps.count(), 3);
      await steps.nth(1).getByRole('button').click();
      await page.waitForFunction(() => document.querySelectorAll('.head-name').length === 3);
      await app.command('kod sütununu gizle');
      await page.waitForFunction(() => document.querySelectorAll('.head-name').length === 2);
      assert.equal(await steps.count(), 3);
      assert.deepEqual(await app.heads(), ['Şehir', 'Not']);
      await panel.getByRole('button', { name: 'Dosyanın ilk hâline dön' }).click();
      await page.waitForFunction(() => document.querySelectorAll('.head-name').length === 4);
    }));

  it('klavye: gezinme, seçim, toplam, kopyalama, satır paneli', () =>
    run(async (app, page) => {
      await page.locator('#grid').focus();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowDown');
      await page.waitForFunction(() => /hücre seçili/.test(document.querySelector('.status-text h2').textContent));
      assert.match(await app.detail(), /Toplam/);
      await page.keyboard.press('Control+c');
      await page.waitForFunction(() => /kopyalandı/.test(document.querySelector('.toast')?.textContent));
      const copied = (await page.evaluate(() => navigator.clipboard.readText())).split('\n');
      assert.equal(copied.length, 4);
      assert.ok(copied.every((line) => /^[\d.]+$/.test(line)));
      await page.keyboard.press('Control+k');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'command-input');
      await page.keyboard.press('Escape');
      await page.locator('#grid').focus();
      await page.keyboard.press('?');
      assert.ok(await app.dialog.isVisible());
      const { version } = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8'));
      assert.ok(await app.dialog.getByText(`Sürüm ${version}`, { exact: true }).isVisible());
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('dialog[open]'));
      await page.locator('.cell').first().click();
      assert.match(await app.text('#panel h2'), /satır/);
    }));

  it('veri bellekten silinir, tema ve tarifler kalır', () =>
    run(async (app, page) => {
      await page.click('#theme');
      await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
      await app.fileMenu(/(Veriyi|Tabloyu) bellekten sil/);
      if (await app.dialog.isVisible()) await app.dialog.locator('.solid-button').click();
      await page.waitForFunction(() => document.body.classList.contains('empty'));
      assert.match(await app.text('#grid-empty'), /Bir dosya bırakın ya da seçin/);
      assert.ok(await page.locator('#download').isDisabled());
      const markup = await page.evaluate(() => document.querySelector('#main').textContent + document.querySelector('#status').textContent);
      assert.doesNotMatch(markup, /Google|basin@/);
      assert.equal(await page.title(), 'Nihandar');
      assert.doesNotMatch(await page.evaluate(() => JSON.stringify(localStorage)), /Google|basin@|trafik/);
      await page.reload();
      await page.waitForFunction(() => !document.body.classList.contains('starting'));
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light');
      await page.getByRole('button', { name: 'Veri yapıştır' }).click();
      assert.ok(await app.dialog.isVisible());
    }));

  it('zararlı içerik yalnızca metin olarak görünür', () =>
    run(async (app, page) => {
      const bad = '<img src=x onerror=window.INJECTED=1><svg onload=alert(1)>';
      await app.open(file(`${bad.replace(/[/]/g, '')}.csv`, `"${bad}",b\n"${bad}","</script><script>window.INJECTED=1</script>"\n`));
      await page.waitForFunction(() => document.querySelector('#grid').textContent.includes('<img'));
      await page.click('#columns');
      await page.waitForTimeout(100);
      await page.click('#audit');
      await page.getByRole('radio', { name: 'Çıktı önizleme' }).click();
      await page.waitForTimeout(150);
      assert.equal(await page.evaluate(() => window.INJECTED), undefined);
      assert.equal(await page.locator('#main img, #main svg[onload], #panel img').count(), 0);
    }));

  it('dokunulmayan hücre değişmez, satır sonları olduğu gibi kalır', () =>
    run(async (app, page) => {
      const own = file('adres.csv', 'Ad,Adres\nBir,"Cadde 1\r\nKat 2"\nİki,düz\n');
      await app.open(own);
      await app.ready(own.name);
      const unchanged = async () => assert.ok(await page.locator('.history .icon-button').first().isDisabled());
      await cell(page, 0, 1).dblclick();
      await page.locator('.editor').waitFor();
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => !document.querySelector('.editor'));
      await unchanged();
      await cell(page, 0, 1).dblclick();
      await page.locator('.editor').waitFor();
      await page.locator('.head-name').first().click();
      await page.waitForFunction(() => !document.querySelector('.editor'));
      await page.keyboard.press('Escape');
      await unchanged();
      // The same in the panel of the row.
      await page.locator('.grid-row').first().locator('.cell').first().click();
      const panel = page.locator('#panel');
      await panel.getByRole('button', { name: 'Adres değerini düzenle' }).click();
      await panel.getByRole('button', { name: 'Kaydet' }).click();
      await unchanged();
      // What is written keeps the kind of line break that the file has.
      await panel.getByRole('button', { name: 'Adres değerini düzenle' }).click();
      await panel.getByLabel('Adres', { exact: true }).press('Control+End');
      await page.keyboard.type('!');
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.querySelector('#grid').textContent.includes('Kat 2!'));
      assert.equal((await app.csv())[1][1], 'Cadde 1\r\nKat 2!');
    }));

  it('hücre düzenlenirken pencere değişse de yazılan kalır', () =>
    run(async (app, page) => {
      await open(app);
      await cell(page, 1, 1).dblclick();
      await page.keyboard.press('Control+a');
      await page.keyboard.type('Bursa');
      await page.setViewportSize({ width: 1000, height: 700 });
      await page.waitForTimeout(200);
      assert.equal(await page.evaluate(() => document.activeElement.value), 'Bursa');
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.querySelector('#grid').textContent.includes('Bursa'));
      assert.equal(await focused(page), 'grid');
    }));

  it('sütun menüsünde maske ok tuşlarıyla seçilir ve çıktıya geçer', () =>
    run(async (app, page) => {
      await open(app);
      await page.locator('.head-cell', { hasText: 'Şehir' }).locator('button').focus();
      await page.keyboard.press('Enter');
      const menu = page.locator('.column-popover');
      await menu.getByRole('radio', { name: 'Yok' }).focus();
      const picked = () => menu.locator('[role=radio][aria-checked=true]').innerText();
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(() => document.querySelector('#grid').textContent.includes('[GİZLİ]'));
      assert.equal(await picked(), 'Tam');
      assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Tam');
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(() => /Kısmen/.test(document.activeElement.textContent) && document.activeElement.ariaChecked === 'true');
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(() => /Takma ad/.test(document.activeElement.textContent) && document.activeElement.ariaChecked === 'true');
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(() => document.activeElement.textContent === 'Yok' && document.activeElement.ariaChecked === 'true');
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(() => document.querySelector('#grid').textContent.includes('[GİZLİ]'));
      // Closing it goes back to the head that opened it.
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => document.activeElement.closest('.head-cell')?.textContent.includes('Şehir'));
      assert.deepEqual((await app.csv()).map((row) => row[1]).slice(0, 3), ['Şehir', '[GİZLİ]', '[GİZLİ]']);
    }));

  it('odak hiçbir işlemden sonra kaybolmaz', () =>
    run(async (app, page) => {
      await open(app);
      const lost = async (after) => assert.notEqual(await focused(page), 'BODY', after);
      await page.locator('.head-cell', { hasText: 'Tutar' }).locator('button').focus();
      await page.keyboard.press('Enter');
      await page.locator('.column-popover').getByRole('button', { name: 'Sütunu gizle' }).focus();
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.querySelectorAll('.head-name').length === 3);
      await page.waitForTimeout(50);
      assert.equal(await focused(page), 'grid');
      await page.locator('.cell [data-mask]').first().click();
      await page.waitForFunction(() => /1 hücre/.test(document.querySelector('.status-text h2').textContent));
      assert.equal(await focused(page), 'grid');
      await cell(page, 1, 1).dblclick();
      await page.keyboard.press('Escape');
      assert.equal(await focused(page), 'grid');
      await page.locator('.grid-row').nth(1).locator('.cell').first().click();
      const panel = page.locator('#panel');
      const edit = panel.getByRole('button', { name: 'Şehir değerini düzenle' });
      await edit.focus();
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.activeElement.tagName === 'TEXTAREA');
      await page.keyboard.press('Escape');
      assert.ok(await edit.evaluate((own) => own === document.activeElement));
      await panel.getByRole('button', { name: 'Satırı çıkar' }).focus();
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.querySelector('#panel').hidden);
      await lost('Satırı çıkar');
      await page.locator('#columns').click();
      for (const label of ['Kod: çıktıda göster', 'Kod: çıktıda göster', 'Tekrar eden satırları çıkar']) {
        await panel.getByLabel(label).focus();
        await page.keyboard.press('Space');
        await page.waitForTimeout(150);
        await lost(label);
        assert.ok(await panel.getByLabel(label).evaluate((own) => own === document.activeElement), label);
      }
      // The name of a column leads to its menu, and the menu leads back.
      const name = panel.getByRole('button', { name: 'Şehir metin' });
      await name.focus();
      await page.keyboard.press('Enter');
      await page.locator('.column-popover').waitFor();
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => document.activeElement.dataset.key === 'name-1');
    }));

  it('hücre menüsü klavyeyle açılır, maskeli hücrede de', () =>
    run(async (app, page) => {
      await open(app);
      await cell(page, 0, 2).click();
      const menu = page.getByRole('menu', { name: 'Hücre işlemleri' });
      for (const key of ['Shift+F10', 'ContextMenu']) {
        await page.keyboard.press(key);
        await menu.waitFor();
        assert.match(await menu.innerText(), /Tüm e-postaları maskele[\s\S]*Tüm e-postaları açık bırak/);
        await page.keyboard.press('Escape');
        await menu.waitFor({ state: 'detached' });
        assert.equal(await focused(page), 'grid');
      }
      // Some systems ask through the browser instead, without a position.
      await page.locator('#grid').evaluate((grid) => grid.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })));
      await menu.getByRole('menuitem', { name: 'Tüm e-postaları açık bırak' }).click();
      await page.waitForFunction(() => /1 hücre/.test(document.querySelector('.status-text h2').textContent));
      await page.keyboard.press('Shift+F10');
      await menu.getByRole('menuitem', { name: 'E-postalar için yeniden uyar' }).click();
      await page.waitForFunction(() => /2 hücre/.test(document.querySelector('.status-text h2').textContent));
      await app.command('hepsini maskele');
      await page.locator('#grid').focus();
      await page.keyboard.press('Shift+F10');
      assert.match(await menu.innerText(), /Maskeyi kaldır/);
    }));

  it('ekran okuyucu için sıra, etkin hücre ve seçim doğru kalır', () =>
    run(async (app, page) => {
      const own = customers(400);
      await app.open(own);
      await app.ready(own.name);
      const grid = page.locator('#grid');
      await grid.focus();
      await page.keyboard.press('ArrowRight');
      const check = () =>
        page.evaluate(() => {
          const scroller = document.querySelector('#grid');
          const id = scroller.getAttribute('aria-activedescendant');
          const rows = [...document.querySelectorAll('.grid-row:not([hidden])')].map((row) => Number(row.getAttribute('aria-rowindex')));
          return { exists: !id || !!document.getElementById(id), id, sorted: rows.every((row, i) => !i || row > rows[i - 1]) };
        });
      for (const top of [3000, 2400, 6000, 5700, 100, 0]) {
        await grid.evaluate((element, to) => element.scrollTo({ top: to }), top);
        await page.waitForTimeout(80);
        const { exists, sorted } = await check();
        assert.ok(exists && sorted, `after scrolling to ${top}`);
      }
      assert.ok((await check()).id, 'The active cell is named again');
      assert.equal(await grid.getAttribute('aria-multiselectable'), 'true');
      await page.keyboard.press('Shift+ArrowDown');
      assert.equal(await page.locator('.cell[aria-selected=true]').count(), 2);
      assert.match(await cell(page, 0, 0).textContent(), /maskelenmemiş/);
      await app.command('hepsini maskele');
      assert.match(await cell(page, 0, 0).textContent(), /maskeli/);
      await page.click('#columns');
      const lines = page.locator('#panel [role=listitem]');
      assert.equal(await lines.nth(2).getAttribute('aria-posinset'), '3');
      assert.equal(await lines.nth(2).getAttribute('aria-setsize'), '7');
    }));

  it('müşteri listesi: yedi sütun birden görünür ve maskelerken kımıldamaz', () =>
    run(async (app, page) => {
      const own = customers(400);
      await app.open(own);
      await app.ready(own.name);
      const edges = () => page.$$eval('.head-cell[data-column]', (heads) => heads.map((head) => [head.getBoundingClientRect().left, head.getBoundingClientRect().right].map(Math.round)));
      const first = await edges();
      const room = await page.locator('#grid').boundingBox();
      assert.equal(first.length, 7);
      assert.ok(first.at(-1)[1] <= room.x + room.width + 1, JSON.stringify(first));
      await page.locator('.cell [data-mask]').nth(1).click();
      await page.waitForFunction(() => document.querySelector('#grid').textContent.includes('[GİZLİ]'));
      assert.deepEqual(await edges(), first);
      await app.command('hepsini maskele');
      await page.waitForFunction(() => /veri bulunmadı/.test(document.querySelector('.status-text h2').textContent));
      assert.deepEqual(await edges(), first);
      await page.locator('#grid').focus();
      await undo(page);
      await undo(page);
      await page.waitForFunction(() => /2\.000 hücre/.test(document.querySelector('.status-text h2').textContent));
      assert.deepEqual(await edges(), first);
    }));

  it('sütun kenarından genişletilir, çift tıklayınca eski genişliğine döner', () =>
    run(async (app, page) => {
      const own = customers(400);
      await app.open(own);
      await app.ready(own.name);
      const width = () => page.locator('.head-cell[data-place="1"]').evaluate((head) => head.offsetWidth);
      const before = await width();
      const grip = page.locator('.head-grip').nth(1);
      const box = await grip.boundingBox();
      await page.mouse.move(box.x + 5, box.y + 10);
      await page.mouse.down();
      await page.mouse.move(box.x + 85, box.y + 10, { steps: 12 });
      await page.mouse.up();
      await page.waitForTimeout(80);
      assert.equal(await width(), before + 80);
      assert.equal(await page.locator('.column-popover').count(), 0, 'Dragging is no press on a head');
      await grip.dblclick();
      await page.waitForTimeout(80);
      assert.equal(await width(), before);
    }));

  it('kopyalanan hücreler formül olamaz ve satırı bozmaz', () =>
    run(async (app, page) => {
      const own = file('pano.csv', 'A,B\n=1+1,"iki\nsatır"\ndüz,"o ""dedi"""\n');
      await app.open(own);
      await app.ready(own.name);
      await page.locator('#grid').focus();
      const clip = async (toast) => {
        await page.keyboard.press('Control+c');
        await page.waitForFunction((wanted) => document.querySelector('.toast')?.textContent.includes(wanted), toast);
        return page.evaluate(() => navigator.clipboard.readText());
      };
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowLeft');
      assert.equal(await clip('1 hücre'), "'=1+1");
      await page.keyboard.press('Shift+ArrowRight');
      await page.keyboard.press('Shift+ArrowDown');
      assert.equal(await clip('4 hücre'), `'=1+1\t"iki\nsatır"\ndüz\t"o ""dedi"""`);
    }));

  it('başlıktaki kişisel veri işaretlenir ve gizlenir', () =>
    run(async (app, page) => {
      const own = file('basliksiz.csv', 'Kod,ayse@example.test\n1,elma\n2,armut\n');
      await app.open(own);
      await app.ready(own.name);
      // A first row that holds a person counts as data until somebody says that it is the heading.
      await page.click('#columns');
      await page.locator('#panel').getByLabel('İlk satır başlık').click();
      const head = page.locator('.head-cell', { hasText: 'ayse@example.test' });
      assert.equal(await head.locator('button').getAttribute('title'), 'Başlıkta kişisel veri olabilir');
      assert.ok(await head.locator('.head-mark').isVisible());
      await head.locator('button').click();
      await page.locator('.column-popover').getByRole('button', { name: 'Başlığı gizle' }).click();
      await page.waitForFunction(() => [...document.querySelectorAll('.head-name')].some((own_) => own_.textContent === 'Sütun 2'));
      assert.equal(await page.locator('.head-mark').count(), 0);
      assert.deepEqual((await app.csv())[0], ['Kod', 'Sütun 2']);
    }));

  it('sütun menüsü sayıları ve tarihleri kendi sözleriyle anlatır, okunamayan sınırı söyler', () =>
    run(async (app, page) => {
      const own = file('olcu.csv', 'Yıl,Oran,Gün\n2021,%10,03.11.2025\n2022,%20,14.11.2025\n2023,%45,25.12.2025\n');
      await app.open(own);
      await app.ready(own.name);
      const menu = page.locator('.column-popover');
      const show = async (name) => {
        if (await menu.isVisible()) await page.keyboard.press('Escape');
        await page.waitForTimeout(420);
        await page.locator('.head-cell', { hasText: name }).click();
        await menu.waitFor();
      };
      await show('Yıl');
      assert.doesNotMatch(await menu.innerText(), /Toplam|Ortalama/);
      await show('Oran');
      assert.match(await menu.innerText(), /Ortalama/);
      assert.doesNotMatch(await menu.innerText(), /Toplam/);
      await show('Gün');
      assert.match(await menu.innerText(), /En eski[\s\S]*Ortadaki tarih[\s\S]*En yeni/);
      await menu.getByLabel('Değer', { exact: true }).fill('yarın belki');
      await menu.getByLabel('Değer', { exact: true }).press('Enter');
      assert.match(await menu.innerText(), /Bu değer tarih olarak okunamadı\. Örnek: 03\.11\.2025/);
      assert.match(await app.facts(), /3 satır/);
      await menu.getByLabel('Koşul', { exact: true }).selectOption('between');
      await menu.getByLabel('Alt sınır').fill('10.11.2025');
      await menu.getByLabel('Üst sınır').fill('30.11.2025');
      await menu.getByLabel('Üst sınır').press('Enter');
      await page.waitForFunction(() => /1 satır/.test(document.querySelector('#file-facts').textContent));
    }));

  it('farklı para birimleri hiçbir yerde birbirine eklenmez', () =>
    run(async (app, page) => {
      const own = file('karışık.csv', 'Tarih;Müşteri No;Tutar\n05.01.2026;1;1.250,00 TL\n17.01.2026;2;$500,00\n03.02.2026;3;€ 500,00\n21.02.2026;4;500,00 USD\n08.03.2026;5;2.400,00 TL\n');
      await app.open(own);
      await app.ready(own.name);
      const panel = page.locator('#panel');
      for (const [words, lira] of [['toplam tutar', '3.650,00 ₺'], ['ortalama tutar', '1.825,00 ₺'], ['en yüksek tutar hangisi', '2.400,00 ₺']]) {
        await app.command(words);
        await page.waitForFunction((wanted) => document.querySelector('#panel')?.innerText.includes(wanted), lira);
        assert.match(await panel.innerText(), /Bu sütunda farklı para birimleri var/, words);
      }
      // A total for every month would have to add them up, so it is refused with the way out.
      await app.command('aya göre toplam tutar', { enter: false });
      await page.getByText('Önce satırları tek para birimine göre süzün.').first().waitFor();
      await page.fill('#command-input', '');
      await page.keyboard.press('Escape');
      const pick = async (row, steps) => {
        await page.locator('.grid-row').nth(row).locator('.cell').nth(2).click();
        for (let i = 0; i < steps; i++) await page.keyboard.press('Shift+ArrowDown');
        await page.waitForFunction((n) => document.querySelector('.status-text h2').textContent === `${n} hücre seçili`, steps + 1);
        await page.waitForTimeout(200);
        return app.detail();
      };
      assert.doesNotMatch(await pick(0, 2), /Toplam/, 'lira, dollars and euros');
      await page.locator('.head-cell', { hasText: 'Tutar' }).click();
      const menu = await page.locator('.column-popover').innerText();
      assert.match(menu, /farklı para birimleri \(₺\u00a0\$\u00a0€\)/);
      assert.doesNotMatch(menu, /Toplam|Ortalama|Ortanca|En büyük/);
    }));

  it('arama: formül gibi başlayan hücreler', () =>
    run(async (app, page) => {
      await open(app);
      await page.click('#find-open');
      await page.click('#find-settings');
      await page.getByRole('radio', { name: 'Formül gibi başlayan' }).click();
      await page.waitForFunction(() => document.querySelector('#find-count').textContent === '2 satır, formül gibi başlayan');
      assert.match(await page.locator('#grid .tag').first().textContent(), /etkisiz/);
      assert.equal(await page.locator('#grid .tag').first().getAttribute('title'), 'Çıktıda formül olarak çalışmaz');
    }));
});
