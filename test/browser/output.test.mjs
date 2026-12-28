// What leaves the page: the warning before it, every format, the locked page, the proof and the text view.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import xlsx from 'xlsx';
import { sizeText } from '../../app/engine/size.js';
import { file, launch, parse, visit } from '../support/app.mjs';

let browser;
let folder;
before(async () => {
  browser = await launch();
  folder = await mkdtemp(join(tmpdir(), 'nihandar-'));
});
after(async () => {
  await browser.close();
  await rm(folder, { recursive: true });
});
const run = (steps, options) => visit(browser, steps, options);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const own = file('Müşteri listesi.csv', 'Şehir,E-posta,Tutar,Tarih\nİzmir,ada@example.test,"1.250,50",03.11.2025\nVan,=1+2,-5,04.11.2025\n');
const plain = file('sade.csv', 'Şehir,Tutar\nİzmir,"1.250,50"\nVan,=1+2\n');
const guard = (page, name) => page.locator('.popover.guard').getByRole('button', { name }).click();

/** Puts the object behind the output strip within reach of `page.evaluate`, as `window.output`. */
async function reach(app) {
  const cdp = await app.context.newCDPSession(app.page);
  const { result: prototype } = await cdp.send('Runtime.evaluate', { expression: 'Object.prototype' });
  const { objects } = await cdp.send('Runtime.queryObjects', { prototypeObjectId: prototype.objectId });
  await cdp.send('Runtime.callFunctionOn', {
    objectId: objects.objectId,
    functionDeclaration: "function () { window.output = this.find((own) => ['fingerprint', 'certificate', 'results'].every((name) => Object.hasOwn(own, name))); }",
  });
  await cdp.detach();
}
const radio = (page, name) => page.locator('#export').getByRole('radio', { name, exact: true });
const other = async (page, name) => {
  await page.locator('#export .more').click();
  await page.getByRole('menuitemradio', { name }).click();
};
async function lock(page, password, hint = '') {
  await page.getByRole('switch', { name: 'Parola ile kilitle' }).click();
  await page.locator('.popover').getByLabel('Parola', { exact: true }).fill(password);
  if (hint) await page.getByLabel('Alıcıya görünecek not').fill(hint);
  await page.getByRole('button', { name: 'Parolayı kullan' }).click();
}
const proof = (app, name) => app.page.locator('#status').getByRole('button', { name });
const said = (page, pattern) => page.waitForFunction((own) => new RegExp(own).test(document.querySelector('.toast:last-child')?.textContent), pattern.source, { timeout: 20000 });
const big = (name, rows, line) => file(name, 'No,Ürün,E-posta\n' + Array.from({ length: rows }, (_, i) => line(i)).join('\n'));

