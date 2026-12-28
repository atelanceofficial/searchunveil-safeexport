import test from 'node:test';
import assert from 'node:assert/strict';
import { ALL } from '../app/engine/detect.js';
import { ALIAS, FULL, HIDDEN } from '../app/engine/mask.js';
import { joinFiles } from '../app/engine/merge.js';
import { answer, profileTable } from '../app/engine/profile.js';
import { openTable, reviseTable } from '../app/engine/table.js';
import { change, csv } from './support/engine.mjs';

const file = (text) => new File([text], 'liste.csv');
/** A name, the file, and the rows that are totals; row 0 is the heading. */
const cases = [
  ['toplam', 'Şube;Adet;Tutar\nKadıköy;10;1.000,00 TL\nBornova;20;2.000,00 TL\nToplam;30;3.000,00 TL\n', [3]],
  ['genel toplam', 'Şube;Adet;Tutar\nKadıköy;10;1.000,00 TL\nBornova;20;2.000,00 TL\nGENEL TOPLAM;30;3.000,00 TL\n', [3]],
  ['boş satırdan sonra', 'Tarih;Hasta;İşlem;Ücret\n01.11.2026;Ali;Dolgu;500 TL\n02.11.2026;Can;Kanal;700 TL\n;;;\n;;TOPLAM;1.200 TL\n', [4]],
  ['şube toplamları', 'Şube;Ürün;Tutar\nKadıköy;Masa;100\nKadıköy;Sandalye;200\nKadıköy Toplam;;300\nBornova;Masa;50\nBornova Toplam;;50\nGenel Toplam;;350\n', [3, 5, 6]],
  ['ikinci sütunda toplam', 'Şube;Ürün;Adet;Tutar\nKadıköy;Masa;2;200\nKadıköy;Sandalye;4;300\nKadıköy;Toplam;6;500\nBornova;Masa;1;100\nBornova;Toplam;1;100\nGenel;Toplam;7;600\n', [3, 5, 6]],
  ['yazısız toplam', 'Tarih;Açıklama;Tutar\n01.11.2026;Kira;5000\n02.11.2026;Elektrik;700\n;;5700\n', [3]],
  ['yazısız, toplamı tutmayan', 'Tarih;Açıklama;Tutar\n01.11.2026;Kira;5000\n02.11.2026;Elektrik;700\n;;900\n', []],
  ['fatura altı', 'Ürün;Adet;Fiyat;Tutar\nMasa;2;100;200\nLamba;1;50;50\nAra Toplam;;;250\nKDV (%20);;;50\nGenel Toplam;;;300\n', [3, 4, 5]],
  ['yalnızca toplamlardan oluşan liste', 'Kalem;;Tutar\nAra Toplam;;1000\nKDV;;200\nGenel Toplam;;1200\n', []],
  ['nakli yekûn', 'Tarih;Açıklama;Tutar\n01.11.2026;Kira;5000\n02.11.2026;Su;100\nNakli Yekün;;5100\n03.11.2026;Gaz;300\nYekün;;5400\n', [3, 5]],
  ['Total adlı istasyon', 'İstasyon;Litre;Tutar\nOpet;10;400\nTotal;20;900\nShell;30;1300\n', []],
  ['en altta Total adlı istasyon', 'İstasyon;Litre;Tutar\nOpet;10;400\nShell;30;1300\nTotal;20;900\n', []],
  ['İngilizce', 'Region,Units,Amount\nEast,10,100.50\nWest,20,200.25\nTotal,30,300.75\n', [3]],
  ['İngilizce ara toplamlar', 'Region,Units,Amount\nEast,10,100.50\nEast Total,10,100.50\nWest,20,200.25\nWest Total,20,200.25\nGrand Total,30,300.75\n', [2, 4, 5]],
  ['durumu ortalama olan ürün', 'Durum;Fiyat\nİyi;500\nOrtalama;300\nKötü;100\n', []],
  ['ortalama satırı', 'Öğrenci;Not 1;Not 2\nAli;50;70\nCan;60;80\nOrtalama;55;75\n', [3]],
  ['boş hücreli ortalama satırı', 'Öğrenci;Sınıf;Not\nAli;A;50\nCan;B;61\nOrtalama;;55,5\n', [3]],
  ['toplam ve ortalama', 'Öğrenci;Sınıf;Not\nAli;A;50\nCan;B;61\nToplam;;111\nOrtalama;;55,5\n', [3, 4]],
  ['gösterge listesi', 'Gösterge;Değer\nCiro;5000\nGider;3000\nToplam Kâr;2000\n', []],
  ['toplamı tutan gösterge', 'Gösterge;Değer\nCiro Van;5000\nCiro Muş;3000\nToplam Ciro;8000\n', [3]],
  ['adında toplam geçen ürün', 'Ürün;Adet;Fiyat\nToplam Kalite Yönetimi;1;50\nMasa;2;500\n', []],
  ['toplam adlı tür', 'Hasar;Adet\nKısmi;5\nToplam;6\nYok;7\n', []],
  ['toplam adlı tür, çok sütunlu', 'Dosya;Hasar;Tutar\nA1;Kısmi;500\nA2;Toplam;900\nA3;Toplam;800\n', []],
  ['altında not olan toplam', 'Ad;Birim;Maaş\nAli;Depo;1000\nCan;Satış;2000\nToplam;;3000\n;;\nHazırlayan: Pelin;;\n', [3]],
  ['sayısı da yazan toplam', 'Ad;Birim;Maaş\nAli;Depo;1000\nCan;Satış;2000\nTOPLAM (2 kişi);;3000\n', [3]],
  ['birimi ayrı sütunda', 'Ad;Birim;Maaş;PB\nAli;Depo;1000;TL\nCan;Satış;2000;TL\nToplam;;3000;TL\n', [3]],
  ['toplamın yanında kişi sayısı', 'Ad;Birim;Maaş\nAli;Depo;1000\nCan;Satış;2000\nToplam;2 personel;3000\n', [3]],
  ['aylar', 'Ay;Ciro\nOcak;100\nŞubat;200\nMart;300\nToplam;600\n', [4]],
  ['çeyrek toplamları', 'Ay;Ciro\nOcak;100\nŞubat;200\nMart;300\n1. Çeyrek Toplamı;600\nNisan;50\nMayıs;60\nHaziran;70\n2. Çeyrek Toplamı;180\nYıllık Toplam;780\n', [4, 8, 9]],
  ['seyrek sayılar', 'A;B;C\n1;;\n2;;\n3;;\n;5;\n', []],
  ['yalnızca sayılar', 'A;B\n1;10\n2;20\n3;30\n', []],
  ['sıra numarası olmayan son satır', 'Sıra;Tutar\n1;100\n2;200\n;300\n', [3]],
  ['iki para birimi', 'Ad;Tutar\nA;100 TL\nB;50 $\nToplam;150\n', [3]],
  ['ortada, toplamı tutmayan', 'Şube;Tutar\nA;100\nToplam;999\nB;50\n', []],
  ['ortada, toplamı tutan', 'Şube;Tutar\nA;100\nB;200\nToplam;300\nC;50\n', [3]],
  ['en altta, toplamı tutmayan', 'Şube;Tutar\nA;100\nB;200\nToplam;999\n', [3]],
  ['formül', 'Şube;Not;Tutar\nA;x;100\nB;y;200\nToplam;;=TOPLA(C2:C3)\n', [3]],
  ['üstünde tek satır olan sayı', 'Şube;Not;Tutar\nA;x;100\n;;100\n', []],
  ['bakiye sütunu', 'Tarih;Açıklama;Tutar;Bakiye\n01.11.2026;Havale;100;100\n02.11.2026;EFT;200;300\n03.11.2026;;50;350\n', []],
];

