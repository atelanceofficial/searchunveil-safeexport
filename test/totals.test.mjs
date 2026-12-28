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
  ['sıra, boş hücre', 'Sıra;Sınav1;Sınav2;Sınav3\n1;80;70;60\n2;50;60;70\n3;90;;80\n4;60;55;45\n5;77;66;88\n', []],
  ['okul no', 'Okul No;1. Yazılı;2. Yazılı;Sözlü\n101;80;70;60\n102;50;60;70\n203;90;;80\n104;60;55;45\n', []],
  ['anket', 'Katılımcı;S1;S2;S3;S4\n1;2;4;5;3\n2;1;3;4;2\n3;3;;5;4\n4;5;4;4;5\n5;2;1;3;3\n', []],
  ['anket, numarasız', 'S1;S2;S3;S4\n2;4;5;3\n1;3;4;2\n3;;5;4\n5;4;4;5\n2;1;3;3\n5;5;5;5\n', []],
  ['anket, büyük no', 'Katılımcı No;Soru 1;Soru 2;Soru 3\n1001;2;4;5\n1002;1;3;4\n1003;3;;5\n1004;5;4;4\n1005;2;1;3\n', []],
  ['oy', 'Sandık;Kayıtlı;Oy;Geçersiz\n1;300;250;5\n2;310;260;\n3;290;200;4\n4;300;220;\n', []],
  ['sayım', 'Raf;Adet;Fire\n10;5;1\n20;5;2\n30;10;\n40;6;1\n', []],
  ['yıl', 'Yıl;Adet;İade\n2024;5;1\n2025;5;2\n2026;10;\n', []],
  ['ay no', 'Ay;Gelir;Gider\n1;100;50\n2;100;40\n3;200;\n4;50;40\n', []],
  ['hafta', 'Hafta;Ziyaret;Satış;İade\n1;120;12;1\n2;130;15;2\n3;90;9;\n4;140;16;1\n5;150;20;3\n', []],
  ['hafta, tutan', 'Hafta;Satış;İade;Not\n1;40;4;\n2;50;5;\n3;90;9;\n4;60;6;\n', []],
  ['sınıf', 'Sınıf;Şube No;Mevcut;Devamsız\n5;1;30;2\n5;2;28;1\n6;1;31;\n6;2;29;3\n', []],
  ['barkod', 'Barkod;Adet;Raf;Min\n8690000000011;5;1;2\n8690000000028;3;2;2\n8690000000035;8;3;\n8690000000042;4;4;2\n', []],
  ['sıra ile isimli', 'Sıra;Ad;Not1;Not2\n1;Ece;5;4\n2;Can;3;4\n3;Ali;8;\n', []],
  ['deney', 'No;P1;P2;P3\n11;2;3;4\n12;1;2;2\n13;4;4;4\n14;3;3;3\n15;10;;5\n16;2;2;2\n17;1;1;1\n', []],
  ['sayı tablosu, yazısız toplam', 'Ay;Gelir;Gider\n1;100;50\n2;150;40\n3;200;70\n;450;160\n', [4]],
  ['yıl ve ay, yıl toplamı', 'Yıl;Ay;Tutar\n2025;1;100\n2025;2;250\n2025;;350\n2026;1;400\n2026;2;125\n2026;;525\n', [3, 6]],
  ['mağaza ve ay, mağaza toplamı', 'Mağaza No;Ay;Tutar\n12;1;100\n12;2;250\n12;;350\n14;1;400\n14;2;125\n14;;525\n;;875\n', [3, 6, 7]],
  ['ara toplamdan sonra gider', 'Gider;Tutar;Not\nKira;1000;\nPersonel;5000;\nAra Toplam;6000;\nVergi;300;\nYakıt;200;\nGenel Toplam;6500;\n', [3, 6]],
  ['ara toplamdan sonra tek gider', 'Gider;Tutar;Not\nKira;1000;\nPersonel;5200;\nAra Toplam;6200;\nVergi ödemesi;300;\nGenel Toplam;6500;\n', [3, 5]],
  ['ara toplamdan sonra tek vergi', 'Gider;Tutar;Not\nKira;1000;\nPersonel;5200;\nAra Toplam;6200;\nDamga Vergisi;300;\nGenel Toplam;6500;\n', [3, 5]],
  ['bütçe', 'Kalem;Ocak;Şubat;Açıklama\nMaaş;100;110;\nKira;50;50;\nToplam;150;160;\nİndirim Kampanyası;20;30;\nVergi ve Harç;10;10;\nReklam;5;5;\nToplam;35;45;\n', [3, 7]],
  ['hesap', 'Masraf;Tutar;Tarih\nMutfak;500;01.02.2026\nAra Toplam;500;\nBakiye farkı;40;\nİndirim;-10;\nVergi;60;\nToplam;590;\n', [2, 6]],
  ['e-fatura', 'Mal Hizmet;Miktar;Birim Fiyat;Tutar\nMasa;2;100;200\nLamba;1;50;50\nMal Hizmet Toplam Tutarı;;;250\nToplam İskonto;;;0\nHesaplanan KDV(%20);;;50\nVergiler Dahil Toplam Tutar;;;300\nÖdenecek Tutar;;;300\n', [3, 4, 5, 6, 7]],
  ['iki sütunlu fatura', 'Mal Hizmet;Tutar\nMasa;200\nLamba;50\nMal Hizmet Toplam Tutarı;250\nToplam İskonto;10\nHesaplanan KDV(%20);48\nVergiler Dahil Toplam Tutar;288\nÖdenecek Tutar;288\n', [3, 4, 5, 6, 7]],
  ['matrah', 'Ürün;Adet;Tutar\nMasa;2;200\nLamba;1;50\nMatrah;;250\nKDV;;50\nToplam;;300\n', [3, 4, 5]],
  ['boşluksuz fatura altı', 'Kalem;Tutar\nMasa;100\nLamba;50\nAra Toplam;150\nKDV;30\nGenel Toplam;180\n', [3, 4, 5]],
  ['alt alta iki fatura', 'Kalem;Tutar\nMasa;100\nLamba;50\nAra Toplam;150\nKDV;30\nToplam;180\nSilgi;20\nDefter;40\nAra Toplam;60\nKDV;12\nToplam;72\n', [3, 4, 5, 8, 9, 10]],
  ['altında hazırlayan', 'Kalem;Tutar\nMasa;100\nLamba;50\nAra Toplam;150\nKDV;30\nGenel Toplam;180\nHazırlayan: Pelin;\n', [3, 4, 5]],
  ['ödeme özeti', 'Kalem;Tutar;Not\nTaksit 1;3000;\nTaksit 2;2000;\nToplam;5000;\nÖdenen;3800;\nKalan;1200;\n', [3, 4, 5]],
  ['devir', 'Açıklama;Tutar\nKira;5000\nSu;100\nSayfa Toplamı;5100\nDevir;5100\nGaz;300\nGenel Toplam;5400\n', [3, 4, 6]],
  ['hasar, toplam türü', 'Dosya No;Hasar;Tutar;Not\n101;Kısmi;500;\n102;Toplam;900;\n103;Kısmi;800;\n', []],
  ['hasar, en altta', 'Dosya No;Hasar;Tutar;Not\n101;Kısmi;500;\n103;Kısmi;800;\n102;Toplam;900;\n', []],
  ['anket, ortalama yanıtı', 'Kişi No;Memnuniyet;Puan;Yorum\n1;İyi;5;güzel\n2;Kötü;1;pahalı\n3;Ortalama;3;\n', []],
  ['derece ortalama', 'Öğrenci No;Puan;Derece;Not\n101;50;Zayıf;\n102;60;Ortalama;\n', []],
  ['numaralı toplam', 'Sıra;Ürün;Adet;Tutar\n1;Masa;2;200\n2;Lamba;1;50\n3;Koltuk;1;500\n4;Toplam;4;750\n', [4]],
  ['adet önde', 'Adet;Ürün;Tutar\n2;Masa;200\n1;Lamba;50\n3;Toplam;250\n', [3]],
  ['en üstte', 'Şube;Tutar\nToplam;300\nVan;100\nMuş;200\n', [1]],
  ['en üstte, boş hücreli', 'Şube;Adet;Tutar;Not\nToplam;3;300;\nVan;1;100;\nMuş;2;200;\n', [1]],
  ['en üstte, tutmayan', 'Tür;Adet\nToplam;6\nKısmi;5\nYok;7\n', []],
  ['en üstte ortalama', 'Öğrenci;Not 1;Not 2\nOrtalama;55;75\nAli;50;70\nCan;60;80\n', [1]],
  ['en üstte hem de altta', 'Şube;Tutar\nToplam;300\nVan;100\nMuş;200\nToplam;300\n', [1, 4]],
  ['üç katlı', 'Kalem;Tutar\na1;10\na2;25\nMasa Toplam;35\na3;40\na4;55\nSandalye Toplam;95\nVan Toplam;130\nb1;60\nb2;75\nMasa Toplam;135\nb3;80\nb4;95\nSandalye Toplam;175\nMuş Toplam;310\nGenel Toplam;440\n', [3, 6, 7, 10, 13, 14, 15]],
  ['yuvarlama farkı', 'Ay;Kur Farkı\nOcak;33,33\nŞubat;33,33\nMart;33,33\nNisan;12\nToplam Fark;112\n', [5]],
  ['ortada Ara Toplam, tutmayan', 'Şube;Tutar\nA;100\nAra Toplam;999\nB;50\n', [2]],
  ['yuvarlak ortalama', 'Öğrenci;Not\nAli;50\nCan;61\nEce;70\nOrtalama;60,3\nEfe;40\n', [4]],
  ['defter toplamı', 'Tarih;Açıklama;Borç;Alacak;Bakiye\n01.11.2026;Kira;500;0;-500\n02.11.2026;Satış;0;2000;1500\n30.11.2026;Toplam;500;2000;1500\n', [3]],
  ['banka', 'Tarih;Açıklama;Borç;Alacak;Bakiye\n;Devreden Bakiye;;;1.000,00\n01.11.2026;Kira;500,00;;500,00\n02.11.2026;Maaş;;2.000,00;2.500,00\n;TOPLAM;500,00;2.000,00;\n;Devir;;;2.500,00\n', [4, 5]],
  ['Toplam adlı firma', 'Firma;Tutar\nToplam Enerji;300\nVan Gıda;150\nMuş Un;75\n', []],
  ['ortada Toplam adlı firma', 'Firma;Tutar;Adet\nVan Gıda;150;1\nMuş Un;75;1\nToplam Enerji;300;2\nBitlis Tütün;40;3\n', []],
  ['yalnız firmalar', 'Firma;Tutar\nToplam Enerji;300\nToplam Lojistik;200\n', []],
  ['ortalama satırları', 'Şube;Not\nVan;50\nMuş;60\nOrtalama;55\nBitlis;80\n', [3]],
  ['kısaltma tutmuyor', 'Oyuncak;Adet;Tutar\nTop;5;100\nBebek;2;300\nAraba;1;250\n', []],
  ['aynı firmanın art arda iki satırı', 'Firma;Tutar\nVan Gıda;150\nToplam Enerji;300\nToplam Enerji;200\nMuş Un;75\n', []],
  ['yuvarlanmış yüzdeler', 'Yanıt;Pay\nEvet;33,3\nHayır;33,3\nKararsız;33,3\nToplam;100\nKadın;33\nErkek;33\nBelirtmedi;33\nToplam;100\nVan;20\nMuş;80\nToplam;100\n', [4, 8, 11]],
  ['tek satırlık grubun toplamı', 'Şube;Ürün;Adet;Tutar\nKadıköy;Masa;2;200\nKadıköy;Toplam;2;200\nBornova;Masa;1;100\nBornova;Lamba;1;50\nBornova;Toplam;2;150\n', [2, 5]],
  ['tutarı üstündekiyle aynı hasar', 'Dosya;Hasar;Tutar\nA1;Kısmi;500\nA2;Toplam;500\nA3;Kısmi;100\n', []],
  ['ara toplamın altında başlayan grup', 'Gider;Tutar\nKira;1000\nSu;200\nAra Toplam;1200\nStopaj;300\nİndirim;40\nStopaj;60\nToplam;400\nMaaş;500\nYakıt;80\nToplam;580\nGenel Toplam;2180\n', [3, 7, 10, 11]],
];

