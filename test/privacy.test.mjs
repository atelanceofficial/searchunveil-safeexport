// What must not leave the device: masks that show too much, data nobody looked at, and formulas that would run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { formatCell, isRisky } from '../app/engine/csv.js';
import { ADDRESS, ALL, BIRTH, CARD, EMAIL, IBAN, IDENTITY, NAME, PHONE, PLACES, PLATE, SECRET, THINGS, WORKS, columnContext, detect, leftOver, spans } from '../app/engine/detect.js';
import { exportChunks } from '../app/engine/formats/index.js';
import { ALIAS, FULL, HIDDEN, PARTIAL, createMasker } from '../app/engine/mask.js';
import { answer } from '../app/engine/profile.js';
import { applyRecipe, createRecipe, namedIn, readRecipe, unnamed } from '../app/engine/recipe.js';
import { controlReport } from '../app/engine/report.js';
import { newKey, openTable, searchTable, wholeView } from '../app/engine/table.js';
import { change, csv, edit, rows } from './support/engine.mjs';

const mask = createMasker(newKey());
const open = (text) => openTable({ file: new File([text], 'a.csv') });
const written = async (table, format) => {
  let out = '';
  for await (const part of exportChunks(table, format)) out += typeof part === 'string' ? part : new TextDecoder().decode(part);
  return out;
};
/** The cells of one column after a mask was chosen for it. */
async function masked(heading, values, mode) {
  const table = await openTable({ data: [[heading], ...values.map((value) => [value])] });
  const own = await change(table, { masks: new Map([[0, mode]]) });
  return (await rows(own)).map((row) => row.values[0]);
}

test('a partial mask shows only what helps to recognise a value', async () => {
  const cases = {
    'Ad Soyad': [
      ['Ayşe Yılmaz', 'A••• Y•••'],
      ['Ayşe Yılmaz ayse@firma.com', 'A••• Y••• a•••'],
      ['Ali Veli 0532 111 22 33', 'A••• V••• •••'],
    ],
    Adres: [
      ['Moda Cad. No:12 D:3 Kadıköy/İstanbul', '••• Kadıköy/İstanbul'],
      ['Moda Cad. No:12 Tel 0532 111 22 33 Çankaya / Ankara', '••• Çankaya / Ankara'],
      ['Gül Sok. No:5 Ahmet Yılmaz/Satış', '•••'],
      ['Lale Mah./Sok. 4', '•••'],
      ['12/A', '•••'],
    ],
    Parola: [
      ['hunter2', '•••'],
      ['uzunbirparola123', '•••'],
      ['sk_live_abcdefghijklmnop1234', 'sk_l••••••••'],
    ],
    'E-posta': [
      ['ayse@firma.com', 'a•••@firma.com'],
      ['al@firma.com', '•••@firma.com'],
      ['Ali Veli <ali@firma.com>', 'A•••'],
    ],
    Telefon: [
      ['0532 111 22 33', '•••• ••• •• 33'],
      ['+90 532 111 22 33', '+90 ••• ••• •• 33'],
    ],
    Not: [
      ['Ayşe Hanımı arayın: 0532 111 22 33', 'A••• H••• a••• •••'],
      ['ok', '•••'],
      ['Sunucu 10.0.0.7 kapandı', 'S•••'],
    ],
    IP: [
      ['192.168.10.24', '192.168.•.•'],
      ['2001:db8:0:0:0:0:0:1', '2001:db8:•••'],
    ],
    Plaka: [['34 ABC 123', '34 •••']],
    'Doğum tarihi': [['12.05.1985', '••.••.1985']],
    'Kimlik no': [
      ['10000000146', '•••••••••46'],
      ['Ayşe Yılmaz 12345', 'A••• Y••• •••'],
    ],
  };
  for (const [heading, list] of Object.entries(cases))
    assert.deepEqual(await masked(heading, list.map(([value]) => value), PARTIAL), list.map(([, wanted]) => wanted), heading);
});

test('a rule for one kind keeps the rest of the text, a chosen column keeps nothing', async () => {
  const text = 'Ali 0532 111 22 33, ali@firma.com';
  assert.equal(mask(text, PHONE, PARTIAL), 'Ali •••• ••• •• 33, ali@firma.com');
  assert.match(mask(text, PHONE | EMAIL, ALIAS), /^Ali tel-\w+, eposta-\w+$/);
  assert.match((await masked('Not', [text], ALIAS))[0], /^\w+-\w+$/);
  assert.equal(mask(text, EMAIL, 'böyle bir maske yok'), HIDDEN);
  // What the rule leaves behind is still counted as open.
  const table = await open('Not\n"Ali 0532 111 22 33, ali@firma.com"\n');
  for (const mode of [PARTIAL, ALIAS]) {
    const own = await change(table, { personal: PHONE, mode });
    assert.deepEqual([own.pendingCount, own.maskedCount], [1, 1]);
    const names = await change(await open('Ad\nAli Veli 0532 111 22 33\n'), { personal: PHONE, mode });
    assert.equal(names.pendingCount, 1, 'the name is still readable');
  }
  assert.equal((await change(table, { personal: PHONE, mode: FULL })).pendingCount, 0);
});

const same = (flag, ...spellings) => assert.equal(new Set(spellings.map((text) => mask(text, flag, ALIAS).trim())).size, 1, spellings[0]);

test('one value has one alias, however it is spelled; two passwords never share one', () => {
  same(EMAIL, 'INFO@FIRMA.COM', 'info@firma.com', 'İNFO@FİRMA.COM', ' Info@Firma.com ');
  same(PHONE, '0532 111 22 33', '+90 532 111 22 33', '532-111-22-33', '0090 (532) 111 22 33');
  same(NAME, 'IŞIK Çınar', 'ışık  çınar');
  assert.notEqual(mask('Parola', SECRET, ALIAS), mask('parola', SECRET, ALIAS));
});