describe('çıktı', { concurrency: 3 }, () => {
  it('açık kişisel veri varken sorar; maskeleyerek indirir', () =>
    run(async (app, page) => {
      await app.open(own);
      await app.ready(own.name);
      await page.click('#download');
      assert.match(await app.text('.popover.guard'), /1 hücre maskelenmemiş/);
      const { name, bytes } = await app.download(() => guard(page, 'Maskele ve indir'));
      assert.equal(name, 'Müşteri listesi-nihandar.csv');
      assert.deepEqual(parse(bytes.toString('utf8')), [
        ['Şehir', 'E-posta', 'Tutar', 'Tarih'],
        ['İzmir', '[GİZLİ]', '1.250,50', '03.11.2025'],
        ['Van', "'=1+2", '-5', '04.11.2025'],
      ]);
      assert.equal(await app.status(), 'İndirildi');
      // Once everything is masked, there is nothing left to ask.
      await app.download(() => page.click('#download'));
    }));

  it('bilerek açık bırakılan veri bir kez sorulur', () =>
    run(async (app, page) => {
      await app.open(own);
      await app.ready(own.name);
      await page.click('#download');
      const { bytes } = await app.download(() => guard(page, 'Maskelemeden indir'));
      assert.match(bytes.toString('utf8'), /ada@example\.test/);
      await app.download(() => page.click('#download'));
      assert.ok(await page.locator('.popover.guard').isHidden());
    }));

  it('ad, ayırıcı, BOM ve sıfırlama', () =>
    run(async (app, page) => {
      await app.open(plain);
      await app.ready(plain.name);
      const field = page.locator('#export').getByLabel('Dosya adı');
      assert.equal(await field.inputValue(), 'sade-nihandar');
      await field.fill('şirket.csv');
      await page.getByRole('radio', { name: 'Noktalı virgül' }).click();
      let result = await app.download(() => page.click('#download'));
      assert.equal(result.name, 'şirket.csv');
      assert.equal(result.bytes.toString('utf8'), "\ufeffŞehir;Tutar\r\nİzmir;1.250,50\r\nVan;'=1+2\r\n");
      await page.getByRole('switch', { name: 'Excel’de Türkçe' }).click();
      result = await app.download(() => page.click('#download'));
      assert.equal(result.bytes.toString('utf8'), "Şehir;Tutar\r\nİzmir;1.250,50\r\nVan;'=1+2\r\n");
      await page.getByRole('radio', { name: 'Sekme' }).click();
      result = await app.download(() => page.click('#download'));
      assert.equal(result.bytes.toString('utf8'), "Şehir\tTutar\r\nİzmir\t1.250,50\r\nVan\t'=1+2\r\n");
      await page.getByRole('button', { name: 'Sıfırla' }).click();
      result = await app.download(() => page.click('#download'));
      assert.equal(result.name, 'sade-nihandar.csv');
      assert.equal(result.bytes.toString('utf8'), "\ufeffŞehir,Tutar\r\nİzmir,\"1.250,50\"\r\nVan,'=1+2\r\n");
      await field.fill('');
      await field.press('Enter');
      assert.match(await app.toast(), /Bir dosya adı girin/);
      assert.ok(await field.evaluate((element) => element === document.activeElement));
      // Leaving the field empty brings the suggested name back.
      await page.locator('#grid').focus();
      assert.equal(await field.inputValue(), 'sade-nihandar');
    }));

  it('dosya adındaki yasak karakterler zararsız olur', () =>
    run(async (app, page) => {
      await app.open(plain);
      await app.ready(plain.name);
      await page.locator('#export').getByLabel('Dosya adı').fill('../a:b*c?"<>|');
      const { name } = await app.download(() => page.click('#download'));
      assert.doesNotMatch(name.replace(/\.csv$/, ''), /[\\/:*?"<>|]/);
      assert.match(name, /\.csv$/);
    }));

  it('Excel, JSON, JSON Lines, SQL, Markdown ve HTML', () =>
    run(async (app, page) => {
      await app.open(own);
      await app.ready(own.name);
      await app.command('hepsini maskele');
      const take = async (name) => {
        const main = page.locator('#export').getByRole('radio', { name, exact: true });
        if (await main.count()) await main.click();
        else {
          await page.locator('#export .more').click();
          await page.getByRole('menuitemradio', { name }).click();
        }
        return app.download(() => page.click('#download'));
      };
      const book = await take('Excel');
      assert.equal(book.name, 'Müşteri listesi-nihandar.xlsx');
      const read = xlsx.read(book.bytes, { cellDates: false });
      const sheet = read.Sheets[read.SheetNames[0]];
      assert.deepEqual(['A1', 'B2', 'C2', 'B3', 'C3'].map((at) => [sheet[at].t, sheet[at].v]), [
        ['s', 'Şehir'],
        ['s', '[GİZLİ]'],
        ['n', 1250.5],
        ['s', '=1+2'],
        ['n', -5],
      ]);
      assert.equal(sheet.B3.f, undefined, 'A formula must arrive as text');
      const json = await take('JSON');
      assert.deepEqual(JSON.parse(json.bytes), [
        { Şehir: 'İzmir', 'E-posta': '[GİZLİ]', Tutar: 1250.5, Tarih: '2025-11-03' },
        { Şehir: 'Van', 'E-posta': '=1+2', Tutar: -5, Tarih: '2025-11-04' },
      ]);
      const lines = await take('JSON Lines');
      assert.equal(lines.name, 'Müşteri listesi-nihandar.jsonl');
      assert.equal(lines.bytes.toString('utf8').trim().split('\n').map((line) => JSON.parse(line)).length, 2);
      const sql = await take('SQL');
      assert.match(sql.name, /\.sql$/);
      assert.match(sql.bytes.toString('utf8'), /INSERT INTO[\s\S]*1250\.5[\s\S]*\[GİZLİ\]|INSERT INTO[\s\S]*\[GİZLİ\][\s\S]*1250\.5/);
      const markdown = await take('Markdown');
      assert.match(markdown.name, /\.md$/);
      assert.match(markdown.bytes.toString('utf8'), /\| Şehir +\|/);
      const html = await take('Web sayfası');
      assert.match(html.name, /\.html$/);
      assert.match(html.bytes.toString('utf8'), /^<!doctype html>/i);
      for (const { bytes } of [json, lines, sql, markdown, html]) assert.doesNotMatch(bytes.toString('utf8'), /ada@example/);
    }));

  it('kopyalama, dosyayla aynı metni verir; Excel için sekmeli metin', () =>
    run(async (app, page) => {
      await app.open(plain);
      await app.ready(plain.name);
      const clip = async () => {
        // The message of an earlier copy may still be on screen, so the clipboard itself says when it is done.
        await page.evaluate(() => navigator.clipboard.writeText('henüz değil'));
        await page.click('#copy');
        await page.waitForFunction(async () => (await navigator.clipboard.readText()) !== 'henüz değil');
        assert.match(await app.toast(), /kopyalandı/);
        return page.evaluate(() => navigator.clipboard.readText());
      };
      assert.equal((await clip()).replace(/\r\n/g, '\n'), "Şehir,Tutar\nİzmir,\"1.250,50\"\nVan,'=1+2\n");
      await page.locator('#export').getByRole('radio', { name: 'Excel' }).click();
      assert.equal((await clip()).replace(/\r\n/g, '\n'), "Şehir\tTutar\nİzmir\t1.250,50\nVan\t'=1+2\n");
    }));

  it('açık kişisel veri kopyalanmadan önce de sorulur', () =>
    run(async (app, page) => {
      await app.open(own);
      await app.ready(own.name);
      await page.click('#copy');
      await guard(page, 'Maskele ve kopyala');
      await page.waitForFunction(async () => /Van/.test(await navigator.clipboard.readText()));
      const text = await page.evaluate(() => navigator.clipboard.readText());
      assert.match(text, /İzmir,\[GİZLİ\],/);
      assert.doesNotMatch(text, /ada@/);
    }));

  it('indirilmemiş değişiklik varken sekme kapanmadan önce sorulur', () =>
    run(async (app, page) => {
      await app.open(plain);
      await app.ready(plain.name);
      const asks = () => page.evaluate(() => !dispatchEvent(new Event('beforeunload', { cancelable: true })));
      assert.equal(await asks(), false, 'Nothing has been changed');
      await app.command('tutara göre sırala');
      assert.equal(await asks(), true);
      await app.download(() => page.click('#download'));
      assert.equal(await asks(), false, 'The copy is on the device');
      await app.command('van satırlarını sil');
      assert.equal(await asks(), true);
    }));

  it('dosya adındaki kişi adı ve serbest metin için uyarılır', () =>
    run(async (app, page) => {
      const notes = file('Mehmet Yılmaz notlar.csv', 'Konu,Not\nKargo,Paket yarın sabah teslim edilecek\nİade,Ürün kırık geldiği için geri alındı\n');
      await app.open(notes);
      await app.ready(notes.name);
      assert.equal(await app.status(), 'Açık kişisel veri bulunmadı');
      assert.equal(await app.detail(), 'Dosya adında kişisel veri olabilir, “Not” sütununu bir de siz okuyun');
      await page.getByRole('button', { name: 'Metni göster' }).click();
      assert.equal(await page.locator('.cell.active').innerText(), 'Paket yarın sabah teslim edilecek');
      await page.getByLabel('Dosya adı').fill('notlar');
      await page.waitForFunction(() => !/Dosya adında/.test(document.querySelector('.status-text p').textContent));
    }));

  it('pano kapalıysa metin gösterilir', () =>
    run(
      async (app, page) => {
        await page.click('#copy');
        // The sample holds open data, and the clipboard is a way out as well.
        await page.getByRole('button', { name: 'Maskelemeden kopyala' }).click();
        await page.waitForFunction(() => /Tarayıcı panoya izin vermedi/.test(document.querySelector('.toast')?.textContent));
        assert.match(await app.text('.text-body'), /^Kaynak,Sayfa/);
      },
      {
        before: () => {
          Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('no')), write: () => Promise.reject(new Error('no')) } });
        },
      },
    ));

  it('parmak izi, dosyanın gerçek SHA-256 özetidir; mühür belgesi onu taşır', () =>
    run(async (app, page) => {
      await app.open(own);
      await app.ready(own.name);
      await app.command('hepsini maskele');
      const { name, bytes } = await app.download(() => page.click('#download'));
      const digest = sha256(bytes);
      await page.locator('#status').getByRole('button', { name: 'Parmak izi' }).click();
      assert.equal((await app.text('.digest')).replace(/\s/g, ''), digest);
      await page.keyboard.press('Escape');
      const paper = await app.download(() => page.locator('#status').getByRole('button', { name: 'Mühür belgesi' }).click());
      assert.equal(paper.name, name.replace('.csv', '-muhur.html'));
      const text = paper.bytes.toString('utf8');
      assert.ok(text.includes(digest) || text.replace(/<[^>]+>|\s/g, '').includes(digest));
      assert.doesNotMatch(text, /ada@example/);
      // The certificate opens on its own, without any error, and checks a file that is dropped on it.
      const path = join(folder, 'muhur.html');
      await writeFile(path, paper.bytes);
      const copy = join(folder, 'kopya.csv');
      await writeFile(copy, bytes);
      const view = await app.context.newPage();
      const troubles = [];
      view.on('pageerror', (error) => troubles.push(error.message));
      view.on('console', (message) => message.type() === 'error' && troubles.push(message.text()));
      await view.goto(pathToFileURL(path).href);
      assert.match(await view.locator('body').innerText(), /Müşteri listesi-nihandar\.csv/);
      await view.locator('input[type=file]').setInputFiles(copy);
      await view.waitForFunction(() => /aynı/i.test(document.body.innerText));
      await writeFile(copy, bytes.toString('utf8') + 'x');
      await view.locator('input[type=file]').setInputFiles(copy);
      await view.waitForFunction(() => /farklı|değil/i.test(document.body.innerText));
      assert.deepEqual(troubles, []);
    }));

  it('parolayla kilitlenen dosya yalnızca doğru parolayla açılır', () =>
    run(async (app, page) => {
      await app.open(own);
      await app.ready(own.name);
      await app.command('hepsini maskele');
      const open = await app.download(() => page.click('#download'));
      await page.getByRole('switch', { name: 'Parola ile kilitle' }).click();
      const field = page.locator('.popover').getByLabel('Parola', { exact: true });
      await field.fill('abc');
      assert.match(await app.text('.popover'), /Zayıf/);
      await page.getByRole('button', { name: 'Parola öner' }).click();
      assert.match(await app.text('.popover'), /Güçlü/);
      const password = await field.inputValue();
      await page.getByLabel('Alıcıya görünecek not').fill('Parolayı telefonla sorun');
      await page.getByRole('button', { name: 'Parolayı kullan' }).click();
      assert.equal(await app.text('#download'), 'Kilitle ve indir');
      const { name, bytes } = await app.download(() => page.click('#download'));
      assert.equal(name, 'Müşteri listesi-nihandar.html');
      const text = bytes.toString('utf8');
      assert.ok(!text.includes(password), 'The password must not be in the file');
      assert.doesNotMatch(text, /Müşteri|1\.250|2025-11/, 'Nothing about the content may be readable');
      const path = join(folder, 'kilitli.html');
      await writeFile(path, bytes);
      const view = await app.context.newPage();
      const troubles = [];
      view.on('pageerror', (error) => troubles.push(error.message));
      view.on('console', (message) => message.type() === 'error' && troubles.push(message.text()));
      view.on('request', (request) => !/^(file|data|blob):/.test(request.url()) && troubles.push(request.url()));
      await view.goto(pathToFileURL(path).href);
      assert.match(await view.locator('body').innerText(), /Parolayı telefonla sorun/);
      const input = view.locator('input').first();
      await input.fill('yanlış parola');
      await input.press('Enter');
      await view.waitForFunction(() => /Parola doğru değil/.test(document.body.innerText), null, { timeout: 20000 });
      await input.fill(password);
      await input.press('Enter');
      await view.waitForFunction(() => /Müşteri listesi-nihandar\.csv/.test(document.body.innerText), null, { timeout: 20000 });
      const shown = await view.locator('body').innerText();
      assert.match(shown, /2 satır/);
      assert.match(shown, /E-posta/, 'The first rows are shown');
      assert.match(shown, /1\.250,50/);
      await view.waitForFunction(() => /kilitlendiği andakiyle aynı/.test(document.body.innerText));
      const [download] = await Promise.all([view.waitForEvent('download'), view.getByRole('button', { name: 'İndir', exact: true }).click()]);
      assert.ok((await readFile(await download.path())).equals(open.bytes), 'The same bytes come out again');
      assert.equal(download.suggestedFilename(), open.name);
      assert.deepEqual(troubles, []);
    }));

  it('yalnızca arama sonuçları aktarılır', () =>
    run(async (app, page) => {
      await app.command('hepsini maskele');
      await page.keyboard.press('Escape');
      await page.locator('#grid').focus();
      await page.keyboard.press('/');
      await page.locator('#find-input').fill('google');
      await page.waitForFunction(() => /5 satır/.test(document.querySelector('#find-count').textContent));
      await page.locator('.take').click();
      const field = page.locator('.popover').getByLabel('Dosya adı');
      assert.equal(await field.inputValue(), 'trafik-raporu-nihandar-sonuclar');
      await field.fill('bölge.csv');
      const { name, bytes } = await app.download(() => field.press('Enter'));
      assert.equal(name, 'bölge.csv');
      const rows = parse(bytes.toString('utf8'));
      assert.equal(rows.length, 6);
      assert.ok(rows.slice(1).every(([source]) => source === 'Google'));
      assert.ok(rows.some((row) => row[4] === '[GİZLİ]'));
    }));

  it('sonuçlarda açık veri varsa sorulur; maskelemek satırları değiştirmez', () =>
    run(async (app, page) => {
      await page.click('#find-open');
      await page.click('#find-settings');
      await page.getByRole('radio', { name: 'Maskelenmemiş' }).click();
      await page.waitForFunction(() => /2 satır/.test(document.querySelector('#find-count').textContent));
      await page.keyboard.press('Escape');
      await page.locator('.take').click();
      assert.match(await app.text('.popover'), /2 satırda maskelenmemiş veri var/);
      const { bytes } = await app.download(() => page.getByRole('button', { name: 'Maskele ve indir' }).click());
      const rows = parse(bytes.toString('utf8'));
      assert.deepEqual(rows.map((row) => [row[0], row[4]]), [
        ['Kaynak', 'Notlar'],
        ['X', '[GİZLİ]'],
        ['Google', '[GİZLİ]'],
      ]);
      assert.equal(await app.status(), 'Açık kişisel veri bulunmadı');
    }));

  it('parola seçiliyse sonuçlar da kilitli iner', () =>
    run(async (app, page) => {
      await app.command('hepsini maskele');
      await page.keyboard.press('Escape');
      await page.getByRole('switch', { name: 'Parola ile kilitle' }).click();
      await page.locator('.popover').getByLabel('Parola', { exact: true }).fill('deniz-kağıt-lamba-orman-saat');
      await page.getByRole('button', { name: 'Parolayı kullan' }).click();
      await page.click('#find-open');
      await page.locator('#find-input').fill('youtube');
      await page.waitForFunction(() => /3 satır/.test(document.querySelector('#find-count').textContent));
      await page.locator('.take').click();
      const { name, bytes } = await app.download(() => page.locator('.popover').getByRole('button', { name: 'Kilitle ve indir' }).click());
      assert.equal(name, 'trafik-raporu-nihandar-sonuclar.html');
      assert.doesNotMatch(bytes.toString('utf8'), /YouTube|Oynatma/);
      const path = join(folder, 'sonuclar.html');
      await writeFile(path, bytes);
      const view = await app.context.newPage();
      await view.goto(pathToFileURL(path).href);
      await view.locator('input').first().fill('deniz-kağıt-lamba-orman-saat');
      await view.keyboard.press('Enter');
      await view.waitForFunction(() => /3 satır/.test(document.body.innerText));
      const shown = await view.locator('body').innerText();
      assert.match(shown, /Oynatma listesi/);
      assert.doesNotMatch(shown, /Google|Instagram/, 'The preview shows the found rows only');
    }));

  it('yeni dosya varsayılan ayarlarla başlar; sıfırlama biçimi de kapsar', () =>
    run(async (app, page) => {
      await app.open(plain);
      await app.ready(plain.name);
      const reset = page.getByRole('button', { name: 'Sıfırla' });
      assert.ok(await reset.isHidden());
      await radio(page, 'JSON').click();
      await reset.click();
      assert.match(await app.toast(), /Dosya adı, ayırıcı ve seçenekler sıfırlandı/);
      assert.equal(await radio(page, 'CSV').getAttribute('aria-checked'), 'true');
      await radio(page, 'Noktalı virgül').click();
      await page.getByRole('switch', { name: 'Excel’de Türkçe' }).click();
      await radio(page, 'JSON').click();
      await app.open(file('.gizli', 'a,b\n1,2'));
      await app.ready('.gizli');
      const { name, bytes } = await app.download(() => page.click('#download'));
      assert.equal(name, 'veri-nihandar.csv');
      assert.equal(bytes.toString('utf8'), '\ufeffa,b\r\n1,2\r\n');
      assert.ok(await reset.isHidden());
    }));

  it('indirme başladıktan sonra değişen ayarlar yazılan dosyayı değiştirmez', () =>
    run(async (app, page) => {
      await app.open(big('uzun.csv', 9000, (i) => `${i},Kalem ${i},kisi${i}@example.test`));
      await app.ready('uzun.csv');
      await page.click('#download');
      const { name, bytes } = await app.download(() =>
        page.evaluate(() => {
          [...document.querySelectorAll('.popover.guard button')].find((own) => own.textContent === 'Maskele ve indir').click();
          window.busy = [document.querySelector('#export').className, document.querySelector('.export-parts').inert, document.querySelector('#download').getAttribute('aria-busy')];
          [...document.querySelectorAll('#export [role=radio]')].find((own) => own.textContent === 'JSON').click();
        }),
      );
      assert.equal(name, 'uzun-nihandar.csv');
      assert.match(bytes.toString('utf8').slice(0, 60), /^\ufeffNo,Ürün,E-posta\r\n0,Kalem 0,\[GİZLİ\]\r\n/);
      assert.deepEqual(await page.evaluate(() => window.busy), ['export working', true, 'true']);
      await page.waitForFunction(() => !document.querySelector('.export-parts').inert);
      assert.equal(await radio(page, 'JSON').getAttribute('aria-checked'), 'true', 'The choice counts for the next copy');
    }));

  it('indirirken değişen tabloya mühür çizilmez', () =>
    run(async (app, page) => {
      await app.open(plain);
      await app.ready(plain.name);
      await app.command('şehir sütununu gizle');
      const { bytes } = await app.download(() => page.evaluate(() => (document.querySelector('#download').click(), document.querySelector('.history-line button').click())));
      assert.doesNotMatch(bytes.toString('utf8').split('\n')[0], /Şehir/, 'What leaves is what was on the screen when it was asked for');
      await said(page, /İndirildi: sade-nihandar\.csv/);
      assert.notEqual(await app.status(), 'İndirildi');
    }));

  it('bellekten silinen tablodan sayfada ve çıktıda iz kalmaz', () =>
    run(async (app, page) => {
      await reach(app);
      await app.open(file('gizemli dosya.csv', 'Kod,Değer\nİZ-111,İZ-222\nİZ-333,"İZ, 444"\n'));
      await app.ready('gizemli dosya.csv');
      await page.getByRole('radio', { name: 'Çıktı önizleme' }).click();
      await page.waitForFunction(() => /İZ-333/.test(document.querySelector('.text-body').textContent));
      await page.locator('#export').getByLabel('Dosya adı').fill('gizemli ad');
      await lock(page, 'İZ-parolası uzun');
      await app.download(() => page.click('#download'));
      const traces = () =>
        page.evaluate(() => {
          const { last, state, plan } = window.output;
          const kept = JSON.stringify([last, state, plan()], (_, value) => (value instanceof Map || value instanceof Set ? [...value] : value instanceof Blob ? 'İZ' : value));
          const fields = [...document.querySelectorAll('input, textarea, select')].map((own) => own.value);
          const page = document.documentElement.cloneNode(true);
          for (const own of page.querySelectorAll('script, style')) own.remove();
          return [kept, fields.join('|'), page.outerHTML].map((text) => /İZ|gizemli/.test(text));
        });
      assert.deepEqual(await traces(), [true, true, true], 'The test itself has to find the traces');
      assert.equal(await page.evaluate(() => 'parts' in window.output.last), false);
      await app.fileMenu(/bellekten sil/);
      const sure = app.dialog.getByRole('button', { name: 'Sil', exact: true });
      if (await sure.isVisible()) await sure.click();
      await page.waitForFunction(() => document.querySelector('#file-name').textContent === 'Açık dosya yok');
      await page.waitForTimeout(400);
      assert.deepEqual(await traces(), [false, false, false]);
      assert.equal(await page.evaluate(() => window.output.last), null);
      assert.equal(await page.getByRole('switch', { name: 'Parola ile kilitle' }).getAttribute('aria-checked'), 'false');
    }));

  it('şifreleme yoksa kilit önerilmez, nedeni söylenir', () =>
    run(
      async (app, page) => {
        await page.getByRole('switch', { name: 'Parola ile kilitle' }).click();
        assert.match(await app.toast(), /yalnızca diskten ya da https ile açılan sayfada çalışır\./);
        assert.equal(await page.locator('.popover').count(), 0);
      },
      { before: () => Object.defineProperty(Crypto.prototype, 'subtle', { get: () => undefined }) },
    ));

  it('bütün biçimlere klavyeyle ulaşılır', () =>
    run(async (app, page) => {
      await app.open(plain);
      await app.ready(plain.name);
      await radio(page, 'CSV').focus();
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      assert.equal(await radio(page, 'JSON').getAttribute('aria-checked'), 'true');
      await page.keyboard.press('Tab');
      const more = page.locator('#export .more');
      assert.ok(await more.evaluate((own) => own === document.activeElement && !own.closest('[role=radiogroup]') && !own.hasAttribute('role')));
      await page.keyboard.press('Enter');
      assert.deepEqual(await page.getByRole('menuitemradio').locator('span').evaluateAll((all) => all.map((own) => own.firstChild.textContent)), ['JSON Lines', 'SQL', 'Markdown', 'Web sayfası']);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      assert.equal(await more.getAttribute('aria-label'), 'Diğer biçimler, SQL seçili');
      assert.ok(await more.evaluate((own) => own === document.activeElement));
      assert.equal(await page.locator('#export [role=radiogroup]').first().getByRole('radio', { checked: true }).count(), 0);
      const { name } = await app.download(() => page.click('#download'));
      assert.equal(name, 'sade-nihandar.sql');
    }));

  it('bilinmeyen biçim, ayırıcı ve veritabanı yok sayılır', () =>
    run(async (app, page) => {
      await reach(app);
      const state = await page.evaluate(() => {
        window.output.set({ format: 'pdf', delimiter: '|', dialect: 'oracle', name: 'deneme' });
        return window.output.state;
      });
      assert.deepEqual([state.format, state.delimiter, state.dialect, state.name], ['csv', ',', 'standard', 'deneme']);
    }));

  it('mühür çizimi maskelenen değerleri ele vermez', () =>
    run(async (app, page) => {
      const drawings = [];
      for (const pays of [
        [41250, 97300, 55500],
        [120000, 1, 7],
      ]) {
        const name = `maaş${drawings.length}.csv`;
        await app.open(file(name, 'Sicil,Birim,Maaş\n' + pays.map((pay, i) => `${i},A,${pay}`).join('\n')));
        if (drawings.length) await app.press('Dosyayı aç');
        await app.ready(name);
        await app.command('maaş sütununu maskele');
        const { bytes } = await app.download(() => page.click('#download'));
        assert.doesNotMatch(bytes.toString('utf8'), new RegExp(pays[0]));
        const paper = await app.download(() => proof(app, 'Mühür belgesi').click());
        const [svg] = /<svg class="muhur"[\s\S]*?<\/svg>/.exec(paper.bytes.toString('utf8'));
        const paths = svg.match(/<path [^>]*>/g);
        assert.match(paths.at(-1), /stroke-linecap="round"/, 'The rays come last');
        drawings.push(svg.replace(paths.at(-1), ''));
      }
      assert.equal(drawings[0], drawings[1]);
    }));

  it('kilitli sayfa tablo hakkında hiçbir şey söylemez', () =>
    run(async (app, page) => {
      const drawings = [];
      for (const [name, table] of [
        ['uzun.csv', 'Birim,Maaş,Ek\n' + 'Satış,41250,3\n'.repeat(17)],
        ['kısa.csv', 'Renk\nMor\nGri'],
      ]) {
        await app.open(file(name, table));
        await app.ready(name);
        await lock(page, 'deniz-kağıt-lamba-orman', 'Salonun adı');
        const { bytes } = await app.download(() => page.click('#download'));
        const text = bytes.toString('utf8');
        const bare = text.replace(/<(script|style|svg)[\s\S]*?<\/\1>|<meta[^>]*>/g, '');
        assert.equal(/Birim|Maaş|Satış|41250|Renk|Mor|Gri|uzun|kısa|\b17\b/.exec(bare), null);
        assert.match(text, /Salonun adı/);
        drawings.push(/<svg class="muhur"[\s\S]*?<\/svg>/.exec(text)[0]);
      }
      assert.equal(drawings[0], drawings[1]);
    }));

  it('kilitli dosyada özet ve belge içteki dosyayı, durum kilitli dosyayı anlatır', () =>
    run(async (app, page) => {
      await app.open(plain);
      await app.ready(plain.name);
      const inner = await app.download(() => page.click('#download'));
      await proof(app, 'Parmak izi').click();
      assert.match(await app.dialog.innerText(), /“sade-nihandar\.csv” dosyasının SHA-256 özeti\. Alıcının dosyasındaki özet bununla aynıysa dosya yolda değişmemiştir\./);
      await page.keyboard.press('Escape');
      await page.getByRole('switch', { name: 'Parola ile kilitle' }).click();
      const form = page.locator('.popover');
      assert.match(await form.innerText(), /Bu notu parolayı bilmeyenler de okur\./);
      await form.getByLabel('Parola', { exact: true }).fill('deniz-kağıt-lamba-orman');
      await page.keyboard.press('Enter');
      const { name, bytes } = await app.download(() => page.click('#download'));
      assert.equal(name, 'sade-nihandar.html');
      assert.match(await app.detail(), new RegExp(`^sade-nihandar\\.html, ${sizeText(bytes.length)}$`));
      await proof(app, 'Parmak izi').click();
      const dialog = await app.dialog.innerText();
      assert.match(dialog, /“sade-nihandar\.csv” dosyasının SHA-256 özeti\. Alıcı kilitli dosyayı açınca aynı özeti görür\. İki özet aynıysa dosya yolda değişmemiştir\./);
      assert.ok(dialog.replace(/\s/g, '').includes(sha256(inner.bytes)));
      await page.keyboard.press('Escape');
      const paper = await app.download(() => proof(app, 'Mühür belgesi').click());
      assert.equal(paper.name, 'sade-nihandar-muhur.html');
      const path = join(folder, 'kilitli-muhur.html');
      await writeFile(path, paper.bytes);
      const view = await app.context.newPage();
      await view.goto(pathToFileURL(path).href);
      const text = await view.locator('body').innerText();
      assert.match(text, /sade-nihandar\.csv/);
      assert.match(text, /Bu özet, parolayla kilitlenen dosyanın içindeki tabloya aittir\. Doğrulamak için önce kilidi açıp dosyayı indirin\./);
      const copy = join(folder, 'iç.csv');
      await writeFile(copy, inner.bytes);
      await view.locator('input[type=file]').setInputFiles(copy);
      await view.waitForFunction(() => /Aynı dosya/.test(document.body.innerText));
    }));

  it('belgeler çıkarılanı anmaz: ne özgün ad, ne eski başlık, ne gizlenen sütun', () =>
    run(async (app, page) => {
      await app.open(file('Ahmet Yılmaz borç dosyası.csv', 'Ahmet,Sicil,Tutar,Not\n1,2,3,=1\n4,5,6,ada@example.test\n'));
      await app.ready('Ahmet Yılmaz borç dosyası.csv');
      await app.command('sicil sütununu gizle');
      await app.command('Ahmet sütununun adını Maaş yap');
      await page.locator('#export').getByLabel('Dosya adı').fill('rapor');
      await other(page, 'Web sayfası');
      await page.click('#download');
      const { bytes } = await app.download(() => guard(page, 'Maskelemeden indir'));
      const html = bytes.toString('utf8');
      assert.match(html, /<title>rapor<\/title>/);
      const paper = (await app.download(() => proof(app, 'Mühür belgesi').click())).bytes.toString('utf8');
      for (const text of [html, paper]) assert.equal(/Ahmet|borç|Sicil/i.exec(text.replace(/<style[\s\S]*?<\/style>/g, '')), null);
      assert.match(paper, /<li>1 sütun gizlendi<\/li>/);
      assert.match(paper, /<li>1 sütunun adı değiştirildi<\/li>/);
      assert.match(paper, /Bu kopyada 1 hücrenin formülü etkisiz\./);
      assert.match(paper, /1 olası kişisel veri bilerek maskelenmeden bırakıldı\./);
      // Only some formats could run a formula at all.
      await radio(page, 'JSON').click();
      await app.download(() => page.click('#download'));
      const plainer = (await app.download(() => proof(app, 'Mühür belgesi').click())).bytes.toString('utf8');
      assert.doesNotMatch(plainer, /formül etkisiz/);
    }));

  it('kişisel veri içeren koşul tarife yalnızca istenirse girer', () =>
    run(async (app, page) => {
      await app.open(file('kişiler.csv', 'Şehir,E-posta,Puan\nVan,ada@example.test,1\nİzmir,can@example.test,2\nVan,ece@example.test,3\n'));
      await app.ready('kişiler.csv');
      await app.command('ada@example.test satırlarını çıkar');
      await app.command('yalnızca van satırları');
      await page.click('#recipes');
      const panel = page.locator('#panel');
      assert.match(await panel.innerText(), /Bu tarif şu değerleri de saklar: “Van”\./i);
      assert.match(await panel.innerText(), /İçlerinde sütun adları, koşullar ve değiştirilecek metinler vardır\./);
      const personal = panel.getByLabel('Kişisel veri içeren kuralları da kaydet');
      assert.equal(await personal.isChecked(), false);
      assert.match(await panel.innerText(), /1 koşul bu yüzden tarife yazılmaz\./);
      const kept = () => page.evaluate(() => localStorage.getItem('nihandar-tarifler'));
      await panel.getByLabel('Tarif adı').fill('Birinci');
      await page.keyboard.press('Enter');
      assert.match(await kept(), /van/i);
      assert.doesNotMatch(await kept(), /ada@/);
      await personal.focus();
      await page.keyboard.press('Space');
      assert.equal(await personal.isChecked(), true);
      assert.ok(await personal.evaluate((own) => own === document.activeElement), 'The switch keeps the focus');
      await panel.getByLabel('Tarif adı').fill('İkinci');
      await page.keyboard.press('Enter');
      assert.match(await kept(), /ada@/);
      assert.equal(await personal.isChecked(), false, 'Asked again for the next recipe');
    }));

  it('tarif uyarıları kapatıyorsa söylenir; başkasının tarifi kapatamaz', () =>
    run(async (app, page) => {
      const shared = { kind: 'nihandar-tarif', version: 1, name: 'Paylaşılan', known: ['Şehir', 'E-posta'], columns: ['Şehir', 'E-posta'], allowed: ['email', 'name'] };
      await page.click('#recipes');
      await page.locator('#panel input[type=file]').setInputFiles(file('paylaşılan.json', JSON.stringify(shared)));
      await said(page, /“Paylaşılan” eklendi\. Uyarı ayarları alınmadı\./);
      assert.doesNotMatch(await page.locator('#panel').innerText(), /uyarı kapalı/);
      await page.evaluate((recipe) => localStorage.setItem('nihandar-tarifler', JSON.stringify([{ id: 'a', recipe }])), shared);
      await page.reload();
      await page.waitForFunction(() => !document.body.classList.contains('starting'));
      await app.open(own);
      await app.ready(own.name);
      await page.click('#recipes');
      assert.match(await page.locator('#panel .recipes').innerText(), /2 sütun ve 2 tür için uyarı kapalı/);
      await page.locator('#panel').getByRole('button', { name: 'Uygula' }).click();
      await said(page, /“Paylaşılan” uygulandı, 2 tür için uyarı kapalı/);
    }));

  it('sayfadan dışarı bağlantı ve yabancı kod yolu yok', () =>
    run(async (app, page) => {
      const doors = () =>
        page.evaluate(() => {
          const refused = (run) => {
            try {
              run();
              return false;
            } catch {
              return true;
            }
          };
          return [window.RTCPeerConnection, window.webkitRTCPeerConnection, refused(() => (document.createElement('p').innerHTML = '<b>x</b>')), refused(() => new Worker('https://example.test/a.js'))];
        });
      assert.deepEqual(await doors(), [undefined, undefined, true, true]);
      // Every refusal is reported on the console, once for the markup and once for the address.
      assert.equal(app.problems.splice(0).filter((own) => /Konsol/.test(own)).length > 0, true);
    }));

  it('şerit her zaman tek satırda kalır; yer yoksa seçenekler katlanır', () =>
    run(async (app, page) => {
      await page.setViewportSize({ width: 1280, height: 720 });
      const inside = async () => {
        const [parts, end] = await Promise.all(['.export-parts', '.export-end'].map((name) => page.locator(name).evaluate((own) => ({ right: own.getBoundingClientRect().right, rest: own.scrollWidth - own.clientWidth, left: own.getBoundingClientRect().left }))));
        assert.equal(parts.rest, 0);
        assert.ok(parts.right <= end.left);
        assert.ok(end.right <= 1240);
      };
      await app.open(plain);
      await app.ready(plain.name);
      await radio(page, 'Sekme').click();
      await inside();
      assert.ok(await page.getByRole('switch', { name: 'Parola ile kilitle' }).isVisible());
      await app.open(big('Müşteri hareketleri 2026 dördüncü çeyrek.csv', 9000, (i) => `${i},Kalem numara ${i},yok`));
      await app.ready('Müşteri hareketleri 2026 dördüncü çeyrek.csv');
      await radio(page, 'Sekme').click();
      await inside();
      const folded = page.getByRole('button', { name: 'Seçenekler: Excel’de Türkçe' });
      await folded.click();
      await page.getByRole('switch', { name: 'Parola ile kilitle' }).click();
      await page.locator('.popover').getByLabel('Parola', { exact: true }).fill('deniz-kağıt-lamba');
      await page.keyboard.press('Enter');
      await page.getByRole('button', { name: 'Seçenekler: Excel’de Türkçe ve parola' }).waitFor();
      await inside();
    }));

  it('önerilen parola okunur, dar ekranda da', () =>
    run(
      async (app, page) => {
        await page.click('.export-summary');
        await page.getByRole('switch', { name: 'Parola ile kilitle' }).click();
        const field = page.locator('.popover').getByLabel('Parola', { exact: true });
        for (let i = 0; i < 5; i++) {
          await page.getByRole('button', { name: 'Parola öner' }).click();
          assert.ok(await field.evaluate((own) => own.scrollWidth <= own.clientWidth && own.scrollHeight <= own.clientHeight));
        }
      },
      { width: 320, height: 640, touch: true },
    ));

  it('kısa ekranda metinden tabloya dönülür', () =>
    run(
      async (app, page) => {
        await app.fileMenu('Çıktıyı metin olarak gör');
        const back = page.getByRole('button', { name: 'Tabloya dön' });
        await page.waitForTimeout(400);
        const box = await back.boundingBox();
        assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 844 && box.y + box.height <= 390);
        await back.tap();
        assert.ok(await page.locator('#grid').isVisible());
      },
      { width: 844, height: 390, touch: true },
    ));

  it('seçenekler zorunlu renklerde de ayırt edilir', () =>
    run(async (app, page) => {
      await page.emulateMedia({ forcedColors: 'active' });
      const look = (name) => page.getByRole('switch', { name }).locator('i').evaluate((own) => [getComputedStyle(own).borderTopWidth, getComputedStyle(own).backgroundColor]);
      const [on, off] = [await look('Excel’de Türkçe'), await look('Parola ile kilitle')];
      assert.equal(on[0], '1px');
      assert.equal(off[0], '1px');
      assert.notEqual(on[1], off[1]);
    }));

  it('kontrol raporunda hücre değeri yok', () =>
    run(async (app, page) => {
      await page.click('#audit');
      const { name, bytes } = await app.download(() => page.locator('#panel').getByRole('button', { name: 'Raporu indir' }).click());
      assert.equal(name, 'nihandar-kontrol.csv');
      const text = bytes.toString('utf8');
      assert.doesNotMatch(text, /basin@|Google|trafik-raporu|Ziyaretçi|Notlar|000 00/);
      assert.match(text, /Maskelenmemiş/);
    }));

  it('çıktı önizleme, indirilen dosyanın aynısıdır', () =>
    run(async (app, page) => {
      const lines = Array.from({ length: 3000 }, (_, i) => (i === 159 ? '159,"iki\nsatır"' : `${i},Kayıt ${i}`));
      await app.open(file('uzun.csv', ['Sıra,Metin', ...lines, '9999,=1'].join('\n')));
      await app.ready('uzun.csv');
      await page.getByRole('radio', { name: 'Çıktı önizleme' }).click();
      await page.waitForFunction(() => document.querySelector('.text-body').textContent.includes('Kayıt'));
      const { bytes } = await app.download(() => page.click('#download'));
      const text = bytes.toString('utf8').replace(/^\ufeff/, '');
      const sections = page.locator('.text-tools select');
      let shown = '';
      const count = (await sections.count()) ? await sections.locator('option').count() : 1;
      for (let i = 0; i < count; i++) {
        if (count > 1) {
          await sections.selectOption(String(i));
          await page.waitForTimeout(150);
        }
        shown += await page.locator('.text-body').evaluate((element) => element.textContent);
      }
      assert.equal(shown, text);
      const visible = await page.locator('.text-body').evaluate((element) => element.textContent);
      /** Other pages share the clipboard: what one of them has written over is copied again. */
      const copies = async (expected) => {
        for (let tries = 0; tries < 40; tries++) {
          if (tries % 10 === 0) await page.keyboard.press('Control+C');
          if ((await page.evaluate(() => navigator.clipboard.readText())) === expected) return true;
          await page.waitForTimeout(50);
        }
        return false;
      };
      await page.getByRole('button', { name: 'Tümünü seç' }).click();
      assert.equal(await copies(visible), true);
      // The shortcut means the text, wherever the keyboard stands, and never the words of the whole page.
      for (const place of ['.text-body', '#audit']) {
        await page.evaluate(() => (getSelection().removeAllRanges(), navigator.clipboard.writeText('')));
        await page.locator(place).press('Control+A');
        assert.equal(await copies(visible), true, place);
      }
      await page.getByRole('button', { name: 'Uzun satırları alta geçir' }).click();
      assert.ok(await page.locator('.text-body').evaluate((element) => element.scrollWidth <= element.clientWidth + 1));
    }));

  it('büyük kopya da indirme olarak çıkar, sayfa diskteki hiçbir dosyaya yazmaz', () =>
    run(
      async (app, page) => {
        const rows = Array.from({ length: 12000 }, (_, i) => `${i},Kalem ${i},=2`).join('\n');
        await app.open(file('büyük.csv', 'No,Ürün,Not\n' + rows));
        await app.ready('büyük.csv');
        assert.equal(await page.getByRole('switch', { name: /disk/i }).count(), 0);
        const { name, bytes } = await app.download(() => page.click('#download'));
        assert.equal(name, 'büyük-nihandar.csv');
        const written = bytes.toString('utf8');
        assert.equal(written.split('\r\n').length, 12002);
        assert.match(written, /^\ufeffNo,Ürün,Not\r\n0,Kalem 0,'=2\r\n/);
        assert.equal(await app.status(), 'İndirildi');
        // Without room for the copy nothing is handed over, and nobody is told that it was.
        await page.evaluate(() => (window.full = true));
        await app.command('ürünü büyük harfe çevir');
        await page.click('#download');
        await page.waitForFunction(() => /kopyaya yer yok/.test(document.querySelector('.toast')?.textContent), null, { timeout: 20000 });
        assert.notEqual(await app.status(), 'İndirildi');
        await page.evaluate(() => (window.full = false));
        const again = await app.download(() => page.click('#download'));
        assert.match(again.bytes.toString('utf8'), /\r\n11999,KALEM 11999,'=2\r\n$/);
        assert.equal(await page.evaluate(() => window.asked), undefined);
      },
      {
        before: () => {
          window.showSaveFilePicker = async () => (window.asked = true);
          const read = Blob.prototype.arrayBuffer;
          Blob.prototype.arrayBuffer = function () {
            return window.full && this.size === 1 ? Promise.reject(new DOMException('No room', 'NotReadableError')) : read.call(this);
          };
        },
      },
    ));
});