test('toplam satırları tanınır, onlara benzeyen satırlar veri kalır', async () => {
  for (const [name, text, expected] of cases) {
    const table = await openTable({ file: file(text) });
    assert.deepEqual([...(table.totals ?? [])].sort((a, b) => a - b), expected, name);
    assert.equal(table.totalRows, expected.length, name);
  }
});

const SHOPS = 'Şube;Adet;Tutar\nKadıköy;10;1.000,00 TL\nBornova;20;2.000,00 TL\nGENEL TOPLAM;30;3.000,00 TL\n';
const open = (text = SHOPS) => openTable({ file: file(text) });

test('toplam satırı hesaplara girmez, istenirse girer', async () => {
  const table = await open();
  const ask = async (own, on = table) => (await answer(on, own)).value;
  const sum = await answer(table, { op: 'sum', column: 2 });
  assert.deepEqual([sum.value, sum.rows, sum.totals], [3000, 2, { count: 1, id: 3 }]);
  assert.equal(await ask({ op: 'sum', column: 2, totals: true }), 6000);
  assert.equal(await ask({ op: 'avg', column: 2 }), 1500);
  assert.equal(await ask({ op: 'max', column: 2 }), 2000);
  assert.equal(await ask({ op: 'count', column: null }), 2);
  const groups = await answer(table, { op: 'sum', column: 2, by: 0 });
  assert.deepEqual(groups.groups.map(({ key, value }) => [key, value]), [['Bornova', 2000], ['Kadıköy', 1000]]);
  // A condition that the total does not meet leaves nothing to tell.
  const one = await answer(table, { op: 'sum', column: 2, filters: [{ column: 0, op: 'in', values: ['Kadıköy'] }] });
  assert.deepEqual([one.value, one.totals.count], [1000, 0]);
  const [, , profile] = await profileTable(table);
  assert.deepEqual([profile.sum, profile.max, profile.filled, profile.totals], [3000, 2000, 2, 1]);
});

