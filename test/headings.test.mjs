import test from 'node:test';
import assert from 'node:assert/strict';
import { NAME } from '../app/engine/detect.js';
import { fromHeadings } from '../app/engine/headings.js';
import { openTable } from '../app/engine/table.js';
import { sniff } from '../app/engine/files.js';
import { prepare } from '../app/readers/host.js';
import { SAMPLE } from '../app/ui/sample.js';

const file = (text, name = 'liste.csv') => new File([text], name);
const read = async (text, options, delimiter = 'auto') => {
  const found = await fromHeadings(file(text), delimiter, options);
  return found && { ...found, text: await found.file.text() };
};
const firstLine = (text) => text.split(/\r?\n/)[0];

test('başlığın üstündeki satırlar bulunur ve başlık yerine geçmez', async () => {
  const cases = [
    ['Aylık Satış Raporu\r\n\r\nŞube;Ay;Tutar\r\nMerkez;Ocak;1.250,50\r\n', 2, 'Şube;Ay;Tutar'],
    ['Kasım 2026, Satış Raporu\nŞube;Ay;Tutar\nMerkez;Ocak;1.250,50\n', 1, 'Şube;Ay;Tutar'],
    ['MİSAFİR LİSTESİ;;\n;;\nAd Soyad;Pasaport No;Doğum Tarihi\nAli Kaya;U1234567;01.02.1980\n', 2, 'Ad Soyad;Pasaport No;Doğum Tarihi'],
    ['Satışlar;\nÜrün;Fiyat\nMasa;1250,50\n', 1, 'Ürün;Fiyat'],
    ['Rehber;\nAd;Şehir\nAli;Van\nVeli;Muş\n', 1, 'Ad;Şehir'],
    ['HESAP ÖZETİ;;;\nMüşteri:;ALİ VELİ;;\nTarih Aralığı;01.11.2026 - 30.11.2026;;\n;;;\nTarih;Fiş No;Açıklama;Tutar\n03.11.2026;123;HAVALE;-1.250,00\n', 4, 'Tarih;Fiş No;Açıklama;Tutar'],
    ['Hesap No;12345678;\nDönem;Kasım 2026;\nTarih;Açıklama;Tutar\n03.11.2026;HAVALE;-1.250,00\n', 2, 'Tarih;Açıklama;Tutar'],
    ['Nüfus;;;\nİl;2023;2024;2025\nVan;1100000;1120000;1130000\n', 1, 'İl;2023;2024;2025'],
    ['Ciro;;;\nŞube;Ocak;Şubat;Mart\nVan;1100,50;1120,00;1130,00\n', 1, 'Şube;Ocak;Şubat;Mart'],
    ['Puantaj;;;;;\nPersonel;1;2;3;4;5\nAli Kaya;X;X;İ;X;X\nCan Taş;X;X;X;X;X\n', 1, 'Personel;1;2;3;4;5'],
    ['sep=;\r\nRapor;;\r\nAd;Tel;Şehir\r\nAli;0532 111 22 33;Van\r\n', 1, 'Ad;Tel;Şehir'],
    ['\ufeff"Rapor\nKasım; Aralık";;\r\nAd;Tel;Şehir\r\nAli;0532 111 22 33;Van\r\n', 1, 'Ad;Tel;Şehir'],
    ['Quarterly report,,\nRegion,Rep,Amount\nEast,Bob,120.50\n', 1, 'Region,Rep,Amount'],
    [';;\n;;\nAd;Tel;Şehir\nAli;0532 111 22 33;Van\n', 2, 'Ad;Tel;Şehir'],
  ];
  for (const [text, count, heading] of cases) {
    const found = await read(text);
    assert.equal(found?.count, count, text);
    assert.equal(firstLine(found.text), heading);
    assert.equal(found.isEven, true, text);
  }
  assert.deepEqual((await read(cases[5][0])).lines, [['HESAP ÖZETİ'], ['Müşteri:', 'ALİ VELİ'], ['Tarih Aralığı', '01.11.2026 - 30.11.2026']]);
});