test('addresses keep the plain alphabet when the case changes', async () => {
  const table = await open('Eposta,Ad\nINFO@FIRMA.COM,ILGAZ\ninfo@firma.com,IŞIK\nBilgi: https://X.COM/ILAN,İPEK\n');
  const small = await change(table, { transforms: new Map([[0, ['lower']], [1, ['lower']]]) });
  assert.deepEqual((await rows(small)).map(({ values }) => values), [
    ['info@firma.com', 'ılgaz'],
    ['info@firma.com', 'ışık'],
    ['bilgi: https://x.com/ilan', 'ipek'],
  ]);
  const once = await change(table, { uniqueBy: [0] });
  assert.equal(once.count, 3);
  for (const query of ['info@firma', 'INFO', 'firma.com', 'ışık', 'IŞIK'])
    assert.ok((await searchTable({ table, query })).total, query);
});

test('a file that starts with its data has no heading, and a heading with data is masked', async () => {
  const table = await open('ali@firma.com,Ankara\nveli@firma.com,Bursa\n');
  assert.deepEqual([table.options.hasHeaders, table.startsWithData, table.pendingCount], [false, true, 2]);
  const plain = await open('E-posta,Şehir\nali@firma.com,Ankara\n');
  assert.deepEqual([plain.options.hasHeaders, plain.startsWithData], [true, false]);
  const headed = await change(table, { hasHeaders: true, personal: EMAIL });
  assert.equal(await csv(headed), '\ufeff[GİZLİ],Ankara\r\n[GİZLİ],Bursa\r\n');
  assert.deepEqual([headed.pendingCount, headed.labels], [0, ['[GİZLİ]', 'Ankara']]);
});

test('people who stand in the headings of a plan are people', async () => {
  const headed = async (line, cells) => {
    const table = await openTable({ data: [line.split(','), ...cells.map((row) => row.split(','))] });
    return [table.options.hasHeaders, table.openHeadings, table.pendingCount];
  };
  const shifts = ['01.02.2026,8,7,0', '02.02.2026,8,8,8'];
  assert.deepEqual(await headed('Tarih,Ayşe Yılmaz,Mehmet Demir,Toplam', shifts), [true, [1, 2], 2]);
  assert.deepEqual(await headed('Tarih,Ayşe,Mehmet,Deniz', shifts), [true, [1, 2, 3], 3]);
  // A single word may be a product, a place or the weather.
  for (const line of ['Tarih,Ayşe,Defne,Toplam', 'Tarih,Deniz,Güneş,Rüzgar', 'Tarih,Adana,Bursa,Van']) assert.deepEqual(await headed(line, shifts), [true, [], 0], line);
  const table = await openTable({ data: [['Tarih', 'Ayşe', 'Mehmet'], ...shifts.map((row) => row.split(',').slice(0, 3))] });
  const masked = await change(table, { personal: ALL });
  assert.equal(await csv(masked), '\ufeffTarih,[GİZLİ],[GİZLİ]\r\n01.02.2026,8,7\r\n02.02.2026,8,8\r\n');
  // The name stays covered when the other people leave the table.
  assert.equal(await csv(await change(masked, { columns: [0, 1] })), '\ufeffTarih,[GİZLİ]\r\n01.02.2026,8\r\n02.02.2026,8\r\n');
});

/** A table that is nothing but these headings and some numbers. */
const headed = (line, more) => {
  const labels = line.split(';');
  return openTable({ data: [labels, labels.map((_, i) => String(10 + i)), labels.map((_, i) => String(4 + 2 * i))], ...more });
};

test('a mask takes the name out of a heading and leaves its other words', async () => {
  const cases = {
    'Tarih;Ayşe Yılmaz Giriş;Ayşe Yılmaz Çıkış': 'Tarih;[GİZLİ] Giriş;[GİZLİ] Çıkış',
    'Ay;Ayşe Yılmaz Toplam;Genel Toplam': 'Ay;[GİZLİ] Toplam;Genel Toplam',
    'Ay;Ayşe Yılmaz (TL);Mehmet Demir (TL)': 'Ay;[GİZLİ] (TL);[GİZLİ] (TL)',
    'Ad;Ayşe Yılmaz - Mart;Mehmet Demir - Mart': 'Ad;[GİZLİ] - Mart;[GİZLİ] - Mart',
    'Ay;Mart Ayşe Yılmaz;Nisan Ayşe Yılmaz': 'Ay;Mart [GİZLİ];Nisan [GİZLİ]',
    'Ay;1. Ayşe Yılmaz;2. Mehmet Demir': 'Ay;1. [GİZLİ];2. [GİZLİ]',
    'Ay;Ayşe Yılmaz/Hafta 1;Mehmet Demir/Hafta 1': 'Ay;[GİZLİ]/Hafta 1;[GİZLİ]/Hafta 1',
    'Ay;Ayşe Yılmaz’ın Notu;MEHMET DEMİR SAAT': 'Ay;[GİZLİ] Notu;[GİZLİ] SAAT',
    'Ay;ayse_yilmaz_giris;Yılmaz Ayşe Toplam': 'Ay;[GİZLİ]_giris;[GİZLİ] Toplam',
    'Ay;Ayşe Gül Yılmaz Saat;A. Yılmaz Toplam;A.Yılmaz': 'Ay;[GİZLİ] Saat;[GİZLİ] Toplam;[GİZLİ]',
    'Ay;Ayşe Hanım;Rojbin Hanım;Dr. Aksoy Muayene': 'Ay;[GİZLİ];[GİZLİ];Dr. [GİZLİ] Muayene',
    'Ay;Ayşe Hamzaçebi Prim;Ayşe Y.;Mehmet Ali Notu': 'Ay;[GİZLİ] Prim;[GİZLİ];[GİZLİ] Notu',
    'Ay;John Smith Hours;Mary Johnson Hours;Total Hours': 'Ay;[GİZLİ] Hours;[GİZLİ] Hours;Total Hours',
    // A given name needs others beside it, a name that is a word as well needs headings that are built the same.
    'Ay;Ayşe Toplam;Mehmet Toplam;Deniz Toplam;Ada No': 'Ay;[GİZLİ] Toplam;[GİZLİ] Toplam;[GİZLİ] Toplam;Ada No',
    'Ay;Giriş (Ayşe);Giriş (Mehmet)': 'Ay;Giriş ([GİZLİ]);Giriş ([GİZLİ])',
    'Ay;Deniz Yılmaz;Barış Demir;Toplam': 'Ay;[GİZLİ];[GİZLİ];Toplam',
    'Ay;Ayşe;Mehmet;Eylül': 'Ay;[GİZLİ];[GİZLİ];[GİZLİ]',
    'Ay;Ayşe;Mehmet;Eylül;Ekim': 'Ay;[GİZLİ];[GİZLİ];Eylül;Ekim',
    // No list knows these, but they stand where the others do.
    'Ay;Ayşe;Rojbin;Mehmet;Toplam': 'Ay;[GİZLİ];[GİZLİ];[GİZLİ];Toplam',
    'Ay;Ayşe Yılmaz;Mehmet Demir;Rojbin Hamzaçebi;Resmi Tatil': 'Ay;[GİZLİ];[GİZLİ];[GİZLİ];Resmi Tatil',
    'Ay;Rojbin Zırhlı Giriş;Ayşe Yılmaz Giriş;Mehmet Demir Giriş;Toplam Giriş': 'Ay;[GİZLİ] Giriş;[GİZLİ] Giriş;[GİZLİ] Giriş;Toplam Giriş',
    'Ay;Ayşe;Renk;Kumaş;Desen;Mehmet': 'Ay;[GİZLİ];Renk;Kumaş;Desen;[GİZLİ]',
  };
  for (const [line, wanted] of Object.entries(cases)) {
    const table = await headed(line);
    const next = await change(table, { personal: NAME });
    assert.equal(next.labels.join(';'), wanted, line);
    assert.deepEqual([next.pendingCount, next.maskedCount], [0, wanted.split(';').filter((label) => label.includes(HIDDEN)).length], line);
    assert.deepEqual(table.openHeadings, wanted.split(';').flatMap((label, column) => (label.includes(HIDDEN) ? [column] : [])), line);
  }
});