test('süzgeçte toplam satırı kalmaz, adıyla istenirse kalır, sıralamada altta durur', async () => {
  const table = await open();
  const revise = (options) => reviseTable({ table, options: { ...table.options, ...options } });
  const over = await revise({ filters: [{ column: 2, op: 'gt', value: 1500 }] });
  assert.deepEqual([over.count, over.totalRows], [2, 0]);
  const only = await revise({ filters: [{ column: 0, op: 'in', values: ['Genel toplam'] }] });
  assert.deepEqual([only.count, only.totalRows], [2, 1]);
  assert.equal((await answer(only, { op: 'sum', column: 2 })).value, 3000);
  assert.deepEqual([...(await revise({ sort: { column: 2, descending: true } })).order], [2, 1, 3]);
  assert.deepEqual([...(await revise({ sort: { column: 0, descending: false } })).order], [2, 1, 3]);
});

test('elle yazılan satır toplam olur ya da olmaktan çıkar', async () => {
  const table = await open();
  const edit = (id, value) => reviseTable({ table, changes: [{ id, column: 0, value }] });
  const shop = await edit(3, 'Çankaya');
  assert.equal(shop.totals, undefined);
  assert.equal((await answer(shop, { op: 'sum', column: 2 })).value, 6000);
  assert.deepEqual([...(await edit(2, 'Ara toplam')).totals], [3, 2]);
  const amount = await reviseTable({ table, changes: [{ id: 3, column: 2, value: '5.000,00 TL' }] });
  assert.deepEqual([...amount.totals], [3]);
});

test('birleşen dosyaların her birinin toplamı ayrı ayrı tanınır', async () => {
  const one = file(SHOPS);
  const two = file('Tutar;Şube;Adet\n500,00 TL;Çankaya;5\n700,00 TL;Muş;5\n1.200,00 TL;;\n');
  for (const addSource of [false, true]) {
    const items = [one, two].map((own) => ({ file: own, name: own.name, delimiter: 'auto' }));
    const table = await openTable({ ...joinFiles(items, addSource), addSource });
    assert.deepEqual([...table.totals], [3, 6], String(addSource));
    assert.equal((await answer(table, { op: 'sum', column: 2 })).value, 4200);
  }
});

test('a mask leaves the word that tells a total from an entry', async () => {
  const first = async (table) => (await csv(table)).trim().split('\r\n').slice(1).map((line) => line.split(',')[0]);
  const list = await openTable({ file: new Blob(['Müşteri;Telefon;Tutar\nAyşe Yılmaz;0532 123 45 67;100\nMehmet Demir;;200\nGENEL TOPLAM;;300\n']) });
  assert.deepEqual([[...list.totals], list.pendingCount], [[3], 3]);
  const everyWay = [{ personal: ALL }, { masks: new Map([[0, FULL]]) }];
  for (const options of everyWay) assert.deepEqual(await first(await change(list, options)), [HIDDEN, HIDDEN, 'GENEL TOPLAM']);
  const groups = await openTable({
    file: new Blob(['Müşteri;Tutar\nAyşe Yılmaz;100\nAyşe Yılmaz;200\nAyşe Yılmaz Toplam;300\nMehmet Demir;50\nMehmet Demir Toplamı;50\nGenel Toplam;350\n']),
  });
  assert.deepEqual([...groups.totals], [3, 5, 6]);
  for (const options of everyWay)
    assert.deepEqual(await first(await change(groups, options)), [HIDDEN, HIDDEN, `${HIDDEN} Toplam`, HIDDEN, `${HIDDEN} Toplamı`, 'Genel Toplam']);
  // A stand-in name stays the same in the total of that person.
  const named = await change(groups, { personal: ALL, mode: ALIAS });
  const [one, two, total] = await first(named);
  assert.deepEqual([one, total], [two, `${two} Toplam`]);
  assert.equal((await openTable({ file: new Blob([await csv(named)]) })).pendingCount, 0);
  // Where nothing is added up, the words are values like the others.
  const firms = await openTable({ file: new Blob(['Müşteri;Tutar\nTotal;100\nAyşe Yılmaz;200\nShell;50\n']) });
  assert.deepEqual(await first(await change(firms, { personal: ALL })), [HIDDEN, HIDDEN, HIDDEN]);
  const kinds = await openTable({ file: new Blob(['Tür;Değer\nTotal;180\nHDL;50\nToplam;200\nLDL;90\n']) });
  assert.deepEqual(await first(await change(kinds, { masks: new Map([[0, FULL]]) })), Array(4).fill(HIDDEN));
});