test('ilk satırı başlık olan ya da başlığı belli olmayan tabloya dokunulmaz', async () => {
  const cases = [
    SAMPLE.map((row) => row.map((value) => `"${value}"`).join(';')).join('\n'),
    'Şube;Ay;Tutar\nMerkez;Ocak;1.250,50\n',
    ';Ay;Tutar\nMerkez;Ocak;1.250,50\n',
    'Ad;;;;\nAli;İstanbul;Mühendis;Evli;Erkek\nVeli;Van;Doktor;Bekâr;Erkek\n',
    'Kişi;İletişim;\nAli;yok;Van\nVeli;0532 111 22 33;Muş\nCan;0533 111 22 33;Muş\n',
    'Ad;Telefon;;TC\nAli;yok;yok;yok\nVeli;0532 111 22 33;5;10000000146\n',
    'Ali Yılmaz;0532 111 22 33;Van\nVeli Taş;0533 111 22 33;Muş\n',
    'Personel Listesi;;\n;;\nAli Yılmaz;0532 111 22 33;Van\nVeli Taş;0533 111 22 33;Muş\n',
    'Telefon Listesi\n0532 111 22 33\n0533 111 22 33\n',
    'Ad;Not;Telefon;Adres;Şehir\nAli;;;;\nVeli;;;;\nCan;Aranacak;;;\n',
    'Ürün;Fiyat;Stok\n(ad);(TL);(adet)\nMasa;1250,50;5\n',
    'Ad;Tutar;Şehir\nOcak;;\nAli;5;Van\nŞubat;;\nVeli;6;Muş\n',
    'Ad;Tel;Şehir\n',
    'Rapor\n',
    'Merhaba, nasılsın\nBugün hava güzel\nGörüşürüz, sevgiler\n',
  ];
  for (const text of cases) assert.equal(await read(text), null, text);
  assert.equal(await read('Rapor;;\nAd;Tel;Şehir\nAli;5;Van\n', {}, 'lines'), null);
});

test('iki satıra bölünmüş başlık tek satırda birleşir', async () => {
  const found = await read('Rapor;;;;\nŞube;Ocak;;Şubat;\n;Adet;Tutar;Adet;Tutar\nVan;5;10,50;6;12,50\nMuş;7;9,50;8;11,50\n');
  assert.equal(found.joined, true);
  assert.deepEqual(found.lines, [['Rapor']]);
  assert.equal(found.text, '"Şube";"Ocak Adet";"Ocak Tutar";"Şubat Adet";"Şubat Tutar"\r\nVan;5;10,50;6;12,50\nMuş;7;9,50;8;11,50\n');
});

test('başlık satırı seçilebilir, üstte kalanlar istenirse tabloya girer', async () => {
  const text = 'Aylık Satış, Raporu\r\n\r\nAd Soyad;Pasaport No;Tutar\r\nAli Kaya;U1234567;1.250,50\r\nCan Taş;U1234568;980,00\r\n';
  const whole = await read(text, { heading: 0 });
  assert.equal(whole.count, 0);
  const table = await openTable({ file: whole.file, delimiter: whole.delimiter, given: whole.context });
  assert.equal(table.length, 5);
  assert.equal(table.width, 3);
  assert.equal(table.context.get(0) & NAME, NAME);
  // The passport is found although its heading stands in the middle of the table.
  assert.ok(table.pendingCount >= 4);
  const later = await read(text, { heading: 3 });
  assert.equal(firstLine(later.text), 'Ali Kaya;U1234567;1.250,50');
  assert.equal(later.count, 3);
  await assert.rejects(read(text, { heading: 40 }), /Bu satır başlık yapılamıyor/);
});

test('hatalı satır, dosyadaki gerçek numarasıyla söylenir', async () => {
  const text = 'Üye listesi\n\nAd Soyad;Pasaport No;Aidat\nAli Kaya;U1234567;100\nCan Taş;U1234568;120;5\n';
  const found = await read(text);
  await assert.rejects(openTable({ file: found.file, delimiter: found.delimiter, above: found.count }), /^RaggedError: 5\. satırda 4 sütun var/);
});

test('ilk satırı ayırıcısız metin dosyası, altında tablo varsa tablo olarak açılır', async () => {
  const table = await prepare(file('Üye listesi\n\nAd Soyad;Pasaport No;Aidat\nAli Kaya;U1234567;100\n', 'uye.txt'));
  assert.deepEqual([table.info.kind, table.delimiter], ['table', 'auto']);
  const letter = await prepare(file('Merhaba\nNasılsın, iyi misin\nBen de iyiyim, sağ ol\n', 'mektup.txt'));
  assert.deepEqual([letter.info.kind, letter.delimiter], ['lines', 'lines']);
  assert.equal((await sniff(file('a\nb;c\n', 'x.md'))).isUnsure, false);
});