test('short names are people as well, whatever stands above them', async () => {
  const listed = async (heading, values) => (await openTable({ data: [['Sıra', heading], ...values.map((value, i) => [String(i + 1), value])] })).pendingCount;
  for (const values of [['A. Yılmaz', 'M. Demir', 'Z. Kaya'], ['A.Yılmaz', 'M.Demir', 'Z.Kaya'], ['Yılmaz A.', 'Demir M.', 'Kaya Z.'], ['ayse.yilmaz', 'mehmet.demir', 'zeynep.kaya'], ['a.yilmaz', 'm.demir', 'z.kaya'], ['Ayşe-Yılmaz', 'Mehmet-Demir', 'Zeynep-Kaya']])
    assert.equal(await listed('Kim', values), 3, values[0]);
  for (const values of [['K.Maraş', 'Ş.Urfa', 'G.Antep'], ['İ.Anadolu', 'D.Anadolu', 'B.Karadeniz'], ['A.1', 'B.2', 'C.3'], ['İ.K.', 'M.İ.', 'S.A.'], ['Ltd.Şti.', 'A.Ş.', 'Koll.Şti.']])
    assert.equal(await listed('Alan', values), 0, values[0]);
  assert.equal(await listed('Malzeme', ['P.Çelik', 'G.Demir', 'K.Altın', 'Bakır']), 0);
});

test('ordinary headings are nobody, even when their words are names as well', async () => {
  const lines = [
    'Tarih;Selin;Fiyat', 'Tarih;Selin Satış;Stok', 'Can Güvenliği;Deniz Suyu;Güven Aralığı', 'Ada No;Parsel No;Pafta', 'Son Ay;Önceki Ay;Ay Sonu;Gün Sayısı',
    'S. No;Op. Tarihi;Uzm. Görüşü;Dr. Adı', '1. Ay;2. Ay;3. Ay', 'B. Fiyat;T. Fiyat;G. Toplam', 'Fevzi Çakmak Mah.;Kazım Karabekir Cad.', 'Toprak Türü;Çiçek Adedi;Yaprak Sayısı;İnci Çapı', 'Demir Miktarı;Çelik Türü;Kaya Tipi;Kara Yolu',
    'Temel Ücret;Prim;Kesinti;Net Ücret', 'Nisan;Mayıs;Haziran;Eylül;Kasım', 'Pazartesi;Salı;Cuma', 'Işık Şiddeti;Rüzgar Hızı;Nehir Debisi', 'Barış Süreci;Umut Vakfı;Zafer Bayramı',
    'Emir No;Emir Türü;Basın;Sema', 'First Name;Total Sales;Open;Close', 'Fatih;Eyüp;Beykoz;Şişli',
  ];
  for (const line of lines) assert.deepEqual((await headed(line)).openHeadings, [], line);
});

test('a name in a heading is hidden the same way as in a cell', async () => {
  const data = [['Temsilci', 'Ayşe Yılmaz Giriş', 'Telefon'], ['Ayşe Yılmaz', '8', '0532 111 22 33'], ['Mehmet Demir', '9', '0533 111 22 33'], ['Ayşe Yılmaz', '7', '0532 111 22 33']];
  const table = await openTable({ data });
  assert.equal((await change(table, { personal: NAME, mode: PARTIAL })).labels[1], 'A••• Y••• Giriş');
  const alias = await change(table, { personal: NAME, mode: ALIAS });
  assert.equal(alias.labels[1], `${(await rows(alias))[0].values[0]} Giriş`);
  assert.equal((await change(table, { masks: new Map([[1, FULL]]) })).labels[1], '[GİZLİ] Giriş', 'The words stay in a hidden column, too');
  assert.equal((await change(await headed('Ay;Ayşe Yılmaz ayse@firma.com'), { hasHeaders: true, personal: ALL })).labels[1], '[GİZLİ] [GİZLİ]');
  // What is left beside a hidden part still counts as open.
  const mixed = await change(await headed('Ay;Ayşe Yılmaz (0532 123 45 67)'), { hasHeaders: true, personal: PHONE });
  assert.deepEqual([mixed.labels[1], mixed.openHeadings], ['Ayşe Yılmaz ([GİZLİ])', [1]]);
});

test('a table made from another one knows who stood in its headings', async () => {
  assert.deepEqual((await headed('Gün;Rojbin toplamı')).openHeadings, []);
  const table = await headed('Gün;Rojbin toplamı', { people: ['Rojbin'] });
  assert.deepEqual(table.openHeadings, [1]);
  assert.equal((await change(table, { personal: ALL })).labels[1], '[GİZLİ] toplamı');
});