test('toplam satırları tanınır, onlara benzeyen satırlar veri kalır', async () => {
  for (const [name, text, expected] of cases) {
    const table = await openTable({ file: file(text) });
    assert.deepEqual([...(table.totals ?? [])].sort((a, b) => a - b), expected, name);
    assert.equal(table.totalRows, expected.length, name);
  }
});

test('toplam sözcüğü nasıl yazılırsa yazılsın tanınır, altta da üstte de', async () => {
  const spellings =
    'TOPLAM:|T O P L A M|G E N E L  T O P L A M|G.TOPLAM|GENEL TOPLAM (KDV DAHİL)|KDV DAHİL TOPLAM|TOPLAMLAR|Yekûn|TOPLAM TUTAR|Toplam Tutar:|Sum|Total:|TOPL.|GENEL TOP.|Topl|İcmal|İCMAL|Σ|Toplam =|*** TOPLAM ***|TOPLAM TL|Toplam (KDV Hariç)|Sayfa Toplamı|Dönem Toplamı|Gün Sonu Toplamı|ŞUBE TOPLAMI|ARATOPLAM|GenelToplam|Toplam 3 kalem';
  const rows = 'Masa;2;200\nLamba;1;50\nKoltuk;1;500\n';
  for (const word of spellings.split('|'))
    for (const [text, id] of [
      [`${rows}${word};4;750\n`, 4],
      [`${rows}${word};;750\n`, 4],
      [`${word};4;750\n${rows}`, 1],
    ])
      assert.deepEqual([...((await openTable({ file: file(`Ürün;Adet;Tutar\n${text}`) })).totals ?? [])], [id], `${word} (${id})`);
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
  const back = await reviseTable({ table: shop, changes: [{ id: 3, column: 0, value: 'GENEL TOPLAM' }] });
  assert.deepEqual([...back.totals], [3]);
  // Correcting an amount does not turn a claim into a total.
  for (const text of ['Dosya No;Hasar;Tutar\n101;Kısmi;500\n102;Toplam;900\n103;Kısmi;800\n', 'Hasar;Not;Tutar\nKısmi;;500\nToplam;yandı;900\nYok;;800\n', 'İstasyon;Litre;Tutar\nOpet;10;400\nTotal;20;900\nShell;30;1300\n']) {
    const claims = await open(text);
    assert.equal(claims.totals, undefined, text);
    assert.equal((await reviseTable({ table: claims, changes: [{ id: 2, column: 2, value: '950' }] })).totals, undefined, text);
  }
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
