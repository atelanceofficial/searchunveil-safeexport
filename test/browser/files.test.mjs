// Every way a file gets in, on the finished page: formats, damaged files, encodings, archives, clipboard and drop.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { gzipSync } from 'node:zlib';
import xlsx from 'xlsx';
import { file, launch, visit } from '../support/app.mjs';
import { dataFile, dbase, docx, hiddenBook, image, in1254, pdf, workbook, xml, zip } from '../support/fixtures.mjs';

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

describe('dosya okuma', { concurrency: 3 }, () => {
  it('ayırıcıyı ve metni içerikten tanır', () =>
    run(async (app, page) => {
      await app.opens(file('uzantısız', 'İl;Kod\nİzmir;001'), cities);
      await app.opens(file('rapor.PSV', 'İl|Kod\nİzmir|001'), cities);
      await app.opens(file('ayraç.csv', 'sep=;\r\nİl;Kod\r\nİzmir;001'), cities);
      await app.opens(file('UTF16.dat', Buffer.from('\ufeffİl\tKod\nİzmir\t001', 'utf16le')), cities);
      await app.opens(file('metin.log', '[saat] selam\n"alıntı\nson, örnek'), [['[saat] selam'], ['"alıntı'], ['son, örnek']]);
      await app.opens(file('markup.html', '<script>window.INJECTED=1</script>\n=command'), [['<script>window.INJECTED=1</script>'], ["'=command"]]);
      assert.equal(await page.evaluate(() => window.INJECTED), undefined);
    }));

  it('okuma biçimi sonradan değiştirilebilir ve hatırlanır', () =>
    run(async (app, page) => {
      const own = file('yeniden.log', 'İl|Kod\nİzmir|001');
      await app.opens(own, [['İl|Kod'], ['İzmir|001']]);
      await app.fileMenu('Başka biçimde oku');
      await app.field('Tabloda göster').selectOption('table');
      await app.field('Sütunları ayıran işaret').selectOption('|');
      await app.press('Tabloyu aç');
      await app.ready(own.name);
      assert.deepEqual(await app.csv(), cities);
      await app.fileMenu('Başka biçimde oku');
      assert.equal(await app.field('Sütunları ayıran işaret').inputValue(), '|');
      assert.equal(await app.field('Tabloda göster').inputValue(), 'table');
    }));

  it('bozuk bir CSV yerinde düzeltilebilir', () =>
    run(async (app, page) => {
      const damaged = file('eksik.csv', 'İl,Kod\r\n"İzmir,001');
      await app.open(damaged);
      const area = app.field('Tablo metni');
      await area.waitFor();
      assert.match(await page.locator('.issue').first().innerText(), /2\. satır/);
      await area.fill('İl;Kod\nİzmir;001');
      await app.field('Sütunları ayıran işaret').selectOption(';');
      await app.press('Tabloyu aç');
      await app.ready(damaged.name);
      assert.deepEqual(await app.csv(), cities);
      const original = await app.download(() => app.fileMenu('Özgün dosyayı indir'));
      assert.ok(original.bytes.equals(damaged.buffer));
      assert.equal(original.name, damaged.name);
    }));

  it('bozuk dosya açık tabloya dokunmaz', () =>
    run(async (app, page) => {
      await app.open(file('test.csv', 'a,b\n"bozuk'));
      await app.field('Tablo metni').waitFor();
      await page.keyboard.press('Escape');
      await app.ready('trafik-raporu.csv');
      assert.equal(await app.status(), '2 hücre maskelenmemiş');
    }));

  for (const type of ['xlsx', 'xls', 'xlsb', 'ods'])
    it(`Excel dosyası: ${type}`, () => run((app) => app.opens(file('kitap.' + type, workbook(type)), book)));

  it('kopya, açılan dosyayla aynı biçimde hazırlanır', () =>
    run(async (app, page) => {
      const chosen = () =>
        page.evaluate(() =>
          [...document.querySelectorAll('#export :is([role=radio][aria-checked=true], .more.chosen)')].filter((own) => own.checkVisibility()).map((own) => own.textContent.trim()),
        );
      const reset = page.locator('#export').getByRole('button', { name: 'Sıfırla' });
      assert.deepEqual(await chosen(), ['CSV', 'Virgül']);
      for (const [own, ...expected] of [
        [file('noktalı.csv', 'İl;Kod\nİzmir;001'), 'CSV', 'Noktalı virgül'],
        [file('sekmeli.tsv', 'İl\tKod\nİzmir\t001'), 'CSV', 'Sekme'],
        [file('borulu.psv', 'İl|Kod\nİzmir|001'), 'CSV', 'Virgül'],
        [file('kitap.xls', workbook('xls')), 'Excel'],
        [file('metin.xls', 'İl\tKod\nİzmir\t001'), 'Excel'],
        [file('sayfa.xls', '<table><tr><td>İl</td></tr><tr><td>İzmir</td></tr></table>'), 'Excel'],
        [file('liste.json', '[{"İl":"İzmir"}]'), 'JSON'],
        [file('liste.jsonl', '{"İl":"İzmir"}\n{"İl":"Van"}'), 'JSON Lines'],
        [file('belge.docx', await docx()), 'Excel'],
      ]) {
        await app.open(own);
        await app.ready(own.name);
        assert.deepEqual(await chosen(), expected, own.name);
        assert.equal(await reset.isVisible(), false);
      }
      // A choice made by hand can be taken back and does not reach the next file.
      await app.choose('JSON');
      await reset.click();
      assert.deepEqual(await chosen(), ['Excel']);
      await app.choose('JSON');
      await page.click('#paste');
      await app.field('Tablo metni').fill('İl\tKod\nİzmir\t001');
      await app.press('Tabloyu aç');
      await app.ready('veri.csv');
      assert.deepEqual(await chosen(), ['Excel'], 'cells copied from a spreadsheet');
      // Files that look alike are joined into one that looks the same.
      for (const [other, ...expected] of [
        [file('iki.csv', 'İl;Kod\nVan;065'), 'CSV', 'Noktalı virgül'],
        [file('üç.csv', 'İl,Kod\nVan,065'), 'CSV', 'Virgül'],
      ]) {
        await app.open(file('bir.csv', 'İl;Kod\nİzmir;001'), other);
        await app.dialog.getByRole('button', { name: 'Birleştir', exact: true }).and(page.locator(':enabled')).click();
        await app.ready('birlesik.csv');
        assert.deepEqual(await chosen(), expected, other.name);
      }
    }));

  it('JSON, JSON Lines ve XML', () =>
    run(async (app) => {
      await app.opens(file('kimlik.json', '[{"ad":"Ali","id":99999999999999999999,"nesne":{"i":1}},{"ad":"Ece","not":"=5"}]'), [
        ['ad', 'id', 'nesne', 'not'],
        ['Ali', '99999999999999999999', '{"i":1}', ''],
        ['Ece', '', '', "'=5"],
      ]);
      await app.opens(file('veri.ndjson', '{"ad":"Ada"}\r\n\n{"no":2,"ad":"Bora"}'), [
        ['ad', 'no'],
        ['Ada', ''],
        ['Bora', '2'],
      ]);
      await app.opens(file('sayfa.json', '[["İl","Kod"],["İzmir","001"]]'), cities);
      await app.opens(file('kayit.xml', xml), [
        ["'@id", 'Ad', 'Not'],
        ['001', 'İpek', 'selam'],
        ['002', 'Öykü', "'=2"],
      ]);
      await app.opens(file('bosluk.xml', '<l><k><a xml:space="preserve">  iki  </a><b><![CDATA[ üç ]]></b></k></l>'), [
        ['a/@xml:space', 'a', 'b'],
        ['preserve', '  iki  ', ' üç '],
      ]);
    }));

  it('PDF, Word, PowerPoint ve OpenDocument', () =>
    run(async (app) => {
      await app.opens(file('sayfa.pdf', pdf()), [
        ['Sayfa', 'Metin'],
        ['1', 'Hello Atelance'],
      ]);
      await app.opens(file('metin.docx', await docx()), [
        ['Paragraf', 'Metin'],
        ['1', 'Merhaba Çağrı & İpek'],
        ['2', "'=12"],
      ]);
      await app.opens(
        file(
          'sunum.pptx',
          await zip({
            'ppt/slides/slide2.xml': '<slide><a:p><a:t>İkinci</a:t></a:p></slide>',
            'ppt/slides/slide1.xml': '<slide><a:p><a:t>İlk</a:t></a:p></slide>',
          }),
        ),
        [
          ['Slayt', 'Metin'],
          ['1', 'İlk'],
          ['2', 'İkinci'],
        ],
      );
      await app.opens(
        file('a.odt', await zip({ mimetype: 'application/vnd.oasis.opendocument.text', 'content.xml': '<r><text:p>Bir<text:s text:c="3"/>iki</text:p></r>' })),
        [
          ['Paragraf', 'Metin'],
          ['1', 'Bir   iki'],
        ],
      );
    }));

  it('sunum slaytları gösterim sırasında okunur', () =>
    run((app) =>
      zip({
        'ppt/presentation.xml': '<p:p xmlns:r="r"><p:sldIdLst><p:sldId id="1" r:id="b"/><p:sldId id="2" r:id="a"/></p:sldIdLst></p:p>',
        'ppt/_rels/presentation.xml.rels':
          '<Relationships><Relationship Id="a" Type="x/slide" Target="slides/slide1.xml"/><Relationship Id="b" Type="x/slide" Target="slides/slide2.xml"/></Relationships>',
        'ppt/slides/slide1.xml': '<s><a:p><a:t>Dosyada ilk</a:t></a:p></s>',
        'ppt/slides/slide2.xml': '<s><a:p><a:t>Gösterimde ilk</a:t></a:p></s>',
      }).then((bytes) =>
        app.opens(file('sıra.pptx', bytes), [
          ['Slayt', 'Metin'],
          ['1', 'Gösterimde ilk'],
          ['2', 'Dosyada ilk'],
        ]),
      ),
    ));

  it('ZIP içinden dosya listesi ya da tek bir dosya', () =>
    run(async (app, page) => {
      await app.open(file('paket.zip', await zip({ 'a.md': 'selam', 'b/c.txt': 'hello' })));
      await app.field('Tabloda göster').waitFor();
      assert.equal(await app.dialog.locator('h2').innerText(), 'Arşiv içeriği');
      await app.press('Tabloyu aç');
      await app.ready('paket.zip');
      assert.deepEqual((await app.csv()).slice(0, 3).map((row) => row.slice(0, 2)), [
        ['Dosya adı', 'Boyut'],
        ['a.md', '0,005 KB'],
        ['b/c.txt', '0,005 KB'],
      ]);
      await app.fileMenu('Başka biçimde oku');
      await app.field('Tabloda göster').selectOption('1');
      await app.press('Tabloyu aç');
      await app.ready('paket.zip');
      assert.deepEqual(await app.csv(), [['hello']]);
    }));

  it('GZIP açılır, bozuk olan açık bir hata verir', () =>
    run(async (app, page) => {
      const packed = file('veri.csv.gz', gzipSync('İl,Kod\nİzmir,001'));
      await app.open(packed);
      await app.field('Tabloda göster').waitFor();
      await app.press('Tabloyu aç');
      await app.ready(packed.name);
      assert.deepEqual(await app.csv(), cities);
      await app.open(file('bozuk.gz', packed.buffer.subarray(0, 12)));
      await app.field('Tabloda göster').waitFor();
      await app.press('Tabloyu aç');
      await page.locator('dialog .issue:not([hidden])').waitFor();
      await app.field('Tabloda göster').selectOption('inventory');
      await app.press('Tabloyu aç');
      await app.ready('bozuk.gz');
      assert.equal((await app.csv())[1][3], '0,012 KB');
    }));

  it('çalışma sayfası ve kayıt grubu seçilir', () =>
    run(async (app, page) => {
      const multi = file('dönemler.xlsx', workbook('xlsx', true));
      await app.open(multi);
      await app.field('Tabloda göster').waitFor();
      assert.equal(await app.dialog.locator('h2').innerText(), 'Çalışma sayfası seçin');
      assert.deepEqual(await app.field('Tabloda göster').locator('optgroup').first().locator('option').allTextContents(), ['Ocak', 'Şubat']);
      await app.field('Tabloda göster').selectOption('1');
      await app.press('Tabloyu aç');
      await app.ready(multi.name);
      assert.deepEqual(await app.csv(), book);
      await app.open(file('gruplar.json', '{"tr":[{"il":"Van"}],"it":[{"il":"Roma"}]}'));
      await app.field('Tabloda göster').waitFor();
      await app.field('Tabloda göster').selectOption('1');
      await app.press('Tabloyu aç');
      await app.ready('gruplar.json');
      assert.deepEqual(await app.csv(), [['il'], ['Roma']]);
    }));

  it('.xls adını taşıyan web sayfası ve eski dBase dosyası Türkçe harfleriyle açılır', () =>
    run(async (app, page) => {
      const statement =
        '<html><head><meta http-equiv="Content-Type" content="text/html; charset=windows-1254"></head><body><script>window.INJECTED=1</script><img src=x onerror="window.INJECTED=1">' +
        '<table><tr><td>Şube</td><td>Moda</td></tr></table><table><caption>Hesap hareketleri</caption><tr><th>Tarih</th><th>Açıklama</th><th>Tutar</th></tr>' +
        '<tr><td>03.11.2025</td><td>Çağrı <b>Işık</b> havale</td><td>1.250,50</td></tr><tr style="display:none"><td>03.11.2025</td><td>İade</td><td>-12,00</td></tr></table></body></html>';
      const own = file('hesap.xls', in1254(statement));
      await app.open(own);
      const tables = app.field('Tabloda göster');
      await tables.waitFor();
      assert.equal(await app.dialog.locator('h2').innerText(), 'Tablo seçin');
      assert.deepEqual(await tables.locator('optgroup').first().locator('option').allTextContents(), [
        'Tablo 1 (1 satır, 2 sütun)',
        'Hesap hareketleri (2 satır, 3 sütun)',
        'Bütün tablolar, alt alta',
      ]);
      assert.equal(await tables.inputValue(), '1');
      await app.press('Tabloyu aç');
      await app.ready(own.name);
      assert.match(await app.toast(), /gizli 1 satır da açıldı/);
      assert.deepEqual(await app.csv(), [
        ['Tarih', 'Açıklama', 'Tutar'],
        ['03.11.2025', 'Çağrı Işık havale', '1.250,50'],
        ['03.11.2025', 'İade', '-12,00'],
      ]);
      assert.equal(await page.evaluate(() => window.INJECTED), undefined);
      await app.opens(file('cari.dbf', dbase([['SEHIR', 'UNVAN'], ['Muğla', 'Gül Şen']])), [
        ['SEHIR', 'UNVAN'],
        ['Muğla', 'Gül Şen'],
      ]);
      // Two such files become one table like any others.
      await app.open(file('bir.xls', in1254('<table><tr><td>Şehir<td>No<tr><td>Iğdır<td>76</table>')), file('iki.xls', in1254('Şehir\tNo\r\nMuğla\t48')));
      await app.dialog.getByRole('button', { name: 'Birleştir', exact: true }).and(page.locator(':enabled')).click();
      await app.ready('birlesik.csv');
      assert.deepEqual(await app.csv(), [
        ['Şehir', 'No'],
        ['Iğdır', '76'],
        ['Muğla', '48'],
      ]);
    }));

  it('Excel’de gizli satırlar, sütunlar ve sayfalar söylenir, tek adımda çıkarılır', () =>
    run(async (app, page) => {
      const own = file('satış.xlsx', hiddenBook());
      await app.open(own);
      const sheets = app.field('Tabloda göster');
      await sheets.waitFor();
      assert.deepEqual(await sheets.locator('optgroup').first().locator('option').allTextContents(), ['Taslak (gizli)', 'Satış']);
      await app.press('Tabloyu aç');
      await app.ready(own.name);
      const note = await app.toast();
      assert.match(note, /^1 formülün sonucu dosyada yok\. Dosyayı Excel’de açıp kaydedin, sonra yeniden açın\. Dosyada gizli 1 satır ve 1 sütun da açıldı\./);
      await page.setViewportSize({ width: 390, height: 844 });
      const { x, width, y, height } = await page.locator('.toast').boundingBox();
      assert.ok(x >= 0 && x + width <= 390 && y >= 0 && y + height <= 844);
      await page.setViewportSize({ width: 1440, height: 900 });
      assert.equal((await app.csv()).length, 4);
      await page.locator('.toast').getByRole('button', { name: 'Gizlileri çıkar' }).click();
      await page.waitForFunction(() => !/Kalem/.test(document.querySelector('#grid').textContent));
      assert.deepEqual(await app.csv(), [
        ['Ürün', 'Adet', 'Fiyat', 'Toplam'],
        ['Defter', '3', '12.5', "'=B2*C2"],
        ['Silgi', '1', '99.95', '99.95'],
      ]);
    }));

  it('dosyadan alınmayanlar bildirimde, Geçmiş’te ve mühür belgesinde yazar', () =>
    run(async (app, page) => {
      const deleted = Object.assign(['2', 'Muş'], { isDeleted: true });
      await app.open(dataFile('kayit.dbf', dbase([['KOD', 'SEHIR'], ['1', 'Van'], deleted, ['3', 'Kars']])));
      await app.ready('kayit.dbf');
      const told = /silinmiş olarak işaretli 1 kayıt alınmadı/i;
      assert.match(await app.toast(), told);
      assert.deepEqual((await app.csv()).slice(1), [['1', 'Van'], ['3', 'Kars']]);
      await page.click('#history');
      assert.match(await page.locator('#panel').innerText(), told);
      await page.locator('#panel').getByRole('button', { name: 'Kapat' }).click();
      await app.download(() => page.click('#download'));
      const paper = await app.download(() => page.locator('#status').getByRole('button', { name: 'Mühür belgesi' }).click());
      assert.match(paper.bytes.toString('utf8'), /<li>Silinmiş olarak işaretli 1 kayıt alınmadı<\/li>/);
    }));

  it('eski Word dosyası ne yapılacağını söyler', () =>
    run(async (app) => {
      await app.open(dataFile('mektup.doc', Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0])));
      assert.match(await app.dialog.innerText(), /Word’de açıp \.docx olarak kaydedin, sonra yeniden açın\./);
    }));

  it('gizli satırlar bildirim geçtikten sonra Geçmiş’ten de çıkarılır', () =>
    run(async (app, page) => {
      const own = file('satış.xls', hiddenBook('xls'));
      await app.open(own);
      await app.press('Tabloyu aç');
      await app.ready(own.name);
      await page.click('#history');
      const panel = page.locator('#panel');
      assert.match(await panel.innerText(), /Dosya açıldı, gizli 1 sütun da içinde/);
      await panel.getByRole('button', { name: 'Gizlileri çıkar' }).click();
      await panel.getByText('Dosyada gizli olan 1 sütun çıkarıldı').waitFor();
      assert.equal(await panel.getByRole('button', { name: 'Gizlileri çıkar' }).count(), 0);
      assert.deepEqual(await app.heads(), ['Ürün', 'Adet', 'Fiyat', 'Toplam']);
    }));

  it('Excel’in yuvarladığı tutar kopyaya tam gider', () =>
    run(async (app, page) => {
      const own = file('satış.xlsx', hiddenBook());
      await app.open(own);
      await app.press('Tabloyu aç');
      await app.ready(own.name);
      await app.choose('Excel');
      const { bytes } = await app.download(() => page.click('#download'));
      const { Sheets, SheetNames } = xlsx.read(bytes, { type: 'buffer' });
      assert.deepEqual(['C2', 'C3', 'C4'].map((cell) => Sheets[SheetNames[0]][cell].v), [12.5, 0.45, 99.95]);
    }));

  it('iki türlü okunabilen sayılar söylenir ve sütun panelinden çevrilir', () =>
    run(async (app, page) => {
      const own = file('kantar.csv', 'Kilo;Tarih\n12,500;11.11.2025\n8,750;12.11.2025');
      await app.open(own);
      await app.ready(own.name);
      assert.match(await app.toast(), /^“Kilo” sütununda 12,500 değeri 12,5 olarak okundu\. 12500 olarak oku$/);
      await page.locator('.head-cell[data-column="0"] .head-button').click();
      const menu = page.locator('.column-popover');
      await menu.getByText('12,500 değeri 12,5 olarak okundu.').waitFor();
      await menu.getByRole('button', { name: '12500 olarak oku' }).click();
      await menu.getByText('12,500 değeri 12500 olarak okundu.').waitFor();
      await menu.getByText('21.250').waitFor();
      await menu.getByRole('button', { name: '12,5 olarak oku' }).click();
      await menu.getByText('21,25').waitFor();
      const clear = file('fiyat.csv', 'Kilo;Fiyat\n12,500;45,50\n8,750;12,90');
      await page.keyboard.press('Escape');
      await app.open(clear);
      await app.press('Dosyayı aç');
      await app.ready(clear.name);
      await page.locator('.head-cell[data-column="0"] .head-button').click();
      await menu.waitFor();
      assert.equal(await menu.getByRole('button', { name: /olarak oku/ }).count(), 0);
    }));

  it('okunamayan içerik yerine dosya bilgileri sunulur', () =>
    run(async (app, page) => {
      for (const own of [
        file('tarama.pdf', pdf('')),
        file('bozuk.xlsx', Buffer.from('PK\x03\x04invalid')),
        file('bozuk.json', '[{"a":'),
        file('veri.xml', '<?xml version="1.0"?><!DOCTYPE root><root><child>value</child></root>'),
        file('boş', ''),
      ]) {
        await app.open(own);
        await app.field('Tabloda göster').waitFor();
        assert.equal(await app.field('Tabloda göster').inputValue(), 'inventory', own.name);
        assert.ok((await app.dialog.locator('.issue').innerText()).length > 20, own.name);
        await app.press('Tabloyu aç');
        await app.ready(own.name);
        const [heads, row] = await app.csv();
        assert.deepEqual(heads, ['Dosya adı', 'Uzantı', 'Tür', 'Boyut', 'Değiştirilme (UTC)']);
        assert.equal(row[0], own.name);
        assert.equal(row[3], `${String(own.buffer.length / 1000).replace('.', ',')} KB`);
      }
    }));

  it('ikili dosya baytları, özgün kopyası ve resim önizlemesi', () =>
    run(async (app, page) => {
      const binary = file('rastgele.Ω', Buffer.from(Array.from({ length: 601 }, (_, i) => i % 256)), 'text/html');
      await app.open(binary);
      await page.locator('.peek pre').waitFor();
      assert.match(await page.locator('.peek pre').innerText(), /^0000 {2}00 01 02 03/);
      const copy = await app.download(() => app.dialog.getByRole('button', { name: 'Özgün dosyayı indir' }).click());
      assert.ok(copy.bytes.equals(binary.buffer));
      assert.equal(copy.name, binary.name);
      await app.field('Tabloda göster').selectOption('hex');
      await app.press('Tabloyu aç');
      await app.ready(binary.name);
      const raw = await app.csv();
      assert.deepEqual(raw[0], ['Konum', 'Baytlar (HEX)']);
      assert.deepEqual(raw.slice(1).map((row) => Number(row[0])), [0, 128, 256, 384, 512]);
      assert.ok(Buffer.concat(raw.slice(1).map((row) => Buffer.from(row[1].slice(2), 'hex'))).equals(binary.buffer));
      await app.open(file('foto.unknown', image));
      await page.waitForFunction(() => document.querySelector('.peek img')?.naturalWidth === 1);
      await page.keyboard.press('Escape');
      await app.ready(binary.name);
    }));

  it('eski Türkçe kodlama kendiliğinden tanınır, elle de seçilebilir', () =>
    run(async (app) => {
      await app.opens(file('eski.txt', Buffer.from([0xdd, 0xfe, 0xfd, 0xf0, 0xfd])), [['İşığı']]);
      await app.fileMenu('Başka biçimde oku');
      assert.equal(await app.field('Karakter kodlaması').inputValue(), 'windows-1254');
      await app.field('Karakter kodlaması').selectOption('windows-1252');
      await app.press('Tabloyu aç');
      await app.ready('eski.txt');
      assert.deepEqual(await app.csv(), [['Ýþýðý']]);
    }));

  it('yapıştırılan metin ve dosya, bırakılan dosya', () =>
    run(async (app, page) => {
      const send = (type, data) =>
        page.evaluate(
          ([type, data]) => {
            const box = new DataTransfer();
            if (data.text) box.setData('text/plain', data.text);
            else box.items.add(new File([new Uint8Array(data.bytes)], data.name));
            const event = new Event(type, { bubbles: true, cancelable: true });
            Object.defineProperty(event, type === 'paste' ? 'clipboardData' : 'dataTransfer', { value: box });
            document.body.dispatchEvent(event);
            return event.defaultPrevented;
          },
          [type, data],
        );
      assert.ok(await send('paste', { text: 'A\tB\n1\t=2' }));
      assert.equal(await app.field('Tablo metni').inputValue(), 'A\tB\n1\t=2');
      await app.press('Tabloyu aç');
      await app.ready('veri.csv');
      assert.deepEqual(await app.csv(), [
        ['A', 'B'],
        ['1', "'=2"],
      ]);
      for (const type of ['paste', 'drop']) {
        await send(type, { name: type + '.other', bytes: [0, 1, 2] });
        await app.field('Tabloda göster').waitFor();
        await app.press('Tabloyu aç');
        await app.ready(type + '.other');
        assert.equal((await app.csv())[1][3], '0,003 KB');
      }
      await send('dragover', { name: 'a.csv', bytes: [65] });
      assert.ok(await page.locator('#drop').isVisible());
      await send('drop', { name: 'bırakılan.csv', bytes: [...Buffer.from('A,B\n1,2')] });
      await app.ready('bırakılan.csv');
      assert.ok(await page.locator('#drop').isHidden());
      // Into a text field the paste goes as usual.
      await page.focus('#export input');
      assert.equal(
        await page.evaluate(() => {
          const event = new Event('paste', { bubbles: true, cancelable: true });
          Object.defineProperty(event, 'clipboardData', { value: { getData: () => 'x', files: [] } });
          document.querySelector('#export input').dispatchEvent(event);
          return event.defaultPrevented;
        }),
        false,
      );
    }));

  it('JSON sayıları olduğu gibi kalır, dosya ikinci kez açılınca da', () =>
    run(async (app, page) => {
      const asJson = async () => JSON.parse((await app.download(() => app.command('json olarak indir'))).bytes.toString('utf8'));
      const own = file('oran.json', '[{"x":1.125},{"x":2000.5}]');
      for (let i = 0; i < 2; i++) {
        // The second table has the name of the first one, so the rows of the first one have to be gone.
        const earlier = await page.$('.grid-row');
        await app.open(own);
        await page.waitForFunction((row) => !row.isConnected, earlier);
        await app.ready(own.name);
        assert.deepEqual(await asJson(), [{ x: 1.125 }, { x: 2000.5 }]);
      }
    }));

  it('ilk satırda kişisel veri varsa başlık sayılmaz, istenirse sayılır', () =>
    run(async (app, page) => {
      await app.open(file('kisiler.csv', 'Ada,ada@example.com\nEce,ece@example.com'));
      await app.ready('kisiler.csv');
      assert.match(await app.toast(), /İlk satırda kişisel veri var, başlık sayılmadı\./);
      assert.equal(await app.status(), '2 hücre maskelenmemiş');
      await page.locator('.toast').getByRole('button', { name: 'İlk satırı başlık yap' }).click();
      await page.waitForFunction(() => /ada@example\.com/.test(document.querySelector('.grid-head, [role=columnheader]')?.parentElement.textContent));
    }));

  const titled = 'MİSAFİR LİSTESİ;;\n;;\nAd Soyad;Pasaport No;Doğum Tarihi\nAli Kaya;U1234567;01.02.1980\nCan Taş;S7654321;11.12.1991\n';
  it('başlığın üstündeki satırlar tabloya alınmaz, söylenir ve belgede yazar', () =>
    run(async (app, page) => {
      await app.open(file('misafir.csv', titled));
      await app.ready('misafir.csv');
      assert.deepEqual(await app.heads(), ['Ad Soyad', 'Pasaport No', 'Doğum Tarihi']);
      assert.equal(await app.status(), '6 hücre maskelenmemiş');
      assert.equal(await app.toast(), 'Başlığın üstündeki satır tabloya alınmadı. Olduğu gibi aç');
      await app.command('tümünü maskele');
      const { bytes } = await app.download(() => page.getByRole('button', { name: 'İndir', exact: true }).click());
      assert.match(bytes.toString('utf8'), /^\ufeffAd Soyad;Pasaport No;Doğum Tarihi\r\n/);
      const paper = await app.download(() => page.locator('#status').getByRole('button', { name: 'Mühür belgesi' }).click());
      assert.match(paper.bytes.toString('utf8'), /<li>Başlığın üstündeki satır alınmadı<\/li><li>6 hücre maskelendi<\/li>/);
      assert.doesNotMatch(paper.bytes.toString('utf8'), /MİSAFİR LİSTESİ/);
      await page.click('#history');
      assert.match(await page.locator('[data-panel=history]').innerText(), /Başlığın üstündeki satırlar\s+MİSAFİR LİSTESİ\s+Tabloya alınmadı\./);
    }));

  it('başlık satırı komutla, satır menüsünden ve açarken seçilebilir', () =>
    run(async (app, page) => {
      const names = ['Ad Soyad', 'Pasaport No', 'Doğum Tarihi'];
      const heads = (...expected) => page.waitForFunction((own) => [...document.querySelectorAll('.head-name')].map((head) => head.innerText).join() === own, expected.join());
      await app.open(file('misafir.csv', titled));
      await app.ready('misafir.csv');
      await page.locator('.toast').getByRole('button', { name: 'Olduğu gibi aç' }).click();
      await heads('MİSAFİR LİSTESİ', 'Sütun 2', 'Sütun 3');
      // What the headings further down say about the columns still counts.
      assert.match(await app.status(), /^[67] hücre maskelenmemiş$/);
      await app.command('2. satırı başlık yap');
      await heads(...names);
      assert.equal(await app.status(), '6 hücre maskelenmemiş');
      await app.command('tarihe göre sırala');
      await page.locator('.grid-row .cell[data-place="0"]').first().click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Bu satırı başlık yap' }).click();
      assert.match(await app.dialog.innerText(), /Dosyayı yeniden oku\s+Tablodaki değişiklikler silinecek\./);
      await app.press('Vazgeç');
      await heads(...names);
      await app.fileMenu('Başka biçimde oku');
      await app.field('Başlık satırı').selectOption('1');
      await app.press('Tabloyu aç');
      await heads('MİSAFİR LİSTESİ', 'Sütun 2', 'Sütun 3');
    }));

  it('değiştirilmiş tablo sorulmadan yerini bırakmaz', () =>
    run(async (app, page) => {
      await app.command('notlar sütununu gizle');
      await app.open(file('yeni.csv', 'a,b\n1,2'));
      await app.dialog.waitFor();
      assert.match(await app.dialog.innerText(), /Dosyayı aç[\s\S]*yeni\.csv açık tablonun yerini alacak/);
      await app.press('Vazgeç');
      await app.ready('trafik-raporu.csv');
      assert.equal((await app.heads()).length, 4);
      await app.open(file('yeni.csv', 'a,b\n1,2'));
      await app.press('Dosyayı aç');
      await app.ready('yeni.csv');
      assert.deepEqual(await app.heads(), ['a', 'b']);
    }));
});