test('a recipe names nobody whose name is a part of a heading', async () => {
  const table = await headed('Ay;Ayşe Yılmaz Giriş;Mehmet Demir Giriş;Toplam');
  const renamed = await edit(table, 0, 3, 'Ayşe Yılmaz Notu');
  const recipe = createRecipe({ table: renamed, original: table.labels, name: 'Aylık' });
  assert.doesNotMatch(JSON.stringify(recipe), /Ayşe|Mehmet/);
  assert.deepEqual([recipe.known, unnamed(table.labels)], [['Ay', 'Toplam'], [1, 2]]);
  // Nobody has decided about these two, so they stay out next time and are reported.
  const again = applyRecipe(table, readRecipe(JSON.stringify(recipe)), table.labels);
  assert.deepEqual([again.options.columns, again.extra], [[0, 3], [1, 2]]);
});

test('what was left open on purpose is counted and reported', async () => {
  const table = await open('Ad,E-posta\nX1,ali@firma.com\nX2,ayse@firma.com\n');
  const allowed = await change(table, { allowed: EMAIL, columns: [1] });
  assert.deepEqual([allowed.pendingCount, allowed.allowedCount], [0, 2]);
  const row = (name) => controlReport(allowed).find(([, title]) => title === name)?.[2];
  assert.deepEqual([row('Maskelenmemiş olası kişisel veri'), row('Bilerek açık bırakılan hücre'), row('E-posta')], [0, 2, 2]);
  const column = await change(table, { allowedColumns: new Set([1]), columns: [1] });
  assert.equal(column.allowedCount, 2);
  assert.equal((await change(allowed, { personal: EMAIL, allowed: 0 })).allowedCount, 0);
});

test('a recipe leaves out conditions that name a person, and asks again about open data', async () => {
  const table = await open('Ad,E-posta,Şehir\nAyşe Kaya,ayse@firma.com,Ankara\nAli Can,ali@firma.com,Bursa\n');
  const own = await change(table, {
    allowed: EMAIL,
    filters: [
      { column: 1, op: 'in', values: ['ayse@firma.com'] },
      { column: 0, op: 'contains', value: 'Ayşe' },
      { column: 2, op: 'in', values: ['Ankara'] },
    ],
    replace: [
      { find: 'ayse@firma.com', to: 'x', column: null },
      { find: 'Ankara', to: 'Merkez', column: 2 },
    ],
  }).catch(() => null);
  assert.equal(own, null, 'the replacement has taken the address away');
  const kept = await change(table, {
    allowed: EMAIL,
    filters: [
      { column: 1, op: 'in', values: ['ayse@firma.com'] },
      { column: 0, op: 'contains', value: 'Ayşe' },
      { column: 2, op: 'in', values: ['Ankara'] },
    ],
  });
  const original = table.labels;
  assert.deepEqual([namedIn(kept).personal.size, namedIn(kept).kept], [2, ['Ankara']]);
  const recipe = createRecipe({ table: kept, original, name: 'Aylık' });
  assert.doesNotMatch(JSON.stringify(recipe), /ayse|Ayşe/);
  assert.deepEqual(recipe.filters.map(({ column }) => column), ['Şehir']);
  assert.match(JSON.stringify(createRecipe({ table: kept, original, name: 'Aylık', keepPersonal: true })), /ayse@firma/);
  const read = readRecipe(JSON.stringify({ ...recipe, output: { format: 'constructor' } }), { foreign: true });
  assert.deepEqual([read.allowed, read.reopened, read.output.format], [[], true, 'csv']);
  assert.equal(applyRecipe(table, read, original).options.allowed, 0);
  assert.equal(readRecipe(recipe).allowed[0], 'email');
});

test('başlıktaki kişisel veri tarife girmez, sütun yine bulunur', async () => {
  const table = await openTable({ file: new File(['Şehir,Telefonunuz (örn. 0532 123 45 67),Tutar\nİzmir,0532 111 22 33,10\nVan,0533 111 22 33,20\n'], 'a.csv') });
  const own = await change(table, { masks: new Map([[1, 'full']]), sort: { column: 1, descending: true } });
  const recipe = createRecipe({ table: own, original: table.labels, name: 'Aylık' });
  assert.doesNotMatch(JSON.stringify(recipe), /0532|123 45/);
  assert.deepEqual(recipe.known, ['Şehir', 'Telefonunuz (örn. [GİZLİ])', 'Tutar']);
  const again = applyRecipe(table, readRecipe(JSON.stringify(recipe)), table.labels);
  assert.deepEqual([again.missing, again.skipped, again.extra, [...again.options.masks], again.options.sort], [[], [], [], [[1, 'full']], { column: 1, descending: true }]);
  // The same form with another example in it is still the same column.
  const next = await openTable({ file: new File(['Şehir,Telefonunuz (örn. 0555 999 88 77),Tutar\nVan,0533 111 22 33,20\n'], 'b.csv') });
  assert.deepEqual([...applyRecipe(next, recipe, next.labels).options.masks], [[1, 'full']]);
  assert.match(JSON.stringify(createRecipe({ table: own, original: table.labels, name: 'Aylık', keepPersonal: true })), /0532 123 45 67/);
});

test('a formula cannot hide behind a separator inside a cell', () => {
  const cases = {
    'Merhaba;=40+2;z': "Merhaba;'=40+2;z",
    'a;-2+3+cmd|\' /C calc\'!A0': "a;'-2+3+cmd|' /C calc'!A0",
    'a;+HYPERLINK(1)': "a;'+HYPERLINK(1)",
    'süt; -ekmek (taze)': 'süt; -ekmek (taze)',
    'Ev; +90 (212) 111 22 33': 'Ev; +90 (212) 111 22 33',
    'a;-5': 'a;-5',
  };
  for (const [text, wanted] of Object.entries(cases)) {
    assert.equal(formatCell(text, ','), wanted);
    assert.equal(isRisky(text), text !== wanted, text);
  }
  assert.equal(formatCell('a,=1', ','), '"a,\'=1"');
});

test('a web page tells spreadsheet programs that a formula is text', async () => {
  const table = await open('Ad,Not\nx,=40+2\ny,5\n');
  const page = await written(table, 'html');
  assert.match(page, /<td class="as-text" sdnum="1055;0;@">=40\+2<\/td>/);
  assert.match(page, /\.as-text \{ mso-number-format: "\\@"; \}/);
  assert.match(page, /<td>5<\/td>/);
});

test('hostile texts are read in time that grows with their length only', async () => {
  const n = 200000;
  const texts = [
    'eyJ'.repeat(n / 3),
    '-eyJaaaaaaaa'.repeat(n / 12),
    '-eyJaaaaaaaa.bbbbbbbb'.repeat(n / 20),
    'a'.repeat(n) + ' x@y.com',
    'x@y.com ' + 'a'.repeat(n),
    'a@'.repeat(n / 2),
    'x@' + 'a.'.repeat(n / 2),
    '1.'.repeat(n / 2),
    'a:'.repeat(n / 2),
    '+1' + ' '.repeat(n) + 'x',
    'no ' + ' '.repeat(n),
    '1 '.repeat(n / 2),
    'TR' + '0 '.repeat(n / 2),
    '-----BEGIN ' + 'PRIVATE KEY '.repeat(n / 12),
    ','.repeat(n),
    ';+' + '|'.repeat(n),
    ';+a('.repeat(n / 4),
    '\t"'.repeat(n / 2),
    'a' + '_'.repeat(n) + 'b',
    '_a'.repeat(n / 2),
    '$'.repeat(n),
    'İ'.repeat(n),
    '\u200b'.repeat(n),
    '٠'.repeat(n),
    '4111 '.repeat(n / 5),
    '4111 1111 1111 1111 '.repeat(n / 20),
    'TR12 0006 '.repeat(n / 10),
    "a'".repeat(n / 2) + '@x.com',
    'ali @ '.repeat(n / 6),
    '34 ABC 123 plaka '.repeat(n / 17),
    '0532/'.repeat(n / 5),
  ];
  for (const text of texts) {
    // Time of this process only: the other tests may be busy at the same time.
    const start = process.cpuUsage();
    const flags = detect(text) || ALL;
    spans(text, flags);
    for (const mode of [PARTIAL, ALIAS]) for (const flag of [flags, ADDRESS, NAME]) mask(text, flag, mode);
    isRisky(text);
    formatCell(text, ',');
    const table = await openTable({ data: [['A'], [text]] });
    for (const format of ['md', 'html']) await written(table, format);
    const { user, system } = process.cpuUsage(start);
    const time = (user + system) / 1000;
    assert.ok(time < 2500, `${text.slice(0, 24)}…: ${Math.round(time)} ms`);
  }
});

test('digits inside an account number are no card number', () => {
  // Read on its own, 4539 1005 1978 6457 passes the checksum of a card.
  let near = 0;
  for (let i = 0; i < 2000; i++) {
    const account = `TR${10 + (i % 89)} 0006 4539 1005 1978 ${1000 + i} 26`;
    if (detect(account.slice(2)) & CARD) near++;
    assert.equal(detect(account), IBAN, account);
  }
  assert.ok(near > 20, 'The sample holds such numbers');
  assert.equal(detect('TR33 0006 1005 1978 6457 8413 26, kart 4111 1111 1111 1111'), IBAN | CARD);
  assert.equal(detect('TR33 0006 1005 1978 6457 8413 26 / 0532 111 22 33'), IBAN | PHONE);
});

test('a number is recognised in every usual spelling, and its mask hides all of it', () => {
  const cases = [
    [CARD, '4111 1111 1111 1111', '•••• •••• •••• 1111'],
    [CARD, '4111 1111 1111 1111 12/27', '•••• •••• •••• 1111 ••/••'],
    [CARD, '4111-1111-1111-1111 05/28 123', '••••-••••-••••-1111 ••/•• •••'],
    [CARD, 'Kart 4111111111111111 12/27 CVV 123', 'Kart ••••••••••••1111 ••/•• CVV •••'],
    [CARD, '1) 4111 1111 11111111', '•) •••• •••• ••••1111'],
    [CARD, '3782 822463 10005 1234', '•••• •••••• •0005 ••••'],
    [IBAN, 'TR33 0006 1005 1978 6457 8413 26', 'TR•• •••• •••• •••• •••• ••13 26'],
    [IBAN, 'TR33.0006.1005.1978.6457.8413.26', 'TR••.••••.••••.••••.••••.••13.26'],
    [IBAN, 'tr330006100519786457841326 Ali', 'tr••••••••••••••••••••1326 Ali'],
    [IBAN, '33 0006 1005 1978 6457 8413 26', '•• •••• •••• •••• •••• ••13 26'],
    [IBAN, 'DE89 3704 0044 0532 0130 00', 'DE•• •••• •••• •••• ••30 00'],
    [IDENTITY, '10000000146', '•••••••••46'],
    [IDENTITY, '100 000 001 46', '••• ••• ••• 46'],
    [PHONE, '0532 111 22 33', '•••• ••• •• 33'],
    [PHONE, '0532–111–22–33', '••••-•••-••-33'],
    [PHONE, '0532  111  22  33', '••••  •••  ••  33'],
    [PHONE, '0532/1112233', '••••/•••••33'],
    [PHONE, '0 (532) 111 22 33', '• (•••) ••• •• 33'],
    [PHONE, '0532 11 12 233', '•••• •• •• •33'],
    [PHONE, '+90 (0) 532 111 22 33', '+90 (•) ••• ••• •• 33'],
    [PHONE, '٠٥٣٢ ١١١ ٢٢ ٣٣', '•••• ••• •• 33'],
    [PHONE, '+49 30 1234567', '+•• •• •••••67'],
    [PHONE, '0049 30 1234567', '•••• •• •••••67'],
    [PHONE, '+90.5321112233', '+90.••••••••33'],
    [EMAIL, "Yanıt: o'brien@firma.com", 'Yanıt: o•••@firma.com'],
    [EMAIL, 'ali@ gmail.com', '•••'],
    [PLATE, '34 ABC 123 plakalı araç', '34 •••'],
  ];
  for (const [flag, text, wanted] of cases) {
    assert.equal(detect(text), flag, text);
    assert.equal(mask(text, flag, PARTIAL), wanted);
    assert.doesNotMatch(mask(text, flag, ALIAS).replace(/-[a-z\d]{10}/g, ''), /\d{3}|gmail/, text);
  }
  same(PHONE, '0532–111–22–33', '٠٥٣٢ ١١١ ٢٢ ٣٣', '0532 11 12 233');
  same(IBAN, 'TR33.0006.1005.1978.6457.8413.26', 'tr330006100519786457841326');
});