describe('paneller', { concurrency: 3 }, () => {
  const focused = (page) => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent.trim());

  it('yanıt tablo olarak açılınca sayılar sayı kalır', () =>
    run(async (app, page) => {
      await app.open(file('satis.json', '[{"Şehir":"Van","Tutar":1.125},{"Şehir":"Van","Tutar":2},{"Şehir":"Bursa","Tutar":1000.5}]'));
      await app.ready('satis.json');
      await app.command('şehre göre toplam tutar');
      const panel = page.locator('.panel');
      assert.match(await panel.innerText(), /Şehir sütununa göre Tutar toplamı/);
      assert.equal(await focused(page).then((own) => own !== 'body'), true);
      await panel.getByRole('button', { name: 'Tablo olarak aç' }).click();
      await page.waitForFunction(() => document.querySelector('#file-name').textContent.trim() !== 'satis.json');
      const { bytes } = await app.download(() => app.command('json olarak indir'));
      const rows = JSON.parse(bytes.toString('utf8'));
      assert.deepEqual(rows.map((row) => Object.values(row).slice(0, 2)), [['Bursa', 1000.5], ['Van', 3.125]]);
    }));

  it('veri kontrolü odağı korur ve açık bırakılanı geri aldırır', () =>
    run(async (app, page) => {
      await app.command('telefonlara dokunma');
      await page.click('#audit');
      const panel = page.locator('.panel');
      assert.match(await panel.innerText(), /1 hücre maskelenmemiş\.[\s\S]*Açık bırakıldı\./);
      await panel.getByRole('button', { name: /telefon.*yeniden uyar/i }).click();
      await page.waitForFunction(() => /2 hücre maskelenmemiş/.test(document.querySelector('.panel').textContent));
      const box = panel.getByLabel(/E-posta.*: maskele/);
      await box.focus();
      await page.keyboard.press('Space');
      await page.waitForFunction(() => /1 hücre maskelenmemiş/.test(document.querySelector('.panel').textContent));
      assert.match(await focused(page), /E-posta.*: maskele/);
      await panel.getByRole('button', { name: 'Tümünü maskele' }).focus();
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => /Maskelenmemiş hücre yok\./.test(document.querySelector('.panel').textContent));
      assert.equal(await page.evaluate(() => !!document.activeElement.closest('.panel')), true);
    }));

  it('tablo silinirken kayıtlı tarifler de silinebilir', () =>
    run(async (app, page) => {
      await app.command('notlar sütununu gizle');
      await app.command('tarif olarak kaydet: Kısa');
      const name = app.dialog.getByRole('button', { name: 'Kaydet', exact: true });
      if (await name.isVisible()) await name.click();
      const saved = () => page.evaluate(() => JSON.stringify({ ...localStorage }).includes('Kısa'));
      await page.waitForFunction(() => JSON.stringify({ ...localStorage }).includes('Kısa'));
      await page.waitForFunction(() => !document.querySelector('dialog[open]'));
      await page.click('#privacy');
      await page.getByRole('button', { name: 'Tabloyu bellekten sil' }).click();
      await app.dialog.getByText('Kayıtlı tarifleri de sil').click();
      await app.press('Sil');
      assert.match(await app.toast(), /Tablo ve kayıtlı tarifler silindi/);
      assert.equal(await saved(), false);
    }));
});