test('amounts, dates, codes and coordinates are no personal data', () => {
  const texts = [
    '25000000.00', '2500000000,00', '+1250000.50', '+12.345.678,90', '1.234.567.890,12', '41.015137, 28.979530', '+41.015137',
    '2024-01-02T22:09:00+03:00', '20241231235959', '02.03.2024 101', '12.05.2024 - 14.05.2024 10:30', '2024 2025 2026', '2024/2025 1. dönem',
    '8690123456789', 'SIP-2024-00123', '120.01.001.0045', '1700000000', '12 adet 2024', 'indirim @ mağaza', 'Sürüm 10.2.4', 'TR 2024 4. çeyrek satışları',
  ];
  for (const text of texts) assert.equal(detect(text), 0, text);
});

test('a heading speaks for the values that no pattern knows', async () => {
  const table = await open('Telefon,E-posta,IBAN,Plaka,Kart no\n532 111 22,ali@firma,TR12 0006 1005 1978 6457,34 abc 12,4111 1111 1111 1112\nyok,yok,yok,34,1532\n');
  assert.equal(table.pendingCount, 5);
  assert.equal(await csv(await change(table, { personal: ALL })), '\ufeffTelefon,E-posta,IBAN,Plaka,Kart no\r\n' + Array(5).fill('[GİZLİ]') + '\r\nyok,yok,yok,34,1532\r\n');
  const other = ['Telefon modeli', 'Telefon faturası', 'Phone clicks', 'IP adresi'];
  assert.deepEqual([...columnContext(other).values()].filter((flags) => flags & ALL), []);
  // Forms ask a question, and may give an example.
  const form = await open('Adınız soyadınız,"Telefonunuz (örn. 0532 111 22 33)",Doğum tarihiniz\nZerrin Kaya,532 987 65,12.03.1981\n');
  assert.equal(form.options.hasHeaders, true);
  assert.equal(form.pendingCount, 4, 'The example in the heading counts as well');
  assert.equal((await csv(await change(form, { personal: ALL }))).split('\r\n')[0], '\ufeffAdınız soyadınız,Telefonunuz (örn. [GİZLİ]),Doğum tarihiniz');
  const labelled = await open('Tel: 0532 111 22 33,Ankara\nTel: 0533 111 22 33,Bursa\n');
  assert.equal(labelled.options.hasHeaders, false, 'The same words in the next row: the file starts with its data');
});

test('people are recognised in notes and in columns that do not say so', async () => {
  const people = [
    'Ayşe Hanım aradı, kargo gecikti', 'ahmet bey geri dönüş istiyor', 'Gülbeyaz Hanım iade istiyor', 'Mehmet Yılmaz’a teslim edildi',
    'EFT - MEHMET YILMAZ - KİRA', 'YILMAZ Mehmet', 'mehmet yılmaz aradı', 'Paket komşusu Nurcan’a bırakıldı', 'Teslim alan: Zeynep Gülbeyaz',
    'Sayın Karaibrahimgil dönüş bekliyor', 'Dr. Aksoy randevusu', 'Av. Taşdöğen dosyayı aldı', 'Can Yıldırım faturayı ödedi', 'Adı soyadı: Kerim T.',
    'Rojbin adına düzenlenen fatura',
  ];
  for (const text of people) assert.equal(detect(text), NAME, text);
  const others = [
    'Defne Sabunu 125 gr', 'Selin Elbise', 'Pınar Süt 1 lt', 'Yunus Emre Kültür Merkezi', 'Sabiha Gökçen Havalimanı', 'Kasım Kara Cuma İndirimi',
    'Aslı gibidir, onaylanmıştır', 'Açık rıza metni onaylandı', 'Ferdi kaza sigortası', 'Süresi sona eren kayıtlar', 'Sayın müşterimiz, siparişiniz yolda',
    'Müdür Bey onayladı', 'Şirket adına imzalandı', 'Eyüp şubesinden teslim alındı', 'Yasemin Çayı 100 gr', 'Mert Kargo ile gönderildi', 'Ahmet Yılmaz İnşaat A.Ş.', 'Dr. Oetker Vanilin',
  ];
  for (const text of others) assert.equal(detect(text), 0, text);

  const open = async (heading, ...values) => {
    const table = await openTable({ file: new File([[heading, ...values].join('\n') + '\n'], 'a.csv') });
    return { count: table.pendingCount, headed: table.options.hasHeaders };
  };
  assert.deepEqual(await open('Sütun A,Tutar', 'Rojbin Gülbeyaz,1', 'Mehmet Taşdöğen,2', 'Şilan Boztepe,3'), { count: 3, headed: true });
  assert.deepEqual(await open('Firma yetkilisi,Tutar', 'Rojbin G.,1', 'Bilinmiyor,2'), { count: 2, headed: true });
  assert.deepEqual(await open('Ürün,Tutar', 'Selin Elbise,1', 'Ceren Tunik,2', 'Derya Hırka,3'), { count: 0, headed: true });
  assert.deepEqual(await open('İlçe,Tutar', 'Fatih,1', 'Eyüp,2', 'Seyhan,3'), { count: 0, headed: true });
  assert.deepEqual(await open('Ahmet Yılmaz,1500', 'Ayşe Kaya,1200', 'Can Ateş,900'), { count: 3, headed: false }, 'No headings at all');
  assert.deepEqual(await open('Ay,Ahmet Yılmaz,Ayşe Kaya', 'Ocak,12,15', 'Şubat,9,11'), { count: 2, headed: true }, 'People as headings');
});

test('an answer never tells what a mask hides, nor open personal data of a column that was left out', async () => {
  const table = await open(
    'Ad Soyad,Doğum tarihi,Maaş,Birim\nZerrin Kaya,12.03.1981,1000,A\nTuğrul Can,01.02.1975,2000,B\nZerrin Kaya,12.03.1981,3000,A\n',
  );
  const keys = async (own, ask) => (await answer(own, ask)).groups.map(({ key, value }) => `${key} ${value}`);
  const byName = { op: 'sum', column: 2, by: 0 };
  assert.deepEqual(await keys(table, byName), ['Zerrin Kaya 4000', 'Tuğrul Can 2000']);
  const aside = { columns: [2, 3] };
  assert.deepEqual(await keys(await change(table, aside), byName), ['[GİZLİ] 6000'], 'Nobody has decided about these names yet');
  assert.deepEqual(await keys(await change(table, { ...aside, allowed: NAME }), byName), ['Zerrin Kaya 4000', 'Tuğrul Can 2000']);
  const alias = await keys(await change(table, { ...aside, personal: ALL, mode: ALIAS }), byName);
  assert.equal(alias.length, 2);
  assert.ok(alias.every((line) => /^kisi-\w{10} [24]000$/.test(line)), alias.join());
  const masked = await change(table, { columns: [3], masks: new Map([[0, FULL], [2, FULL]]) });
  assert.deepEqual(await keys(masked, { op: 'top', column: 0 }), ['[GİZLİ] 3']);
  await assert.rejects(answer(masked, { op: 'max', column: 2 }), /maskeli/);
  assert.equal((await answer(masked, { op: 'distinct', column: 0 })).value, 2, 'A count gives nobody away');
  const oldest = await answer(await change(table, { ...aside, personal: ALL }), { op: 'min', column: 1 });
  assert.deepEqual([oldest.value, oldest.hidden], [NaN, 3]);
});

test('headings tell what a column holds, but never mark themselves', () => {
  assert.deepEqual([...columnContext(['Ad Soyad', 'Parola', 'Şehir', 'Not'])], [[0, NAME], [1, SECRET], [2, PLACES]]);
  assert.equal(wholeView({ blocks: [], options: {} }).total, 0);
});

test('old programs, short headings and headings of notes are understood', () => {
  const read = (label, ...others) => columnContext([label, ...others]).get(0) ?? 0;
  const promises = {
    [NAME]: ['MUSTERISOYADI', 'MUSTERI_ADI', 'musteriAdi', 'firstName', 'Müşteriler', 'Proje sorumlusu', 'Firma yetkilisi adı soyadı', 'Vekil', 'Teslim Alan'],
    [PHONE]: ['CEPTEL', 'cepTelefonu', 'Tel2', 'WhatsApp No', 'İrtibat'],
    [BIRTH]: ['DOGUMTARIHI', 'dogumTarihi', 'Doğum yılı', 'DOB'],
    [IDENTITY]: ['TCKIMLIKNO', 'TC', 'Vergi TC', 'Kimlik'],
    [EMAIL]: ['EPOSTA', 'emailAddress', 'Mail adresi'],
    [IBAN]: ['Hesap numarası'],
    [SECRET]: ['CVV', 'Güvenlik kodu', 'PIN'],
    [ADDRESS]: ['İkametgah'],
    [PLATE]: ['Araç No'],
  };
  for (const [flag, labels] of Object.entries(promises)) for (const label of labels) assert.equal(read(label) & ALL, Number(flag), label);
  for (const label of ['iPhone satışları', 'Kullanıcı sayısı', 'Kategori Adı', 'Dosya Adı', 'Model Yılı', 'Müşteri No', 'Personel gideri', 'Kart tipi', 'Kart'.repeat(20)])
    assert.equal(read(label) & ALL, 0, label);
  // What the heading is about does not matter when somebody writes there, or when a person may be behind it.
  for (const label of ['İşlem Açıklaması', 'Ürün Notu', 'Görev', 'Hizmet değerlendirmesi', 'Form', 'Rapor', 'Firma', 'Firma / Şahıs', 'Dosya', 'Liste'])
    assert.equal(detect('Zeynep Kaya ile görüşüldü', read(label)), NAME, label);
  for (const label of ['Ürün', 'Kampanya', 'Marka', 'Şube', 'Mahalle', 'Kitap', 'Sorgu']) assert.equal(detect('Yunus Emre', read(label)), 0, label);
  assert.equal(detect('Şubeye Zeynep Kaya baktı, çok ilgiliydi', read('Şube')), NAME, 'A sentence among places');
});

test('one address over several columns is an address', () => {
  const parts = (...labels) => [...columnContext(labels)].filter(([, flags]) => flags & ADDRESS).map(([column]) => column);
  assert.deepEqual(parts('Ad Soyad', 'Mahalle', 'Cadde/Sokak', 'No', 'Daire', 'İlçe', 'İl'), [1, 2, 3, 4]);
  assert.deepEqual(parts('Sokak', 'Kapı No'), [0, 1], 'Without a name as well');
  assert.deepEqual(parts('Mahalle', 'Nüfus', 'No'), [], 'A list of quarters');
  assert.deepEqual(parts('Ad Soyad', 'İl', 'İlçe'), [], 'A town is no address');
  assert.deepEqual(parts('Daire', 'Aidat'), []);
  for (const text of ['Papatya mah. Lale sok. 7', 'Bağdat Caddesi 120', 'KAVAKLIDERE MAH TUNALI CAD NO 4', 'Lale Sokak 7/3 Moda']) assert.equal(detect(text), ADDRESS, text);
  for (const text of ['Bağdat Caddesi 120 adet', 'Moda Caddesi 2024', 'Bulvar AVM', 'Blok zinciri eğitimi']) assert.equal(detect(text), 0, text);
});

test('dates of birth are found by their values when no heading says so', async () => {
  const births = async (heading, ...dates) => {
    const people = ['Zerrin Kaya', 'Tuğrul Can', 'Ayşe Demir', 'Mehmet Yılmaz', 'Elif Çelik', 'Can Ateş'];
    const table = await openTable({ data: [['Ad Soyad', heading], ...dates.map((date, i) => [people[i], date])] });
    return detect(dates[0], table.context.get(1) ?? 0) === BIRTH;
  };
  const old = ['12.03.1981', '01.02.1975', '30.11.1990', '05.06.1968', '17.08.2001', '24.12.1959'];
  assert.equal(await births('D.T.', ...old), true);
  assert.equal(await births('D.Yılı', '1981', '1975', '1990', '1968'), true);
  assert.equal(await births('Sütun B', ...old), true);
  assert.equal(await births('Tarih', ...old), true);
  assert.equal(await births('Kuruluş', ...old), false);
  assert.equal(await births('İşe giriş', ...old), false);
  assert.equal(await births('Tarih', '12.03.2024', '01.02.2024', '30.11.2023', '05.06.2024'), false);
  const alone = await openTable({ data: [['Olay', 'Tarih'], ...old.map((date, i) => [`Olay ${i}`, date])] });
  assert.equal(alone.pendingCount, 0, 'Nobody is named beside them');
});

test('a password in a note, a file called after somebody and a payment in capitals are recognised', () => {
  for (const text of ['Wifi şifre: Kedi123', 'ŞİFRESİ: 4821aa', 'https://ali:gizli12@site.com', 'password=abc12345']) assert.equal(detect(text) & SECRET, SECRET, text);
  for (const text of ['Şifre değişti: evet mi', 'https://site.com:8080/a', 'Şifre: -']) assert.equal(detect(text) & SECRET, 0, text);
  for (const text of ['ayse-yilmaz-mart.csv', 'Mehmet_Demir_sozlesme.pdf', 'HAVALE MEHMET DAĞTEKİN', 'EFT ONUR TAŞKIRAN KİRA']) assert.equal(detect(text), NAME, text);
  for (const text of ['kasim-raporu.csv', 'selin-elbise.jpg', 'KİRA EYLÜL 2025', 'HAVALE MASRAFI']) assert.equal(detect(text), 0, text);
});

test('what is left of personal data after a change is still personal data', async () => {
  const cases = [
    [EMAIL, 'ayse.kaya@firma.com', 'ayse.kaya firma.com', true], [EMAIL, 'ayse.kaya@firma.com', '- firma.com', false],
    [PHONE, '0532 111 22 33', '0532-111-22-3', true], [PHONE, '0532 111 22 33', '33', false],
    [NAME, 'Ayşe Yılmaz aradı', 'AyşeYılmaz', true], [NAME, 'Ayşe Yılmaz aradı', 'müşteri aradı', false],
    [ADDRESS, 'Lale mah. Papatya sok. No: 7', 'Lale Papatya 7', true], [ADDRESS, 'Lale mah. Papatya sok. No: 7', 'Kadıköy', false],
    [BIRTH, '12.03.1981', '12/03/1981', true], [BIRTH, '12.03.1981', 'var', false], [EMAIL, 'ayse@firma.com', '', false],
  ];
  for (const [flag, before, after, stays] of cases) assert.equal(leftOver(before, after, flag), stays ? flag : 0, `${before} → ${after}`);

  const headings = ['Müşteri', 'Doğum Tarihi', 'Şifre', 'Adres', 'E-posta', 'Telefon', 'IBAN'];
  const people = [
    ['Rojbin G.', '12.03.1981', 'Kedi123', 'Lale 7 Kadıköy', 'rojbin@firma.com', '532 111 22', 'TR12 0006 1005 1978 6457 8413 26'],
    ['Kerim T.', '01.02.1975', 'Kuzu456', 'Gül 9 Muratpaşa', 'kerim@firma.com', '533 111 22', 'TR34 0006 1005 1978 6457 8413 27'],
  ];
  const table = await openTable({ data: [headings, ...people] });
  const masked = await change(table, { personal: ALL });
  assert.deepEqual([masked.maskedCount, masked.pendingCount], [14, 0]);
  for (let column = 0; column < headings.length; column++) {
    const renamed = await edit(masked, 0, column, 'Bilgi');
    assert.equal(renamed.maskedCount, 14, `${headings[column]} is called something else`);
    // In a table that is still open the kind stays known, too.
    assert.equal((await edit(table, 0, column, 'Ürün')).pendingCount, 14, headings[column]);
  }
  const headless = await change(masked, { hasHeaders: false });
  assert.deepEqual([headless.maskedCount, headless.pendingCount], [17, 0], 'The first row is no heading, so three of its words are masked as well');
  const signless = await change(masked, { replace: [{ column: 4, find: '@', to: ' ' }] });
  assert.deepEqual([signless.maskedCount, signless.pendingCount], [14, 0], 'Replacing the sign opens no address');
  assert.equal((await change(table, { replace: [{ column: 4, find: '@', to: ' ' }] })).pendingCount, 14);
  const typed = await edit(table, 1, 4, 'rojbin firma.com');
  assert.equal(typed.pendingCount, 14);
  assert.equal((await edit(typed, 1, 4, 'yok')).pendingCount, 13, 'Now it is really gone');
});

test('texts that may name somebody no list knows are pointed out', async () => {
  const read = async (heading, ...values) => {
    const table = await openTable({ data: [['No', heading], ...values.map((value, i) => [String(i + 1), value])] });
    return table.prose.map(({ count, likely }) => [count, likely])[0];
  };
  assert.deepEqual(await read('Cari Ünvan', 'Mavi Yapı Ltd. Şti.', 'Güneş Gıda', 'Hediyetullah Dağtekin'), [3, false], 'Companies, or people');
  const short = ['Havale geldi', 'Rojhat tamam', 'İade bekliyor', 'Evrak eksik', 'Kapıda kaldı'];
  assert.deepEqual(await read('Kayıt', ...short), [5, false], 'Short texts that differ from row to row');
  assert.deepEqual(await read('Ürün', ...short), undefined, 'Things');
  assert.deepEqual(await read('Kayıt', ...Array(6).fill('Teslim edildi')), undefined);
  assert.deepEqual(await read('Not', '', '', '', 'Kapıcı Hediyetullah beye bırakıldı', ''), undefined, 'Recognised, and the rest says nothing');
  assert.deepEqual(await read('Not', '', '', '', 'Kapıcı Hediyetullah bunu teslim aldı', ''), [1, true], 'One sentence is enough');
  // A partial mask leaves the text around it.
  const table = await openTable({ data: [['Not'], ['Hediyetullah aradı, 0532 111 22 33 numarasını bıraktı']] });
  assert.equal((await change(table, { personal: ALL, mode: PARTIAL })).prose.length, 1);
  assert.equal((await change(table, { personal: ALL, mode: FULL })).prose.length, 0, 'The whole cell is hidden');
  assert.equal((await change(table, { allowedColumns: new Set([0]) })).prose.length, 0, 'Somebody has decided');
});
