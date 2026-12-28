// The command line is judged by what happens to the table, not by its wording: every phrase below is understood,
// its first suggestion is carried out by the real engine, and the result is compared with the source rows.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ALL, DETECTORS } from '../app/engine/detect.js';
import { FORMATS } from '../app/engine/formats/index.js';
import { measured } from '../app/engine/infer.js';
import { answer } from '../app/engine/profile.js';
import { applyRecipe, createRecipe, readRecipe } from '../app/engine/recipe.js';
import { columnName, dataRows, openTable, outputRows, outputType, reviseTable } from '../app/engine/table.js';
import { ICONS } from '../app/ui/icons.js';
import { examples, understand, unknownWords } from '../app/ui/intent.js';
import { deletion, dice, gappyOrders } from './support/deletions.mjs';
import { INVOICES, ORDERS, STAFF, STOCK } from './support/tables.mjs';

const WEB = [
  ['Kaynak', 'Sayfa', 'Ziyaretçi', 'Dönüşüm', 'Notlar'],
  ['Google', '/fiyatlar', '12480', '%4,2', 'Kasım kampanyası'],
  ['Instagram', '/kampanya', '8310', '%2,9', ' Hikâye reklamı '],
  ['Direkt', '/', '6120', '%5,8', ''],
  ['Google', '/blog', '5230', '%1,4', 'Kampanya yazısı'],
  ['Bülten', '/kampanya', '1940', '%7,1', 'ayse.yilmaz@example.com gönderdi'],
  ['LinkedIn', '/kariyer', '870', '%0,9', '0532 000 12 34 aradı'],
  ['', '', '', '', ''],
  ['', '/arsiv', '40', '%0,1', 'eski sayfa'],
  ['Google', '/fiyatlar', '12480', '%4,2', 'Kasım kampanyası'],
];
const CUSTOMERS = [
  ['Ad Soyad', 'E-posta', 'Telefon', 'T.C. Kimlik No', 'Şehir', 'Sipariş Tarihi', 'Tutar', 'Durum'],
  [
    'Ayşe Yılmaz',
    'ayse@example.com',
    '0532 000 12 34',
    '10000000146',
    'İstanbul',
    '03.11.2025',
    '1.250,00 ₺',
    'Tamamlandı',
  ],
  ['Mehmet Demir', 'mehmet@example.org', '0533 111 22 33', '', 'Ankara', '15.11.2025', '480,50 ₺', 'İptal edildi'],
  ['Zeynep Kaya', '', '0535 222 33 44', '', 'İzmir', '28.12.2024', '2.100,00 ₺', 'Tamamlandı'],
  ['Ali Çelik', 'ali@example.com', '', '', 'İstanbul', '07.01.2025', '90,00 ₺', 'Bekliyor'],
  ['Ayşe Yılmaz', 'ayse@example.com', '0532 000 12 34', '10000000146', 'Bursa', '19.10.2025', '3.400,00 ₺', 'Bekliyor'],
  ['Can Aksoy', 'can@example.org', '0536 444 55 66', '', 'Ankara', '02.12.2025', '75,25 ₺', 'İptal edildi'],
];
const CAMPAIGNS = [
  [
    'Kampanya',
    'Kanal',
    'Tıklama',
    'Gösterim',
    'Tutar',
    'Tutar (USD)',
    'Başlangıç Tarihi',
    'Bitiş Tarihi',
    'Aktif',
    'Sorumlu',
  ],
  [
    'Yaz indirimi',
    'Google Ads',
    '1200',
    '45000',
    '1.500,00',
    '45,50',
    '01.06.2025',
    '30.06.2025',
    'Evet',
    'Elif Şahin',
  ],
  ['Kış indirimi', 'Meta', '800', '30000', '900,00', '27,25', '01.12.2024', '31.12.2024', 'Hayır', 'Can Aksoy'],
  [
    'Okula dönüş',
    'Google Ads',
    '2300',
    '81000',
    '2.750,00',
    '83,00',
    '20.08.2025',
    '15.09.2025',
    'Hayır',
    'Elif Şahin',
  ],
  ['Kara Cuma', 'TikTok', '5400', '210000', '8.100,00', '245,00', '20.11.2025', '30.11.2025', 'Evet', 'Derya Koç'],
  ['Marka', 'Meta', '150', '9000', '200,00', '6,10', '01.01.2025', '31.12.2025', 'Evet', ''],
];
/** Columns named like commands, twice the same name, no name at all. */
const ODD = [
  ['Sil', 'Sırala', 'Toplam', 'Not', 'Ad', 'Ad', '', 'Excel', 'Maskele', 'Ara'],
  ['x', '3', '10', 'iyi', 'Ali', 'Veli', 'a.b*c', '1', 'q', 'k'],
  ['y', '1', '20', 'kötü', 'Can', 'Cem', '(z)', '2', 'w', 'l'],
  ['z', '2', '30', '', 'Efe', 'Ege', '[1]', '3', 'e', 'm'],
];
const TODAY = '2025-12-26';

function contextOf(table, extra = {}) {
  const { options } = table;
  const body = table.memory.slice(Number(options.hasHeaders));
  const flags = new Map();
  for (const key of table.audit.places.keys()) {
    const column = Math.floor(key / 4096);
    flags.set(column, (flags.get(column) ?? 0) | (key % 4096));
  }
  const categories = {};
  for (const { flag } of DETECTORS) {
    let count = 0;
    for (const [found, own] of table.audit.hits) if (found & flag) count += own;
    if (count) categories[flag] = count;
  }
  return {
    columns: table.labels.map((_, column) => ({
      column,
      name: columnName(table, column),
      type: measured(outputType(table, column)),
      hidden: !options.columns.includes(column),
      flags: flags.get(column) ?? 0,
      about: (table.context?.get(column) ?? 0) & ALL,
      values: [...new Set(body.map((row) => row[column]).filter(Boolean))].slice(0, 60),
    })),
    options,
    rows: dataRows(table),
    pending: table.pendingCount,
    categories,
    recipes: [{ id: 'r1', name: 'Aylık rapor' }],
    canUndo: true,
    canRedo: true,
    theme: 'light',
    formats: FORMATS.map(({ key, title }) => ({ key, title })),
    today: TODAY,
    ...extra,
  };
}

const open = async (rows, options) => {
  const table = await openTable({ data: rows.map((row) => [...row]) });
  return options ? reviseTable({ table, options: { ...table.options, ...options(table.options) } }) : table;
};
const tables = {
  web: await open(WEB),
  customers: await open(CUSTOMERS),
  campaigns: await open(CAMPAIGNS),
  odd: await open(ODD),
  headless: await open(WEB.slice(1), () => ({ hasHeaders: false })),
  orders: await open(ORDERS),
  staff: await open(STAFF),
  stock: await open(STOCK),
  invoices: await open(INVOICES),
};
const contexts = Object.fromEntries(Object.entries(tables).map(([which, table]) => [which, contextOf(table)]));

/** The table after a change, as `{ names, rows }`; every row also knows which source row it came from. */
async function carryOut(table, suggestion) {
  assert.equal(suggestion.kind, 'change', `beklenen değişiklik, gelen: ${suggestion.title}`);
  const next = await reviseTable({ table, options: suggestion.patch(table.options), changes: suggestion.changes });
  const all = [];
  for await (const rows of outputRows(next)) all.push(...rows);
  const names = next.options.hasHeaders ? all.shift() : next.options.columns.map(String);
  return { next, names, rows: all, column: (name) => all.map((row) => row[names.indexOf(name)]) };
}

const objects = ([names, ...rows]) => rows.map((row) => Object.fromEntries(names.map((name, i) => [name, row[i]])));
const NAMED = {
  web: WEB,
  customers: CUSTOMERS,
  campaigns: CAMPAIGNS,
  orders: ORDERS,
  staff: STAFF,
  stock: STOCK,
  invoices: INVOICES,
};
const SOURCE = Object.fromEntries(Object.entries(NAMED).map(([which, rows]) => [which, objects(rows)]));
const HEADS = Object.fromEntries(Object.entries(NAMED).map(([which, [names]]) => [which, names]));
const number = (text) => Number(text.replace(/[%₺\s.]/g, '').replace(',', '.'));
const day = (text) => text.split('.').reverse().join('-');

// What a phrase should lead to. Each of these returns an async check of the first suggestion.
const run = (which, suggestion) => carryOut(tables[which], suggestion);
const keeps = (test_) => async (which, first) => {
  const { names, rows } = await run(which, first);
  assert.deepEqual(
    rows,
    SOURCE[which].filter(test_).map((row) => names.map((name) => row[name])),
  );
};
const shows =
  (...wanted) =>
  async (which, first) =>
    assert.deepEqual((await run(which, first)).names, wanted);
const lacks =
  (...gone) =>
  async (which, first) =>
    assert.deepEqual(
      (await run(which, first)).names,
      HEADS[which].filter((name) => !gone.includes(name)),
    );
const orders = (name, read, descending) => async (which, first) => {
  const { column } = await run(which, first);
  const values = column(name).filter(Boolean).map(read);
  const sorted = [...values].sort(
    (a, b) => (typeof a === 'number' ? a - b : a.localeCompare(b, 'tr')) * (descending ? -1 : 1),
  );
  assert.deepEqual(values, sorted);
};
const writes = (name, change) => async (which, first) => {
  const { column, rows } = await run(which, first);
  assert.equal(rows.length, SOURCE[which].length);
  assert.deepEqual(
    column(name),
    SOURCE[which].map((row) => change(row[name])),
  );
};
const hidden =
  (name, pattern, others = []) =>
  async (which, first) => {
    const { column, names } = await run(which, first);
    column(name).forEach((value, i) => value && assert.match(value, pattern, `${name}: ${SOURCE[which][i][name]}`));
    for (const other of names.filter((own) => own !== name && !others.includes(own)))
      assert.deepEqual(
        column(other),
        SOURCE[which].map((row) => row[other]),
        `${other} değişmemeliydi`,
      );
  };
const sets = (check) => async (which, first) => check(first.patch(tables[which].options), tables[which].options);
const asks = (ask, check) => async (which, first) => {
  assert.equal(first.kind, 'answer', first.title);
  const rest = { ...first.ask };
  delete rest.filters;
  assert.deepEqual(rest, ask);
  check(await answer(tables[which], first.ask));
};
const value = (wanted) => (result) => assert.equal(result.value, wanted);
const groups = (wanted) => (result) =>
  assert.deepEqual(Object.fromEntries(result.groups.map((group) => [group.key, group.value])), wanted);
const acts = (action) => async (_, first) => {
  assert.equal(first.kind, 'action', first.title);
  assert.deepEqual(first.action, action);
};
/** For tables whose headings cannot tell columns apart: positions of the columns, or of the source rows, that stay. */
const places = (...wanted) => sets((next) => assert.deepEqual(next.columns, wanted));
const leaves =
  (...wanted) =>
  async (which, first) => {
    const { rows } = await run(which, first);
    const { columns, hasHeaders } = tables[which].options;
    const source = tables[which].memory.slice(Number(hasHeaders)).map((row) => columns.map((column) => row[column]));
    assert.deepEqual(
      rows,
      wanted.map((row) => source[row - 1]),
    );
  };
const except = (...open) =>
  sets(({ personal }) => {
    const flags = open.reduce((all, key) => all | DETECTORS.find((own) => own.key === key).flag, 0);
    assert.equal(personal & flags, 0);
    assert.equal(personal | flags, PERSONAL);
  });
const renames = (column, name) => async (_, first) => assert.deepEqual(first.changes, [{ id: 0, column, value: name }]);
const replaced = (find, to) => ({ find, to, column: null });
const keepsMasked = sets((next) => {
  assert.deepEqual(next.filters, [{ column: 4, op: 'out', values: ['Ankara', 'İstanbul'] }]);
  assert.equal(next.personal, EMAIL);
});
const sortsBy = (column, descending) => sets((next) => assert.deepEqual(next.sort, { column, descending }));
const masksKinds = (...keys) =>
  sets(({ personal }) =>
    assert.equal(
      personal,
      keys.reduce((all, key) => all | DETECTORS.find((own) => own.key === key).flag, 0),
    ),
  );
const anyway = () => {};
const FULL = /^\[GİZLİ\]$/;
const PARTLY = /•/;
const CODED = /-/;
const [EMAIL, PHONE] = ['email', 'phone'].map((key) => DETECTORS.find((own) => own.key === key).flag);
const PERSONAL = Object.keys(contexts.customers.categories).reduce((all, flag) => all | Number(flag), 0);
const upper = (text) => text.toLocaleUpperCase('tr');
const lower = (text) => text.toLocaleLowerCase('tr');
const has = (text, part) => lower(text).includes(part);

const PHRASES = {
  customers: [
    // Maskeleme
    ['e-postaları maskele', hidden('E-posta', FULL)],
    ['epostalari maskele', hidden('E-posta', FULL)],
    ['mailleri gizle', hidden('E-posta', FULL)],
    ['E-POSTALARI MASKELE', hidden('E-posta', FULL)],
    ['maskele e-postaları', hidden('E-posta', FULL)],
    ['e-postaları kısmen göster', hidden('E-posta', PARTLY)],
    ['e-postaları kısmen gizle', hidden('E-posta', PARTLY)],
    ['telefonlara takma ad ver', hidden('Telefon', CODED)],
    ['telefonları tamamen gizle', hidden('Telefon', FULL)],
    ['gsm numaralarını sansürle', hidden('Telefon', FULL)],
    ['Telefon sütununu maskele', hidden('Telefon', FULL)],
    ['Şehir sütununu maskele', hidden('Şehir', FULL)],
    ['tc kimlik numaralarını maskele', hidden('T.C. Kimlik No', FULL)],
    ['isimleri anonimleştir', hidden('Ad Soyad', CODED)],
    ['ad soyad maskele', hidden('Ad Soyad', FULL)],
    ['e-postaları ve telefonları maskele', sets((next) => assert.equal(next.personal, EMAIL | PHONE))],
    ['hassas verileri maskele', async (which, first) => assert.equal((await run(which, first)).next.pendingCount, 0)],
    ['hepsini maskele', async (which, first) => assert.equal((await run(which, first)).next.pendingCount, 0)],
    ['e-postaları açık bırak', sets((next) => assert.equal(next.allowed, EMAIL))],
    ['telefonlara dokunma', sets((next) => assert.equal(next.allowed, PHONE))],
    ['Telefon sütununu açık bırak', sets((next) => assert.deepEqual([...next.allowedColumns], [2]))],
    ['telefonlar kalsın', sets((next) => assert.equal(next.allowed, PHONE))],
    // Süzme
    ["istanbul'dakiler", keeps((row) => row.Şehir === 'İstanbul')],
    ['sadece İstanbul', keeps((row) => row.Şehir === 'İstanbul')],
    ['ISTANBUL olanlar', keeps((row) => row.Şehir === 'İstanbul')],
    ['şehri ankara veya izmir olanlar', keeps((row) => ['Ankara', 'İzmir'].includes(row.Şehir))],
    ['istanbul dışındakiler', keeps((row) => row.Şehir !== 'İstanbul')],
    ['istanbul olmayanları sil', keeps((row) => row.Şehir === 'İstanbul')],
    ["Ankara'yı çıkar", keeps((row) => row.Şehir !== 'Ankara')],
    ['kasım ayındakiler', keeps((row) => row['Sipariş Tarihi'].endsWith('.11.2025'))],
    ['kasım 2025', keeps((row) => row['Sipariş Tarihi'].endsWith('.11.2025'))],
    ["2025'teki siparişler", keeps((row) => row['Sipariş Tarihi'].endsWith('2025'))],
    ['2025 öncesi', keeps((row) => row['Sipariş Tarihi'].endsWith('2024'))],
    ["2025'ten önceki siparişler", keeps((row) => row['Sipariş Tarihi'].endsWith('2024'))],
    ["3 kasım 2025'ten sonra", keeps((row) => day(row['Sipariş Tarihi']) > '2025-11-03')],
    ['03.11.2025 sonrası', keeps((row) => day(row['Sipariş Tarihi']) > '2025-11-03')],
    ['3 kasımdan itibaren', keeps((row) => day(row['Sipariş Tarihi']) >= '2025-11-03')],
    ['ekim ile kasım arası', keeps((row) => /\.1[01]\.2025$/.test(row['Sipariş Tarihi']))],
    ['geçen ay', keeps((row) => row['Sipariş Tarihi'].endsWith('.11.2025'))],
    ['son 30 gün', keeps((row) => day(row['Sipariş Tarihi']) >= '2025-11-27')],
    ['2024 olanları sil', keeps((row) => !row['Sipariş Tarihi'].endsWith('2024'))],
    ["tutarı 500'den az olanlar", keeps((row) => number(row.Tutar) < 500)],
    ['tutar 100 ile 1500 arası', keeps((row) => number(row.Tutar) >= 100 && number(row.Tutar) <= 1500)],
    ['en az 1000 tl', keeps((row) => number(row.Tutar) >= 1000)],
    ['bin iki yüz üstü', keeps((row) => number(row.Tutar) > 1200)],
    ['2 bin üzeri tutarlar', keeps((row) => number(row.Tutar) > 2000)],
    ['1000 ve üzeri', keeps((row) => number(row.Tutar) >= 1000)],
    ['tutar > 1.250,00', keeps((row) => number(row.Tutar) > 1250)],
    ['telefonu olmayanlar', keeps((row) => !row.Telefon)],
    ['e-postası olanlar', keeps((row) => row['E-posta'])],
    ['e-postası boş olanları sil', keeps((row) => row['E-posta'])],
    ['durumu iptal olanlar', keeps((row) => row.Durum === 'İptal edildi')],
    ['iptal edilenleri çıkar', keeps((row) => row.Durum !== 'İptal edildi')],
    ['adı A ile başlayanlar', keeps((row) => row['Ad Soyad'].startsWith('A'))],
    ['example.com ile biten e-postalar', keeps((row) => row['E-posta'].endsWith('example.com'))],
    [
      "durumu bekliyor ve tutarı 1000'den fazla olanlar",
      keeps((row) => row.Durum === 'Bekliyor' && number(row.Tutar) > 1000),
    ],
    ['500 ile 2000 arası', keeps((row) => number(row.Tutar) >= 500 && number(row.Tutar) <= 2000)],
    ['tamamlanan siparişler', keeps((row) => row.Durum === 'Tamamlandı')],
    ['bana sadece bekleyen siparişleri göster', keeps((row) => row.Durum === 'Bekliyor')],
    // Sıralama
    ['tutara göre sırala', orders('Tutar', number, true)],
    ['tutarı büyükten küçüğe diz', orders('Tutar', number, true)],
    ['fiyatı düşükten yükseğe', orders('Tutar', number, false)],
    ['en pahalı üstte', orders('Tutar', number, true)],
    ['tarihe göre yeniden eskiye', orders('Sipariş Tarihi', day, true)],
    ['en yeni siparişler üstte', orders('Sipariş Tarihi', day, true)],
    ['en eskiler en üstte', orders('Sipariş Tarihi', day, false)],
    ['isme göre a-z', orders('Ad Soyad', String, false)],
    ['şehre göre alfabetik', orders('Şehir', String, false)],
    ['şehre göre ters sırala', orders('Şehir', String, true)],
    // Tekrarlar
    [
      'e-postası aynı olanları teke indir',
      async (which, first) => {
        const { next, column } = await run(which, first);
        assert.deepEqual(next.options.uniqueBy, [1]);
        assert.equal(column('E-posta').filter((text) => text === 'ayse@example.com').length, 1);
      },
    ],
    ['her müşteri bir kez geçsin', sets((next) => assert.deepEqual(next.uniqueBy, [0]))],
    // Yazım
    ['şehirleri büyük harfe çevir', writes('Şehir', upper)],
    ['durum sütununu küçük harf yap', writes('Durum', lower)],
    ['isimlerin baş harflerini büyüt', sets((next) => assert.deepEqual(next.transforms.get(0), ['title']))],
    ['tarihleri 2025-11-03 biçimine çevir', writes('Sipariş Tarihi', day)],
    ['tarihleri iso yap', writes('Sipariş Tarihi', day)],
    ['tarihi gün ay yıl yap', writes('Sipariş Tarihi', String)],
    ['tutarı düz sayıya çevir', writes('Tutar', (text) => String(text.replace(/[.₺\s]/g, '').replace(',', '.')))],
    ['tutarları binlik ayırıcıyla yaz', writes('Tutar', String)],
    ['telefonlarda sadece rakamlar kalsın', writes('Telefon', (text) => text.replace(/\D/g, ''))],
    ['telefonlardaki boşlukları sil', writes('Telefon', (text) => text.replaceAll(' ', ''))],
    ["bekliyor'u Beklemede yap", writes('Durum', (text) => text.replace('Bekliyor', 'Beklemede'))],
    [
      'şehir sütununda ankara yerine Ankara Merkez yaz',
      writes('Şehir', (text) => text.replace('Ankara', 'Ankara Merkez')),
    ],
    [
      'durumdaki "iptal edildi" ifadesini "Vazgeçildi" ile değiştir',
      writes('Durum', (text) => text.replace('İptal edildi', 'Vazgeçildi')),
    ],
    // Yanıtlar
    ['toplam tutar', asks({ op: 'sum', column: 6 }, value(7395.75))],
    ["istanbul'daki toplam tutar ne kadar", asks({ op: 'sum', column: 6 }, value(1340))],
    [
      'şehre göre toplam tutar',
      asks({ op: 'sum', column: 6, by: 4 }, groups({ Bursa: 3400, İzmir: 2100, İstanbul: 1340, Ankara: 555.75 })),
    ],
    [
      'aylara göre toplam tutar',
      asks({ op: 'sum', column: 6, by: 5, bucket: 'month' }, (result) =>
        assert.equal(result.groups.find(({ key }) => key === '2025-11').value, 1730.5),
      ),
    ],
    [
      'her şehir için ortalama tutar',
      asks({ op: 'avg', column: 6, by: 4 }, (result) => assert.equal(result.groups.length, 4)),
    ],
    ['kaç müşteri var', asks({ op: 'count' }, value(6))],
    ['kaç sipariş bekliyor', asks({ op: 'count' }, value(2))],
    ['kaç farklı şehir var', asks({ op: 'distinct', column: 4 }, value(4))],
    ['en çok geçen şehir', asks({ op: 'top', column: 4 }, (result) => assert.equal(result.groups[0].value, 2))],
    ['şehir dağılımı', asks({ op: 'top', column: 4 }, (result) => assert.equal(result.groups.length, 4))],
    ['en düşük tutar', asks({ op: 'min', column: 6 }, value(75.25))],
    ['en son sipariş ne zaman', asks({ op: 'max', column: 5 }, value(Date.UTC(2025, 11, 2)))],
    ["2025'te toplam tutar", asks({ op: 'sum', column: 6 }, value(5295.75))],
    ['medyan tutar', asks({ op: 'median', column: 6 }, value(865.25))],
    [
      'en çok tutar getiren 3 şehir',
      asks({ op: 'sum', column: 6, by: 4, limit: 3 }, (result) => assert.equal(result.groups[0].key, 'Bursa')),
    ],
    ["1000'den büyük kaç tutar var", asks({ op: 'count' }, value(3))],
    ['kaç kişinin telefonu yok', asks({ op: 'count' }, value(1))],
    // Savruk yazım
    ['tc leri sansürler misin', hidden('T.C. Kimlik No', FULL)],
    ['tc kimlik no yu gizle', hidden('T.C. Kimlik No', FULL)],
    ['şu mailleri bi gizle ya', hidden('E-posta', FULL)],
    ['şu mailleri kapatıver', hidden('E-posta', FULL)],
    ['telefonlari yildizla', hidden('Telefon', FULL)],
    ['telefon, mail ve tc yi maskele', except('name')],
    ['mail telefon tc maskele', except('name')],
    ['e-postaları maskele '.repeat(12), hidden('E-posta', FULL)],
    ['telefonlar gözükmesin', lacks('Telefon')],
    ['kimlikleri uçur', lacks('T.C. Kimlik No')],
    ['kimlik ve telefon sütunlarını kaldır', lacks('T.C. Kimlik No', 'Telefon')],
    ['ankaradan olanlar kalsın gerisi gitsin', keeps((row) => row.Şehir === 'Ankara')],
    ['ankara kalsın gerisini sil', keeps((row) => row.Şehir === 'Ankara')],
    ['şehir ankara değilse sil', keeps((row) => row.Şehir === 'Ankara')],
    ['istanbul dışında kalanları sil', keeps((row) => row.Şehir === 'İstanbul')],
    ['istanbulda yaşayanları listele', keeps((row) => row.Şehir === 'İstanbul')],
    ['istnbul', keeps((row) => row.Şehir === 'İstanbul')],
    ['ankra olanlar', keeps((row) => row.Şehir === 'Ankara')],
    ['ankaralıları göster', keeps((row) => row.Şehir === 'Ankara')],
    ['istanbul ankara izmir', keeps((row) => ['İstanbul', 'Ankara', 'İzmir'].includes(row.Şehir))],
    ['iptalleri at', keeps((row) => !has(row.Durum, 'iptal'))],
    ['iptal edilenleri çıkar', keeps((row) => !has(row.Durum, 'iptal'))],
    ['istanbuldaki bekleyen siparişler', keeps((row) => row.Şehir === 'İstanbul' && row.Durum === 'Bekliyor')],
    ['durumu bekliyor veya iptal olanlar', keeps((row) => row.Durum !== 'Tamamlandı')],
    ['adında ayşe olanlar', keeps((row) => has(row['Ad Soyad'], 'ayşe'))],
    ['ayşe ve mehmeti sil', keeps((row) => !/Ayşe|Mehmet/.test(row['Ad Soyad']))],
    ['telefonu olmayanları sil', keeps((row) => row.Telefon)],
    ['maili boş olanları kaldır', keeps((row) => row['E-posta'])],
    ['e postası olmayanlar', keeps((row) => !row['E-posta'])],
    ['tutarı 500 liradan az olanları sil', keeps((row) => number(row.Tutar) >= 500)],
    ['500 tl üstü siparişler', keeps((row) => number(row.Tutar) > 500)],
    ['100 liradan pahalı', keeps((row) => number(row.Tutar) > 100)],
    ['500 ile 2000 tl arası', keeps((row) => number(row.Tutar) >= 500 && number(row.Tutar) <= 2000)],
    ['tutar 480,5 den küçük eşit', keeps((row) => number(row.Tutar) <= 480.5)],
    ['tutarı 480,50 olanı sil', keeps((row) => number(row.Tutar) !== 480.5)],
    ['tutarı 480,50 olmayanlar', keeps((row) => number(row.Tutar) !== 480.5)],
    ['tarihi 2025ten önce olanlar', keeps((row) => row['Sipariş Tarihi'].endsWith('2024'))],
    ['2024 siparişlerini çıkar', keeps((row) => !row['Sipariş Tarihi'].endsWith('2024'))],
    ['kasım ve aralık siparişleri', keeps((row) => /1[12]\.2025$/.test(row['Sipariş Tarihi']))],
    ['1-15 kasım', keeps((row) => /^(?:0\d|1[0-5])\.11\.2025$/.test(row['Sipariş Tarihi']))],
    ['1-14 kasım 2025', keeps((row) => row['Sipariş Tarihi'] === '03.11.2025')],
    ['kasım hariç', keeps((row) => !row['Sipariş Tarihi'].endsWith('.11.2025'))],
    ['example.org ile bitenler', keeps((row) => row['E-posta'].endsWith('example.org'))],
    ['0532 ile başlayanlar', keeps((row) => row.Telefon.startsWith('0532'))],
    ['3 numaralı satırı sil', leaves(1, 2, 4, 5, 6)],
    ['satır 3 ü sil', leaves(1, 2, 4, 5, 6)],
    ['2-4 satırlarını sil', leaves(1, 5, 6)],
    ['5. satır hariç hepsini sil', leaves(5)],
    ['ilk 2 satır kalsın', leaves(1, 2)],
    ['aynı e-postadan bir tane kalsın', sets((next) => assert.deepEqual(next.uniqueBy, [1]))],
    // Bir şeyin dışında kalanlar
    ['telefon hariç hepsini maskele', except('phone')],
    ['telefon dışındaki hassas verileri maskele', except('phone')],
    ['telefonlar açık kalsın gerisini maskele', except('phone')],
    ['sadece isimler açık kalsın gerisini maskele', except('name')],
    ['isimler hariç kişisel verileri gizle', except('name')],
    ['her şeyi maskele ama mailler açık kalsın', sets((next) => assert.equal(next.allowed, EMAIL))],
    // Bağlaçsız iki iş
    [
      'e-postalara dokunma telefonları maskele',
      sets((next) => assert.deepEqual([next.allowed, next.personal], [EMAIL, PHONE])),
    ],
    [
      'telefonları maskeleme mailleri maskele',
      sets((next) => assert.deepEqual([next.allowed, next.personal], [PHONE, EMAIL])),
    ],
    ['boş satırları sil tekrarları temizle', sets((next) => assert.ok(next.dropEmpty && next.unique))],
    ['ankara ve istanbulu sil mailleri gizle', keepsMasked],
    ['önce boş satırları sil sonra tutara göre sırala', sortsBy(6, true)],
    // Sütunlar ve sıralama
    [
      'şehri adın yanına al',
      shows('Ad Soyad', 'Şehir', 'E-posta', 'Telefon', 'T.C. Kimlik No', 'Sipariş Tarihi', 'Tutar', 'Durum'),
    ],
    [
      'tutarla durumun yerini değiştir',
      shows('Ad Soyad', 'E-posta', 'Telefon', 'T.C. Kimlik No', 'Şehir', 'Sipariş Tarihi', 'Durum', 'Tutar'),
    ],
    ['ad soyad telefon dışındaki sütunları kaldır', shows('Ad Soyad', 'Telefon')],
    ['en ucuz üstte', sortsBy(6, false)],
    ['en yeniler üstte', sortsBy(5, true)],
    ['fiyata göre artan', sortsBy(6, false)],
    ['soyada göre sırala', sortsBy(0, false)],
    ['tarihleri yıl ay gün yap', writes('Sipariş Tarihi', day)],
    // Sorular
    ['en pahalı sipariş hangisi', asks({ op: 'max', column: 6, by: 0 }, value(3400))],
    ['en iyi müşterim kim', asks({ op: 'sum', column: 6, by: 0 }, value(7395.75))],
    ['mükerrer müşteri var mı', asks({ op: 'top', column: 0 }, anyway)],
    ['çift kayıtları göster', acts({ name: 'audit' })],
    ['isimler yerine kod yaz', hidden('Ad Soyad', CODED)],
    ['müşteri telefonlarını gizle', hidden('Telefon', FULL)],
    ['kvkk için hazırla', masksKinds('email', 'phone', 'identity', 'name')],
    ['maile gerek yok', lacks('E-posta')],
    ['istanbul cirosu', asks({ op: 'sum', column: 6 }, value(1340))],
    ['kasım cirosu', asks({ op: 'sum', column: 6 }, value(1730.5))],
    [
      'kim en çok harcamış',
      asks({ op: 'sum', column: 6, by: 0 }, (result) => assert.equal(result.groups[0].value, 4650)),
    ],
    ['en çok harcayan 3 müşteri', asks({ op: 'sum', column: 6, by: 0, limit: 3 }, () => {})],
    // The best month comes first, although months follow the calendar otherwise.
    ...['hangi ayda en çok satış var', 'en çok satış yapılan ay hangisi', 'en yüksek cirolu ay'].map((phrase) => [
      phrase,
      asks({ op: 'sum', column: 6, by: 5, bucket: 'month', ranked: 'max' }, ({ groups: [first, second] }) => assert.ok(first.value >= second.value)),
    ]),
    [
      'en az satış yapılan ay',
      asks({ op: 'sum', column: 6, by: 5, bucket: 'month', ranked: 'min' }, ({ groups: [first, second] }) => assert.ok(first.value <= second.value)),
    ],
    ['hangi gün en çok sipariş gelmiş', asks({ op: 'count', by: 5, bucket: 'day', ranked: 'max' }, () => {})],
    ['ilk sipariş ne zaman', asks({ op: 'min', column: 5 }, () => {})],
    ['kaç farklı müşteri var', asks({ op: 'distinct', column: 0 }, value(5))],
    ['istanbuldan kaç sipariş var', asks({ op: 'count' }, value(2))],
    ['kaç kişi iptal etmiş', asks({ op: 'count' }, value(2))],
    ['iptaller hariç toplam ciro', asks({ op: 'sum', column: 6 }, value(6840))],
    ['kaç hassas veri var', acts({ name: 'audit' })],
    ['3. satırı başlık yap', acts({ name: 'heading', row: 3 })],
    ['başlık 3. satırda', acts({ name: 'heading', row: 3 })],
    ['ilk satırı başlık yap', acts({ name: 'heading', row: undefined })],
    ['her şeyi geri al', acts({ name: 'reset' })],
    ['05320001234', acts({ name: 'search', query: '0532 000 12 34' })],
    ['@example.com', acts({ name: 'search', query: '@example.com' })],
  ],
  web: [
    // Sütunlar
    ["Notlar'ı gizle", lacks('Notlar')],
    ['Notlar sütununu sil', lacks('Notlar')],
    ['notlar olmasın', lacks('Notlar')],
    ['notlar görünmesin', lacks('Notlar')],
    ['3. sütunu gizle', lacks('Ziyaretçi')],
    ['Sayfa ve Notlar sütunlarını gizle', lacks('Sayfa', 'Notlar')],
    ['sadece Kaynak ve Ziyaretçi kalsın', shows('Kaynak', 'Ziyaretçi')],
    ['Kaynak ve Sayfa dışındaki sütunları gizle', shows('Kaynak', 'Sayfa')],
    ['Notlar hariç hepsini göster', lacks('Notlar')],
    ['Notlar sütununu başa al', shows('Notlar', 'Kaynak', 'Sayfa', 'Ziyaretçi', 'Dönüşüm')],
    ["Kaynak'ı sona at", shows('Sayfa', 'Ziyaretçi', 'Dönüşüm', 'Notlar', 'Kaynak')],
    ["Notlar'ı Kaynak'ın yanına taşı", shows('Kaynak', 'Notlar', 'Sayfa', 'Ziyaretçi', 'Dönüşüm')],
    ["Notlar'ı Sayfa'nın önüne al", shows('Kaynak', 'Notlar', 'Sayfa', 'Ziyaretçi', 'Dönüşüm')],
    ["Notlar'ı ikinci sıraya al", shows('Kaynak', 'Notlar', 'Sayfa', 'Ziyaretçi', 'Dönüşüm')],
    ["Kaynak ile Sayfa'nın yerini değiştir", shows('Sayfa', 'Kaynak', 'Ziyaretçi', 'Dönüşüm', 'Notlar')],
    ["Sayfa'yı bir sağa kaydır", shows('Kaynak', 'Ziyaretçi', 'Sayfa', 'Dönüşüm', 'Notlar')],
    ['Kaynak adını Kanal yap', shows('Kanal', 'Sayfa', 'Ziyaretçi', 'Dönüşüm', 'Notlar')],
    ["Kaynak'ı Kanal yap", shows('Kanal', 'Sayfa', 'Ziyaretçi', 'Dönüşüm', 'Notlar')],
    ['Kaynak sütununu Kanal olarak adlandır', shows('Kanal', 'Sayfa', 'Ziyaretçi', 'Dönüşüm', 'Notlar')],
    [
      'Kaynak sütununun adını "Trafik kanalı" olarak değiştir',
      shows('Trafik kanalı', 'Sayfa', 'Ziyaretçi', 'Dönüşüm', 'Notlar'),
    ],
    // Satırlar
    ['5. satırı sil', keeps((row) => row.Kaynak !== 'Bülten')],
    ['2-4 arası satırları sil', keeps((row) => !['Instagram', 'Direkt'].includes(row.Kaynak) && row.Sayfa !== '/blog')],
    [
      '2, 3 ve 4. satırları sil',
      keeps((row) => !['Instagram', 'Direkt'].includes(row.Kaynak) && row.Sayfa !== '/blog'),
    ],
    ["satır 5'i sil", keeps((row) => row.Kaynak !== 'Bülten')],
    ['kaynağı boş olanları çıkar', keeps((row) => row.Kaynak)],
    ['boş satırları sil', keeps((row) => row.Sayfa)],
    ['tamamen boş satırları kaldır', keeps((row) => row.Sayfa)],
    [
      'tekrar eden satırları sil',
      async (which, first) => assert.equal((await run(which, first)).rows.length, WEB.length - 2),
    ],
    ['mükerrer kayıtları temizle', sets((next) => assert.equal(next.unique, true))],
    ['tekrarları sil', sets((next) => assert.equal(next.unique, true))],
    ['boşlukları temizle', writes('Notlar', (text) => text.trim())],
    ['kenar boşluklarını kırp', writes('Notlar', (text) => text.trim())],
    // Süzme
    ['sadece Google', keeps((row) => row.Kaynak === 'Google')],
    ['yalnız google satırlarını göster', keeps((row) => row.Kaynak === 'Google')],
    ['kaynak: Google', keeps((row) => row.Kaynak === 'Google')],
    ["Google'ları göster", keeps((row) => row.Kaynak === 'Google')],
    ['google hariç', keeps((row) => row.Kaynak !== 'Google')],
    ["google'ları çıkar", keeps((row) => row.Kaynak !== 'Google')],
    ['kaynağı google olmayanlar', keeps((row) => row.Kaynak !== 'Google')],
    ['Google ve Instagram olanlar', keeps((row) => ['Google', 'Instagram'].includes(row.Kaynak))],
    ["ziyaretçisi 1000'den fazla olanlar", keeps((row) => number(row.Ziyaretçi) > 1000)],
    ["1000'den fazla ziyaretçi alanlar", keeps((row) => number(row.Ziyaretçi) > 1000)],
    ['10 bin üstü ziyaretçi', keeps((row) => number(row.Ziyaretçi) > 10000)],
    ["%5'ten büyük", keeps((row) => number(row.Dönüşüm) > 5)],
    ['dönüşümü en az %4 olanlar', keeps((row) => number(row.Dönüşüm) >= 4)],
    [
      'ziyaretçi 1000 ile 9000 arasında olanlar',
      keeps((row) => number(row.Ziyaretçi) >= 1000 && number(row.Ziyaretçi) <= 9000),
    ],
    ['ziyaretçisi 870 olanları çıkar', keeps((row) => row.Ziyaretçi !== '870')],
    ['notlar içinde kampanya geçenler', keeps((row) => has(row.Notlar, 'kampanya'))],
    ['notlarında kampanya olanlar', keeps((row) => has(row.Notlar, 'kampanya'))],
    ['notlarda kampanya geçmeyenler', keeps((row) => !has(row.Notlar, 'kampanya'))],
    ['notu olmayanlar', keeps((row) => !row.Notlar)],
    ['notlar boş olmasın', keeps((row) => row.Notlar)],
    [
      "Google'dan gelen ve 6000'den fazla ziyaretçi alanlar",
      keeps((row) => row.Kaynak === 'Google' && number(row.Ziyaretçi) > 6000),
    ],
    // Sıralama
    ['ziyaretçiye göre sırala', orders('Ziyaretçi', number, true)],
    ['ziyaretciye gore sirala', orders('Ziyaretçi', number, true)],
    ['ZİYARETÇİYE GÖRE SIRALA', orders('Ziyaretçi', number, true)],
    ['ziyaretçi küçükten büyüğe', orders('Ziyaretçi', number, false)],
    ['ziyaretçiye göre azalan', orders('Ziyaretçi', number, true)],
    ['en çok ziyaret edilen üstte', orders('Ziyaretçi', number, true)],
    ['en düşük dönüşüm üstte', orders('Dönüşüm', number, false)],
    ['sayfaya göre alfabetik', orders('Sayfa', String, false)],
    // Yazım hataları
    ['maskle', sets((next) => assert.equal(next.personal, EMAIL | PHONE))],
    ['e-postalrı maskele', sets((next) => assert.equal(next.personal, EMAIL))],
    ['ziyaretiye göre sırala', orders('Ziyaretçi', number, true)],
    // Bul ve değiştir
    ['Google yerine Bing yaz', writes('Kaynak', (text) => text.replace('Google', 'Bing'))],
    ["'Google' geçenleri 'GOOGLE' yap", writes('Kaynak', (text) => text.replace('Google', 'GOOGLE'))],
    ["notlardaki 'kampanyası' kelimesini sil", writes('Notlar', (text) => text.replace('kampanyası', ''))],
    ['kaynağı büyük harf yap', writes('Kaynak', upper)],
    // Birleşik komutlar
    [
      'e-postaları maskele ve boş satırları sil',
      sets((next) => assert.deepEqual([next.personal, next.dropEmpty], [EMAIL, true])),
    ],
    [
      'e-postaları maskele, telefonları açık bırak; ziyaretçiye göre sırala',
      sets((next) =>
        assert.deepEqual([next.personal, next.allowed, next.sort], [EMAIL, PHONE, { column: 2, descending: true }]),
      ),
    ],
    [
      'boş satırları silip ziyaretçiye göre sırala',
      sets((next) => assert.deepEqual([next.dropEmpty, next.sort], [true, { column: 2, descending: true }])),
    ],
    [
      'önce ziyaretçiye göre sırala sonra notları gizle',
      sets((next) => assert.deepEqual([next.columns, next.sort.column], [[0, 1, 2, 3], 2])),
    ],
    [
      'boş satırları ve tekrar edenleri sil',
      sets((next) => assert.deepEqual([next.dropEmpty, next.unique], [true, true])),
    ],
    [
      'boşlukları sil, boş satırları sil ve tekrarları kaldır',
      sets((next) => assert.deepEqual([next.trim, next.dropEmpty, next.unique], [true, true, true])),
    ],
    ["Kaynak adını Kanal yap ve Notlar'ı gizle", shows('Kanal', 'Sayfa', 'Ziyaretçi', 'Dönüşüm')],
    [
      'sadece Google, ziyaretçiye göre sırala',
      sets((next) => assert.deepEqual([next.filters.length, next.sort.column], [1, 2])),
    ],
    [
      'paylaşıma hazırla',
      async (which, first) => {
        const { next } = await run(which, first);
        assert.deepEqual(
          [next.pendingCount, next.options.trim, next.options.dropEmpty, next.options.unique],
          [0, true, true, false],
        );
      },
    ],
    [
      'paylaşıma hazırla ve tekrarları sil',
      sets((next) => assert.deepEqual([next.personal, next.unique], [EMAIL | PHONE, true])),
    ],
    // Yanıtlar
    ['toplam ziyaretçi kaç', asks({ op: 'sum', column: 2 }, value(47470))],
    ['ziyaretçi toplamı', asks({ op: 'sum', column: 2 }, value(47470))],
    ['en yüksek dönüşüm hangisi', asks({ op: 'max', column: 3 }, value(7.1))],
    [
      'kaynağa göre ortalama ziyaretçi',
      asks({ op: 'avg', column: 2, by: 0 }, (result) =>
        assert.equal(result.groups.find(({ key }) => key === 'Direkt').value, 6120),
      ),
    ],
    [
      'kaynak bazında ziyaretçi',
      asks({ op: 'sum', column: 2, by: 0 }, (result) => assert.equal(result.groups[0].key, 'Google')),
    ],
    ['kaç farklı sayfa var', asks({ op: 'distinct', column: 1 }, value(6))],
    ["Google'da toplam ziyaretçi", asks({ op: 'sum', column: 2 }, value(30190))],
    ['google kaç satır', asks({ op: 'count' }, value(3))],
    ['kaç satır var', asks({ op: 'count' }, value(9))],
    ["1000'den fazla ziyaretçi alan kaç sayfa var", asks({ op: 'count' }, value(6))],
    [
      'en çok ziyaretçi alan 3 sayfa',
      asks({ op: 'sum', column: 2, by: 1, limit: 3 }, (result) => assert.equal(result.groups[0].key, '/fiyatlar')),
    ],
    [
      'en çok ziyaretçi hangi kaynaktan geliyor',
      asks({ op: 'sum', column: 2, by: 0 }, (result) => assert.equal(result.groups[0].key, 'Google')),
    ],
    [
      'en az ziyaretçi alan 3 sayfa',
      asks({ op: 'sum', column: 2, by: 1, ranked: 'min', limit: 3 }, (result) => assert.equal(result.groups[0].value, 40)),
    ],
    [
      'dönüşüm ortalaması',
      asks({ op: 'avg', column: 3 }, (result) => assert.ok(Math.abs(result.value - 3.325) < 0.001)),
    ],
    // Oranların toplamı olmaz; kimse söylemedikçe ortalaması alınır
    ['dönüşüm ne kadar', asks({ op: 'avg', column: 3 }, (result) => assert.ok(Math.abs(result.value - 3.325) < 0.001))],
    ['kaynağa göre dönüşüm', asks({ op: 'avg', column: 3, by: 0 }, (result) => assert.ok(result.groups.length > 3))],
    ['toplam dönüşüm', asks({ op: 'sum', column: 3 }, (result) => assert.ok(Math.abs(result.value - 26.6) < 0.001))],
    // Eylemler
    ['excel olarak indir', acts({ name: 'export', format: 'xlsx' })],
    ['excele aktar', acts({ name: 'export', format: 'xlsx' })],
    ['json ver', acts({ name: 'export', format: 'json' })],
    ['noktalı virgüllü csv', acts({ name: 'export', format: 'csv', delimiter: ';' })],
    ['csv indir', acts({ name: 'export', format: 'csv' })],
    ['sekmeyle ayrılmış csv ver', acts({ name: 'export', format: 'csv', delimiter: '\t' })],
    ['parolayla kilitle', acts({ name: 'vault' })],
    ['şifrele', acts({ name: 'vault' })],
    ['koyu tema', acts({ name: 'theme', to: 'dark' })],
    ['açık temaya geç', acts({ name: 'theme', to: 'light' })],
    ['temayı değiştir', acts({ name: 'theme', to: 'dark' })],
    ['geri al', acts({ name: 'undo' })],
    ['yinele', acts({ name: 'redo' })],
    ['8. satıra git', acts({ name: 'goto', row: 8 })],
    ['satır 5', acts({ name: 'goto', row: 5 })],
    ['dönüşüm sütununa git', acts({ name: 'goto', column: 3 })],
    ['notlara git', acts({ name: 'goto', column: 4 })],
    ['3. sütuna git', acts({ name: 'goto', column: 2 })],
    ['blog ara', acts({ name: 'search', query: 'blog' })],
    ["Bülten'i bul", acts({ name: 'search', query: 'Bülten' })],
    ['dosya aç', acts({ name: 'open' })],
    ['dosya birleştir', acts({ name: 'merge' })],
    ['yapıştır', acts({ name: 'paste' })],
    ['tabloyu kopyala', acts({ name: 'copy' })],
    ['tabloyu denetle', acts({ name: 'audit' })],
    ['sütunları düzenle', acts({ name: 'columns' })],
    ['ne yapabilirim', acts({ name: 'help' })],
    ['aylık rapor tarifini uygula', acts({ name: 'recipe', id: 'r1' })],
    ['tarif olarak kaydet: Haftalık özet', acts({ name: 'saveRecipe', title: 'Haftalık özet' })],
    ['baştan başla', acts({ name: 'reset' })],
    ['her şeyi sil', acts({ name: 'wipe' })],
    ['mühür belgesi', acts({ name: 'fingerprint' })],
    ['geçmişi göster', acts({ name: 'history' })],
    // Savruk yazım
    ['google dan gelenler', keeps((row) => row.Kaynak === 'Google')],
    ['googledan gelenler kalsın gerisi gitsin', keeps((row) => row.Kaynak === 'Google')],
    ['google kalsın diğerlerini sil', keeps((row) => row.Kaynak === 'Google')],
    ['google harici sil', keeps((row) => row.Kaynak === 'Google')],
    ['googledan gelenler gitsin', keeps((row) => row.Kaynak !== 'Google')],
    ['googleı ve bülteni çıkar', keeps((row) => !['Google', 'Bülten'].includes(row.Kaynak))],
    ['google olanları gösterme', keeps((row) => row.Kaynak !== 'Google')],
    ['gogle olanları göster', keeps((row) => row.Kaynak === 'Google')],
    ['instagrma', keeps((row) => row.Kaynak === 'Instagram')],
    ['notu boş olanları gösterme', keeps((row) => row.Notlar)],
    ['ziyaretçi 870 değil', keeps((row) => row.Ziyaretçi !== '870')],
    ['ziyaretçi 870 olmasın', keeps((row) => row.Ziyaretçi !== '870')],
    ['ziyaretçisi binden az olanları sil', keeps((row) => !row.Ziyaretçi || number(row.Ziyaretçi) >= 1000)],
    ['1000 ile 9000 ziyaretçi arası', keeps((row) => number(row.Ziyaretçi) >= 1000 && number(row.Ziyaretçi) <= 9000)],
    ['ziyaretçi > 1000 ve < 9000', keeps((row) => number(row.Ziyaretçi) > 1000 && number(row.Ziyaretçi) < 9000)],
    ['dönüşümü yüzde beşten büyük olanlar', keeps((row) => number(row.Dönüşüm) > 5)],
    ['/ ile başlayan sayfalar', keeps((row) => row.Sayfa.startsWith('/'))],
    ['kampanya geçen satırları sil', keeps((row) => !has(row.Notlar, 'kampanya'))],
    ['ilk 3 satır', leaves(1, 2, 3)],
    ['üstteki 3 satır kalsın', leaves(1, 2, 3)],
    ['aynı satırları sil ama notlara bakma', sets((next) => assert.deepEqual(next.uniqueBy, [0, 1, 2, 3]))],
    ['notlar kolonuna gerek yok', lacks('Notlar')],
    ['2. ve 3. sütunu gizle', lacks('Sayfa', 'Ziyaretçi')],
    ['ilk iki sütunu gizle', lacks('Kaynak', 'Sayfa')],
    ['son sütunu sil', lacks('Notlar')],
    ['notları 2. sıraya koy', shows('Kaynak', 'Notlar', 'Sayfa', 'Ziyaretçi', 'Dönüşüm')],
    ['kaynak yerine kanal yaz', shows('kanal', 'Sayfa', 'Ziyaretçi', 'Dönüşüm', 'Notlar')],
    ['kampanya yazan yerleri promosyon yap', writes('Sayfa', (text) => text.replace('kampanya', 'promosyon'))],
    ['notlardaki telefonları gizle', sets((next) => assert.equal(next.personal, PHONE))],
    ['sayfayı başlığa göre sırala', sortsBy(1, false)],
    ['a dan z ye sırala', sortsBy(0, false)],
    ['sort by ziyaretçi desc', sortsBy(2, true)],
    ['kaç satırda not yok', asks({ op: 'count' }, value(2))],
    ['kaynak başına ziyaretçi', asks({ op: 'sum', column: 2, by: 0 }, () => {})],
    ['bunu tarif yap', acts({ name: 'saveRecipe', title: '' })],
    ['/blog', acts({ name: 'search', query: '/blog' })],
    // Yazılan işaretler olduğu gibi aranır
    ['.* yerine x yaz', sets((next) => assert.deepEqual(next.replace.at(-1), replaced('.*', 'x')))],
    ['"(a+b)" yerine "[c]" yaz', sets((next) => assert.deepEqual(next.replace.at(-1), replaced('(a+b)', '[c]')))],
    ['$& yerine $1 yaz', sets((next) => assert.deepEqual(next.replace.at(-1), replaced('$&', '$1')))],
  ],
  campaigns: [
    ['tutar usd yi gizle', lacks('Tutar (USD)')],
    ['tutar (usd) sütununu sil', lacks('Tutar (USD)')],
    ['tutarı gizle', lacks('Tutar')],
    ['toplam tutar usd', asks({ op: 'sum', column: 5 }, value(406.85))],
    ['tutara göre sırala', sortsBy(4, true)],
    ['usd ye göre sırala', sortsBy(5, true)],
    ['başlangıcı 2025 olanlar', keeps((row) => row['Başlangıç Tarihi'].endsWith('2025'))],
    ['hazirandan sonra başlayanlar', keeps((row) => day(row['Başlangıç Tarihi']) > '2025-06-30')],
    ['kasımda bitenler', keeps((row) => row['Bitiş Tarihi'].endsWith('11.2025'))],
    ['30.11.2025 de bitenler', keeps((row) => row['Bitiş Tarihi'] === '30.11.2025')],
    ['aktif olanlar', keeps((row) => row.Aktif === 'Evet')],
    ['aktif kampanyalar', keeps((row) => row.Aktif === 'Evet')],
    ['aktif kampanyaları sil', keeps((row) => row.Aktif === 'Hayır')],
    ['aktif değil', keeps((row) => row.Aktif === 'Hayır')],
    ['google adsteki aktif kampanyalar', keeps((row) => row.Kanal === 'Google Ads' && row.Aktif === 'Evet')],
    ['google adsi çıkar', keeps((row) => row.Kanal !== 'Google Ads')],
    ['google ads ve meta', keeps((row) => ['Google Ads', 'Meta'].includes(row.Kanal))],
    ['sorumlusu elif olanlar', keeps((row) => has(row.Sorumlu, 'elif'))],
    [
      'google adsden 1000 üstü tıklama alanlar',
      keeps((row) => row.Kanal === 'Google Ads' && number(row.Tıklama) > 1000),
    ],
    [
      "tıklama 1000'den çok ve gösterim 100000'den az olanlar",
      keeps((row) => number(row.Tıklama) > 1000 && number(row.Gösterim) < 100000),
    ],
    ['kaç aktif kampanya var', asks({ op: 'count' }, value(3))],
    ['google ads toplam tıklama', asks({ op: 'sum', column: 2 }, value(3500))],
    [
      'hangi kanal daha çok tıklama getirmiş',
      asks({ op: 'sum', column: 2, by: 1 }, groups({ TikTok: 5400, 'Google Ads': 3500, Meta: 950 })),
    ],
    [
      'kanala göre harcama',
      asks({ op: 'sum', column: 4, by: 1 }, groups({ TikTok: 8100, 'Google Ads': 4250, Meta: 1100 })),
    ],
    ['en ucuz kampanya', asks({ op: 'min', column: 4, by: 0 }, () => {})],
    ['kampanya ile kanalı değiştir', sets((next) => assert.deepEqual(next.columns.slice(0, 3), [1, 0, 2]))],
    ['tıklama ve tutar yan yana olsun', places(0, 1, 2, 4, 3, 5, 6, 7, 8, 9)],
    [
      'sütun adlarını büyük harf yap',
      async (which, first) => assert.deepEqual((await run(which, first)).names, CAMPAIGNS[0].map(upper)),
    ],
    ['tarihleri iso yap', writes('Bitiş Tarihi', day)],
  ],
  odd: [
    ['sil sütununu sil', places(1, 2, 3, 4, 5, 6, 7, 8, 9)],
    ['sil i gizle', places(1, 2, 3, 4, 5, 6, 7, 8, 9)],
    ['sıralayı gizle', places(0, 2, 3, 4, 5, 6, 7, 8, 9)],
    ['toplam sütununu sil', places(0, 1, 3, 4, 5, 6, 7, 8, 9)],
    ['ad sütununu gizle', places(0, 1, 2, 3, 5, 6, 7, 8, 9)],
    ['ikinci ad sütununu gizle', places(0, 1, 2, 3, 4, 6, 7, 8, 9)],
    ['ad ve ad sütunlarını gizle', places(0, 1, 2, 3, 6, 7, 8, 9)],
    ['7. sütunu sil', places(0, 1, 2, 3, 4, 5, 7, 8, 9)],
    ['excel sütununu sil', places(0, 1, 2, 3, 4, 5, 6, 8, 9)],
    ['ara sütununu başa al', places(9, 0, 1, 2, 3, 4, 5, 6, 7, 8)],
    ['maskele sütununu maskele', sets((next) => assert.deepEqual([...next.masks], [[8, 'full']]))],
    ['toplamı topla', asks({ op: 'sum', column: 2 }, value(60))],
    ['toplama göre sırala', sortsBy(2, true)],
    ['sil sütununu sırala', sortsBy(0, false)],
    ['toplam sütununu toplam tutar yap', renames(2, 'toplam tutar')],
    ['excel olarak indir', acts({ name: 'export', format: 'xlsx' })],
    ['notu iyi olmayanları sil', leaves(1, 3)],
    ['[1] geçenleri sil', leaves(1, 2)],
    ['a.b*c ara', acts({ name: 'search', query: 'a.b*c' })],
  ],
  headless: [
    ['birinci sütunu gizle', places(1, 2, 3, 4)],
    ["sütun 1'i gizle", places(1, 2, 3, 4)],
    ['2 numaralı sütunu sil', places(0, 2, 3, 4)],
    ['sütun 2 yi başa al', places(1, 0, 2, 3, 4)],
    ['sadece google', leaves(1, 4, 9)],
    ['sütun 3 1000 den büyük', leaves(1, 2, 3, 4, 5, 9)],
    ['1. satırı sil', leaves(2, 3, 4, 5, 6, 7, 8, 9)],
    ['ilk 2 satırı sil', leaves(3, 4, 5, 6, 7, 8, 9)],
    ['ilk satır başlık olsun', sets((next) => assert.equal(next.hasHeaders, true))],
  ],
  orders: [
    // Birden çok koşulla silme: yalnızca başlığın anlattığı satırlar gider
    ['izmirdeki elektronikleri sil', leaves(2, 3, 4, 6, 7)],
    ['ankaradaki 1000 altı siparişleri sil', leaves(1, 3, 4, 5, 6, 7, 8)],
    ['şehri izmir olup tutarı 1000 üstü olanları sil', leaves(2, 3, 4, 6, 7)],
    ['şehri izmir ve durumu iade olan satırları sil', leaves(1, 2, 4, 5, 6, 7, 8)],
    ['kategorisi elektronik ve ödemesi havale olanları sil', leaves(1, 2, 3, 5, 6, 7)],
    ['ödemesi havale olup kargoda olan ankara siparişlerini çıkar', leaves(1, 3, 4, 5, 6, 7, 8)],
    ['ödemesi kredi kartı ve şehri istanbul olanları sil', leaves(1, 2, 3, 4, 5, 6, 8)],
    ['kasımdaki izmir siparişlerini sil', leaves(2, 4, 5, 6, 7, 8)],
    ['kasımda olmayan izmir siparişlerini sil', leaves(1, 2, 3, 4, 6, 7)],
    ['havale olmayan izmir siparişlerini sil', leaves(2, 4, 6, 7, 8)],
    ['şehri izmir veya durumu iptal olanları sil', leaves(2, 4, 6)],
    ['izmirdekileri ve iptalleri sil', leaves(2, 4, 6)],
    ['iptalleri ve izmirdekileri sil', leaves(2, 4, 6)],
    ['tutarı 1000 altı olanları ve şehri izmir olanları sil', leaves(4, 6)],
    ['boş satırları ve izmirdekileri sil', leaves(2, 4, 6, 7)],
    ['izmir ve iptaller hariç', leaves(2, 4, 6)],
    ['izmirdeki kargoda olanlar hariç hepsini sil', leaves(8)],
    ['izmirdeki kargoda olanlar hariç', leaves(1, 2, 3, 4, 5, 6, 7)],
    ['müşterisi a ile başlayanları sil', leaves(2, 3, 6, 7, 8)],
    // Sütun listeleri, hücre metni
    ['sadece ürün adet tutar kalsın', shows('Ürün', 'Adet', 'Tutar')],
    ['kargoda olanların durumunu Yolda yap', writes('Durum', (text) => (text === 'Kargoda' ? 'Yolda' : text))],
    ['sipariş nodan S- kısmını kaldır', writes('Sipariş No', (text) => text.slice(2))],
    ['sipariş no sütunundan "S-" sil', writes('Sipariş No', (text) => text.slice(2))],
    ['izmir 5000 üstü', leaves(1, 8)],
    ['izmirde 5000 tlden fazla alanlar', leaves(1, 8)],
    ['5 binden pahalı siparişler', leaves(1, 4, 8)],
    ['10k üstü siparişler', leaves(4, 8)],
    ['1000 liradan ucuz siparişler', leaves(2, 3, 7)],
    ['1000 tl altındakileri sil', leaves(1, 4, 5, 6, 8)],
    ['500 lira üstü izmir', leaves(1, 3, 5, 8)],
    ['teslim edilenleri at', leaves(2, 3, 4, 7, 8)],
    ['teslim edilmemiş olanlar', leaves(2, 3, 4, 7, 8)],
    ['teslim edilmeyenleri sil', leaves(1, 5, 6)],
    ['iptal edilmemiş siparişler', leaves(1, 2, 3, 4, 5, 6, 8)],
    ['kargoya verilmemiş siparişler', leaves(1, 3, 4, 5, 6, 7)],
    ['hala kargoda olanlar hangileri', leaves(2, 8)],
    ['izmir dışını sil', leaves(1, 3, 5, 8)],
    ['izmir dışı siparişler', leaves(2, 4, 6, 7)],
    ['izmirden gelmeyenler', leaves(2, 4, 6, 7)],
    ['havale ile ödeyenler', leaves(2, 4, 8)],
    ['kredi kartıyla ödenenler', leaves(1, 3, 6, 7)],
    ['laptop alanlar', leaves(4)],
    ['birden fazla adet alanlar', leaves(1, 2, 6, 7)],
    ['son bir haftanın siparişleri', leaves(8)],
    ['ayşe yılmazın siparişleri', leaves(1, 5)],
    [
      'aylara göre sipariş sayısı',
      asks({ op: 'distinct', column: 0, by: 7, bucket: 'month' }, groups({ '2025-11': 4, '2025-12': 4 })),
    ],
    ['kasımda ne kadar satmışız', asks({ op: 'sum', column: 6 }, value(40330))],
    [
      'şehir bazında toplam',
      asks({ op: 'sum', column: 6, by: 2 }, groups({ İstanbul: 32740, İzmir: 27500, Bursa: 2700, Ankara: 480 })),
    ],
    ['ödeme yöntemini kaldır', lacks('Ödeme')],
    ['ödeme sütunu gerekmiyor', lacks('Ödeme')],
    ['bana sadece müşteri adı şehir ve tutar lazım', shows('Müşteri', 'Şehir', 'Tutar')],
    ['sipariş tutarlarını gizle', lacks('Tutar')],
    ['ürün adetlerini gizle', lacks('Adet')],
    ['tarihi eskiye göre sırala', sortsBy(7, false)],
  ],
  staff: [
    ['satıştaki müdürleri sil', keeps((row) => !(row.Departman === 'Satış' && row.Unvan === 'Müdür'))],
    ['muhasebedeki stajyerleri çıkar', keeps((row) => !(row.Departman === 'Muhasebe' && row.Unvan === 'Stajyer'))],
    ['kadıköydeki uzmanları sil', keeps((row) => !(row.Şube === 'Kadıköy' && row.Unvan === 'Uzman'))],
    ['departmanı satış ve unvanı temsilci olanları sil', keeps((row) => !(row.Departman === 'Satış' && row.Unvan === 'Temsilci'))],
    ['telefonu boş veya e-postası boş olanları sil', keeps((row) => row.Telefon && row['E-posta'])],
    ['satış departmanı hariç', leaves(1, 4, 5, 6)],
    ['satışçıları göster', leaves(2, 3)],
    ['depocuları sil', leaves(1, 2, 3, 5, 6)],
    ['uzmanlardan başkasını at', leaves(1, 5)],
    ['kadıköydekilerin telefonları', leaves(1, 3, 6)],
    ['izni kalmayanlar', leaves(4)],
    ['izni 10 günden fazla olanlar', leaves(1, 3)],
    ['2020 sonrası işe başlayanlar', leaves(3, 4, 6)],
    ['maaşı yüksek olanlar', sortsBy(4, true)],
    ['en yüksek maaşı kim alıyor', asks({ op: 'max', column: 4, by: 1 }, value(68000))],
    ['en yüksek 3 maaş', asks({ op: 'max', column: 4, by: 1, limit: 3 }, value(68000))],
    ['en eski çalışan', asks({ op: 'min', column: 5, by: 1 }, value(Date.UTC(2015, 8, 1)))],
    ['toplam maaş gideri', asks({ op: 'sum', column: 4 }, value(245000))],
    ['iletişim bilgilerini gizle', masksKinds('email', 'phone')],
    ['iletişim bilgileri olmasın', lacks('Telefon', 'E-posta')],
    ['personel telefonlarını sil', lacks('Telefon')],
    ['isimlerin sadece baş harfleri görünsün', hidden('Ad Soyad', PARTLY)],
    ['telefonların ortasını yıldızla', hidden('Telefon', PARTLY)],
    ['unvan başlığını görev yap', renames(3, 'görev')],
  ],
  stock: [
    // “Temizlik” hücrede bir değerdir, “temizle” değil
    ['temizlikleri tut', keeps((row) => row.Kategori === 'Temizlik')],
    ['temizlikleri göster', keeps((row) => row.Kategori === 'Temizlik')],
    ['temizlik kategorisi kalsın', keeps((row) => row.Kategori === 'Temizlik')],
    ['temizlikleri temizle', keeps((row) => row.Kategori !== 'Temizlik')],
    // Boş ya da okunamayan hücre silme sebebi olmaz
    ['son kullanma tarihi 2026dan önce olanları sil', keeps((row) => !(row['Son Kullanma Tarihi'] && day(row['Son Kullanma Tarihi']) < '2026'))],
    ['son kullanma tarihi boş olan satırları sil', keeps((row) => row['Son Kullanma Tarihi'])],
    ['stokta olmayanlar', leaves(2, 5)],
    ['stoğu bitenler', leaves(2, 5)],
    ['tükenen ürünleri sil', leaves(1, 3, 4, 6)],
    ['stoğu 10un altına düşenler', leaves(2, 4, 5)],
    ['100 liradan ucuz ürünler', leaves(1, 4, 5, 6)],
    ['yörem gıdanın ürünleri', leaves(1, 2)],
    ['gıda ürünlerini çıkar', leaves(3, 4, 5, 6)],
    ['son kullanma tarihi geçenler', leaves(5)],
    ['son kullanma tarihi yaklaşanlar', leaves(1, 2)],
    ['son kullanma tarihi olmayan ürünler', leaves(3, 4, 6)],
    ['skt si ocakta dolanlar', leaves(1)],
    ['stoku az olanları göster', sortsBy(3, false)],
    [
      'stokta en çok olan ürün',
      asks(
        { op: 'sum', column: 3, by: 1 },
        groups({ Ampul: 230, 'Süt 1 lt': 120, Deterjan: 45, Sünger: 8, Peynir: 0, Pil: 0 }),
      ),
    ],
    ['en ucuz ürün hangisi', asks({ op: 'min', column: 4, by: 1 }, value(19.9))],
    ['kaç çeşit ürün var', asks({ op: 'distinct', column: 0 }, value(6))],
  ],
  invoices: [
    ['ödenmeyen faturalar', leaves(2, 4)],
    ['ödenmemişleri göster', leaves(2, 4)],
    ['ödenmiş faturalar', leaves(1)],
    ['ödenmeyenleri sil', leaves(1, 3)],
    ['ödenen faturaları gösterme', leaves(2, 3, 4)],
    ['ödenmeyenlerin toplamı', asks({ op: 'sum', column: 3 }, value(29500))],
    [
      'firma bazında ödenmeyen tutar',
      asks({ op: 'sum', column: 3, by: 1 }, groups({ 'Yörem Gıda': 25000, 'Volt Ltd': 4500 })),
    ],
    ['ödenmemiş fatura sayısı', asks({ op: 'count' }, value(2))],
    ['onaylanmayan faturalar', leaves(2)],
    ['onaylıları göster', leaves(1, 4)],
    ['onaysızlar', leaves(2, 3)],
    ['vadesi geçenler', leaves(1, 4)],
    ['vadesi gelmeyenler', leaves(2, 3)],
    ['vadesi bu ay dolanlar', leaves(1, 2)],
    ['yıl sonuna kadar olanlar', leaves(1, 2, 4)],
    ['vadesi en yakın olan üstte', sortsBy(5, false)],
    ['faturaları tarihe göre sırala', sortsBy(5, true)],
    ['kdvsi 1000 den büyük olanlar', leaves(1, 4)],
    ['yetkili isimlerini gizle', hidden('Yetkili', FULL)],
    ['yetkilinin adını maskele', hidden('Yetkili', FULL)],
    ['firma isimlerini gizle', lacks('Firma')],
  ],
};

for (const [which, list] of Object.entries(PHRASES))
  test(`${list.length} komut: ${which}`, async (t) => {
    for (const [phrase, check] of list)
      await t.test(phrase, async () => {
        const [first] = understand(phrase, contexts[which]);
        assert.ok(first, 'öneri yok');
        await check(which, first);
      });
  });

// Commands that take something back need a table on which something was done.
const {
  web: { options: WEB_OPTIONS },
} = tables;
const WORKED = {
  filters: [
    { column: 0, op: 'in', values: ['Google'] },
    { column: 2, op: 'gt', value: 100 },
  ],
  removed: new Set([5]),
  sort: { column: 2, descending: true },
  unique: true,
  dropEmpty: true,
  trim: true,
  personal: EMAIL,
  allowed: PHONE,
  columns: [0, 1, 2, 3],
  masks: new Map([[0, 'full']]),
  transforms: new Map([[1, ['upper']]]),
  replace: [{ column: 1, find: 'blog', to: 'yazı' }],
};
const worked = await open(WEB, () => WORKED);
const REVERSALS = [
  ['filtreleri kaldır', (next) => assert.deepEqual(next.filters, [])],
  [
    'kaynak filtresini kaldır',
    (next) =>
      assert.deepEqual(
        next.filters.map(({ column }) => column),
        [2],
      ),
  ],
  [
    'bütün satırları göster',
    (next) => assert.deepEqual([next.filters, next.removed.size, next.unique], [[], 0, false]),
  ],
  ['silinen satırları geri getir', (next) => assert.equal(next.removed.size, 0)],
  ['sıralamayı kaldır', (next) => assert.equal(next.sort, null)],
  ['boş satırları geri getir', (next) => assert.equal(next.dropEmpty, false)],
  ['tekrar eden satırları geri getir', (next) => assert.equal(next.unique, false)],
  ["Notlar'ı göster", (next) => assert.ok(next.columns.includes(4))],
  ['notları geri getir', (next) => assert.ok(next.columns.includes(4))],
  ['bütün sütunları göster', (next) => assert.equal(next.columns.length, 5)],
  ['kaynağın maskesini kaldır', (next) => assert.equal(next.masks.size, 0)],
  ['e-postaların maskesini kaldır', (next) => assert.equal(next.personal & EMAIL, 0)],
  ['bütün maskeleri kaldır', (next) => assert.deepEqual([next.personal, next.masks.size], [0, 0])],
];
test('geri alma komutları', async (t) => {
  for (const [phrase, check] of REVERSALS)
    await t.test(phrase, () => {
      const [first] = understand(phrase, contextOf(worked));
      assert.ok(first, 'öneri yok');
      assert.equal(first.kind, 'change', first.title);
      check(first.patch(worked.options));
    });
});

const everyPhrase = Object.entries(PHRASES).flatMap(([which, list]) => list.map(([phrase]) => [which, phrase]));
const isWellFormed = (suggestion) => {
  const { id, title, detail, icon, score, kind } = suggestion;
  assert.ok(id && typeof id === 'string');
  assert.ok(icon in ICONS, `simge yok: ${icon}`);
  assert.ok(score > 0 && score <= 1, `puan: ${score}`);
  for (const text of [title, detail].filter((own) => own !== undefined)) {
    assert.doesNotMatch(text, /[—!]|undefined|null|NaN|\s{2}|^\s|\s$/, text);
    assert.doesNotMatch(text.replace(/“[^”]*”/g, ''), /\p{L}'\p{L}|[Yy]alnız |[Hh]assas|[Ff]iltre|[Dd]enetle|satırları sil/u, text);
    assert.match(text, /^[^a-zçğıöşü]/, `büyük harfle başlamalı: ${text}`);
  }
  if (kind === 'change') assert.equal(typeof suggestion.patch, 'function');
  else if (kind === 'answer') assert.ok(suggestion.ask.op);
  else {
    assert.equal(kind, 'action');
    assert.ok(suggestion.action.name);
  }
};

test('her öneri biçimce geçerli, yazarken de', () => {
  for (const [which, phrase] of everyPhrase)
    for (let length = 1; length <= phrase.length; length++) {
      const typed = phrase.slice(0, length);
      const list = understand(typed, contexts[which]);
      assert.ok(list.length <= 8, typed);
      assert.equal(new Set(list.map(({ id }) => id)).size, list.length, `yinelenen öneri: ${typed}`);
      assert.deepEqual(
        list.map(({ score }) => score),
        list.map(({ score }) => score).sort((a, b) => b - a),
        typed,
      );
      list.forEach(isWellFormed);
    }
});

test('yamalar verilen seçenekleri değiştirmez ve motor sonucu kabul eder', async () => {
  for (const [table, which] of [...Object.keys(PHRASES).map((which) => [tables[which], which]), [worked, 'web']]) {
    const context = contextOf(table);
    const before = structuredClone(table.options);
    for (const [phrase] of PHRASES[which])
      for (const { kind, patch, changes, title } of understand(phrase, context)) {
        if (kind !== 'change') continue;
        const next = patch(table.options);
        assert.deepEqual(table.options, before, `${phrase}: ${title}`);
        // A filter may well leave nothing of the small sample; the engine says so in words of its own.
        await reviseTable({ table, options: next, changes }).catch(({ message }) =>
          assert.match(message, /hiç satır kalmıyor/, `${phrase}: ${title}`),
        );
      }
  }
});

test('her soru motorda yanıt bulur', async () => {
  for (const [which, phrase] of everyPhrase)
    for (const { kind, ask, title } of understand(phrase, contexts[which]))
      if (kind === 'answer') await assert.doesNotReject(() => answer(tables[which], ask), `${phrase}: ${title}`);
});

const FRAGMENTS = [
  ['mas', /maskele/],
  ['maskel', /maskele/],
  ['e-posta', /E-postaları maskele/],
  ['epos', /E-postaları maskele/],
  ['tel', /Telefon/],
  ['ziya', /Ziyaretçi/],
  ['sır', /sırala/],
  ['sıra', /sırala/],
  ['topl', /toplam/],
  ['ort', /ortalama/],
  ['en yük', /en büyük/i],
  ['gizle', /gizle/],
  ['exc', /Excel/],
  ['js', /JSON/],
  ['goog', /Google/],
  ['tekr', /Tekrar/],
  ['boş', /Boş satır/],
  ['geri', /geri al/],
  ['koy', /Koyu/],
  ['kil', /kilitle/],
  ['payl', /paylaşıma/],
  ['fil', /Yalnızca/],
];
test('yarım kalmış sözler işe yarar öneriler verir', async (t) => {
  for (const [typed, wanted] of FRAGMENTS)
    await t.test(typed, () => {
      const titles = understand(typed, contexts.web).map(({ title }) => title);
      assert.ok(
        titles.slice(0, 3).some((title) => wanted.test(title)),
        titles.join(' | ') || 'öneri yok',
      );
    });
});

test('tabloda geçen değer hem süzülür hem aranır', () => {
  const list = understand('Instagram', contexts.web);
  assert.deepEqual(list[0].patch(WEB_OPTIONS).filters, [{ column: 0, op: 'in', values: ['Instagram'] }]);
  assert.ok(list.some(({ action }) => action?.name === 'search' && action.query === 'Instagram'));
});

test('belirsiz sözler seçenekleri yan yana sunar', () => {
  const dates = understand('en yüksek', contexts.web);
  assert.deepEqual(
    dates
      .slice(0, 2)
      .map(({ ask }) => ask.column)
      .sort(),
    [2, 3],
  );
  assert.ok(understand('sırala', contexts.customers).length > 1);
});

test('belirsiz ve geri dönüşü zor sözler kesin öneri vermez', () => {
  for (const typed of ['sil', 'temizle', 'çıkar', 'kaldır', 'gizle', 'satır sil', 'sil hepsi mi acaba'])
    for (const { title, score } of understand(typed, contexts.web))
      assert.ok(score < 0.7, `${typed}: ${title} ${score}`);
  const [wipe, ...others] = understand('her şeyi sil', contexts.web);
  assert.equal(wipe.action.name, 'wipe');
  assert.ok(others.every(({ kind }) => kind !== 'change'));
});

test('anlamsız sözler öneri vermez', () => {
  for (const typed of [
    '',
    '   ',
    '?',
    'asdfgh',
    'qwerty zxcv',
    'merhaba',
    'bugün hava çok güzel',
    'teşekkürler',
    '...',
    '((',
    '🙂',
    've',
    'xyzzy plugh foo',
  ])
    for (const context of Object.values(contexts)) assert.deepEqual(understand(typed, context), [], typed);
});

test('yapılamayan ya da ters anlaşılabilecek sözler değişiklik önermez', () => {
  const refused = {
    customers: [
      '2. satırdan sonrasını sil',
      '2. satıra kadar sil',
      '99. satırı sil',
      '0. satırı sil',
      '999999999 satırı sil',
      'hiçbir şeyi maskeleme',
      'satırları sil',
      'bütün sütunları sil',
      'kaç sütun var',
      'müşteri başına sipariş',
      'tutarı dolara çevir',
      'drop table',
      '__proto__',
      'constructor',
      'mail atabileceğim kişiler',
      'maillerin sadece uzantısı kalsın',
      'tutarı yuvarla',
      'satırları ters çevir',
      'rastgele 3 satır seç',
    ],
    orders: [
      'eski siparişleri sil',
      'test siparişlerini sil',
      'kampanyalı siparişleri sil',
      'en düşük 2 siparişi sil',
      'kdv ekle',
    ],
    staff: ['maaşı yüzde 10 artır', 'işten ayrılanlar', '5 yıldan fazla çalışanlar'],
    web: [
      'bütün satırları gizle',
      'notlar sütununu silme',
      'boş satırları silme',
      'tekrarları silmeyin',
      'dosyayı kapatma',
      'tabloyu kopyalama',
      'telefonu sona taşıma',
      'google yerine bing yazma',
      'sil sil sil',
      'google veya /kampanya',
    ],
  };
  for (const [which, list] of Object.entries(refused))
    for (const typed of list)
      assert.deepEqual(
        understand(typed, contexts[which]).filter(({ kind }) => kind !== 'action'),
        [],
        typed,
      );
});

test('anlaşılmayan sözcük öneride söylenir', () => {
  const unread = (which, phrase) => understand(phrase, contexts[which])[0].unread;
  assert.deepEqual(unread('customers', 'telefonun son 4 hanesi kalsın'), ['son 4']);
  assert.deepEqual(unread('campaigns', 'google reklamlarını göster'), ['reklamlarını']);
  assert.equal(unread('customers', 'telefonları gizle'), undefined);
  assert.deepEqual(understand('toplam tıklama ve gösterim', contexts.campaigns)[0].apart, ['Gösterim']);
  assert.deepEqual(unknownWords('eski siparişleri sil', contexts.orders), ['eski']);
  assert.deepEqual(unknownWords('yörsel', contexts.orders), [], 'sözcük daha yazılıyor');
  assert.deepEqual(unknownWords('izmirdeki siparişleri göster', contexts.orders), []);
});

test('art arda dokuz iş birbirine karışmaz', () => {
  const [first] = understand(
    'mailleri maskele, telefonları maskele, isimleri maskele, tc leri maskele, boş satırları sil, tekrarları sil, ' +
      'tutara göre sırala, durum sütununu gizle, şehri başa al',
    contexts.customers,
  );
  const next = first.patch(tables.customers.options);
  assert.deepEqual(next.columns, [4, 0, 1, 2, 3, 5, 6]);
  assert.equal(next.personal, PERSONAL);
  assert.ok(next.dropEmpty && next.unique && next.sort.column === 6);
});

test('çok uzun söz yarım okunmaz', () => {
  const start = 'google olanları sil '.padEnd(400, ' ');
  assert.ok(understand(start.trim(), contexts.web).length);
  assert.deepEqual(understand(`${start} demedim`, contexts.web), []);
});

test('bir seçimin öteki yılı da aynı yönde önerilir', () => {
  for (const { title } of understand('aralık hariç', contexts.customers))
    assert.doesNotMatch(title, /olan satırları göster/);
});

test('birleşik komutun başlığı adımları sayar', () => {
  const [first] = understand('e-postaları maskele ve boş satırları sil', contexts.web);
  assert.match(first.title, /[Ee]-postaları maskele/);
  assert.match(first.title, /boş satırları çıkar/);
});

test('birden çok istek başlıkta sırasıyla yazar, çıktı işi değişiklikten sonra gelir', () => {
  const titleOf = (phrase) => understand(phrase, contexts.customers)[0];
  assert.equal(
    titleOf('e postaları maskele ve boş satırları sil ve şehre göre sırala').title,
    'E-postaları maskele, boş satırları çıkar ve Şehir sütununu A’dan Z’ye sırala',
  );
  const first = titleOf('boş satırları sil, e-postaları maskele sonra excel olarak indir');
  assert.equal(first.title, 'Boş satırları çıkar, e-postaları maskele ve Excel olarak indir');
  assert.deepEqual(first.then, [{ name: 'export', format: 'xlsx' }]);
  const turned = titleOf('excel olarak indir ve e-postaları maskele');
  assert.equal(turned.title, 'E-postaları maskele');
  assert.equal(turned.detail, 'Ayrı adım: Excel olarak indir.');
  assert.equal(turned.then, undefined);
});

test('bir komuta aynı öneri iki kez gelmez', () => {
  for (const [which, phrase] of [...everyPhrase, ['customers', 'tekrarları kaldır'], ['customers', 'temizle']]) {
    const said = understand(phrase, contexts[which]).map(({ title, detail = '' }) => `${title} | ${detail}`);
    assert.equal(new Set(said).size, said.length, `${phrase}: ${said.join(' / ')}`);
  }
});

const YEARS = [
  ['Yıl', 'Posta Kodu', 'ŞEHİR', 'Kayıt Tarihi', 'Tutar'],
  ['2023', '34001', 'Ankara', '01.03.2025', '300,00'],
  ['2021', '34002', 'İzmir', '01.04.2025', '1.200,00'],
  ['2022', '34003', 'Ankara', '05.04.2025', '450,00'],
  ['2020', '34004', 'Bursa', '05.05.2025', '9.100,00'],
];
test('yıllar ve kodlar noktasız, tarihler sözle yazılır', async () => {
  const context = contextOf(await open(YEARS));
  for (const [phrase, title] of [
    ['yılı 2023 olanlar', 'Yalnızca Yıl sütunu 2023 olan satırları göster'],
    ['yıl 2021 ile 2023 arasında', 'Yalnızca Yıl sütunu 2021 ile 2023 arasında olan satırları göster'],
    ['posta kodu 34001 olan', 'Yalnızca Posta Kodu sütunu 34001 olan satırları göster'],
    ['tutarı 1000 den büyük', 'Yalnızca Tutar sütunu 1.000’den büyük olan satırları göster'],
    ['300den büyük', 'Yalnızca Tutar sütunu 300’den büyük olan satırları göster'],
    [
      '1 nisan 2025 ten sonra',
      'Yalnızca Kayıt Tarihi sütunu 1 Nisan 2025 sonrasında olan satırları göster',
    ],
    [
      '1 nisan 2025 ile 3 mayıs 2025 arası',
      'Yalnızca Kayıt Tarihi sütunu 1 Nisan 2025 ile 3 Mayıs 2025 arasında olan satırları göster',
    ],
  ])
    assert.equal(understand(phrase, context)[0].title, title);
});

test('yılların ve kodların toplamı önerilmez, açıkça sorulursa yanıtlanır', async () => {
  const context = contextOf(await open(YEARS));
  const asked = (phrase) =>
    understand(phrase, context).flatMap(({ ask }) => (ask && ['sum', 'avg'].includes(ask.op) ? [ask.column] : []));
  for (const phrase of ['yıl', 'posta kodu', 'kaç yıl var', 'şehre göre posta kodu']) assert.deepEqual(asked(phrase), []);
  assert.deepEqual([...new Set(asked('toplam'))], [4]);
  assert.deepEqual(asked('toplam yıl'), [0]);
  for (const phrase of examples(context)) assert.doesNotMatch(phrase, /toplam (?:yıl|posta)/);
});

test('tarih istenip tarih sütunu yoksa bunu söyler', () => {
  for (const phrase of ['tarihe göre sırala', 'eskiden yeniye sırala', 'yeniden eskiye']) {
    const [first] = understand(phrase, contexts.web);
    assert.equal(first?.detail, 'Tabloda tarih sütunu yok.', phrase);
    assert.equal(first.stays, true);
  }
  assert.equal(understand('tarihe göre sırala', contexts.customers)[0].detail, undefined);
});

test('tırnak içindeki sütun adı kaç sözcük olursa olsun tek addır', async () => {
  const context = contextOf(await open([['Net Satış Fiyatı', 'Sicil', 'Tutar'], ['1200', '2', '3'], ['900', '5', '6']]));
  const first = (phrase) => understand(phrase, context)[0]?.title;
  for (const [phrase, title] of [
    ['“Net Satış Fiyatı” sütununu gizle', 'Net Satış Fiyatı sütununu gizle'],
    ['"Net Satış Fiyatı" sütununu gizle', 'Net Satış Fiyatı sütununu gizle'],
    ['“Net Satış Fiyatı” sütununun adını Fiyat yap', 'Net Satış Fiyatı sütununun adını Fiyat yap'],
    ['“Net Satış Fiyatı” sütununu “Fiyat” olarak yeniden adlandır', 'Net Satış Fiyatı sütununun adını Fiyat yap'],
    ['“Net Satış Fiyatı”na göre sırala', 'Net Satış Fiyatı sütununu büyükten küçüğe sırala'],
    ['‘Tutar’ı ‘Fiyat’ yap', 'Tutar sütununun adını Fiyat yap'],
    ['“Sicil” sütunundaki “5” yerine “7” yaz', 'Sicil sütununda “5” yerine “7” yaz'],
  ])
    assert.equal(first(phrase), title, phrase);
});

test('biçim söylenmezse seçili biçim önce gelir', () => {
  const formats = (format) => understand('indir', { ...contexts.customers, format }).map(({ action }) => action.format);
  assert.deepEqual(formats('csv'), ['csv', 'xlsx', 'json']);
  assert.deepEqual(formats('sql'), ['sql', 'xlsx', 'csv']);
  assert.deepEqual(formats(undefined), ['xlsx', 'csv', 'json']);
});

test('başlıklardaki ekler doğru', () => {
  const titles = [
    ["%5'ten büyük", 'Yalnızca Dönüşüm sütunu %5’ten büyük olan satırları göster'],
    ["ziyaretçisi 1000'den fazla olanlar", 'Yalnızca Ziyaretçi sütunu 1000’den büyük olan satırları göster'],
    ["ziyaretçisi 6'dan az olanlar", 'Yalnızca Ziyaretçi sütunu 6’dan küçük olan satırları göster'],
    ["Notlar'ı gizle", 'Notlar sütununu gizle'],
    ['e-postaları maskele', 'E-postaları maskele'],
    ['ziyaretçiye göre sırala', 'Ziyaretçi sütununu büyükten küçüğe sırala'],
    ['en çok ziyaretçi alan 3 sayfa', 'Sayfa sütununa göre en büyük 3 Ziyaretçi toplamını göster'],
  ];
  const others = {
    customers: [
      ['telefon hariç hepsini maskele', 'Telefonlar dışındaki kişisel verileri maskele'],
      ['2-4 satırlarını sil', '2-4. satırları çıkar'],
      ['ilk 2 satır kalsın', 'Yalnızca ilk 2 satırı bırak'],
      ['e-postaları maskele e-postaları maskele', 'E-postaları maskele'],
      ['kasım hariç', 'Yalnızca Sipariş Tarihi sütunu Kasım 2025 içinde olmayan satırları göster'],
    ],
    web: [['aynı satırları sil ama notlara bakma', 'Notlar dışında aynı olan satırları çıkar']],
    odd: [
      ['7. sütunu sil', '7. sütunu gizle'],
      ['ad ve ad sütunlarını gizle', 'İlk Ad ve İkinci Ad sütunlarını gizle'],
    ],
    headless: [["sütun 1'i gizle", '1. sütunu gizle']],
  };
  for (const [which, list] of Object.entries(others))
    for (const [phrase, title] of list) assert.equal(understand(phrase, contexts[which])[0].title, title);
  for (const [phrase, title] of titles) assert.equal(understand(phrase, contexts.web)[0].title, title);
});

test('örnekler bu tabloya uyar ve hepsi anlaşılır', () => {
  for (const [which, context] of Object.entries(contexts)) {
    const list = examples(context);
    assert.ok(list.length >= 5 && list.length <= 7, `${which}: ${list.length}`);
    assert.equal(new Set(list).size, list.length);
    for (const phrase of list) {
      const [first] = understand(phrase, context);
      assert.ok(first && first.score > 0.8, `${phrase}: ${first?.title} ${first?.score}`);
    }
    assert.ok(
      list.some((phrase) => context.columns.some(({ name }) => lower(phrase).includes(lower(name).slice(0, 4)))),
      which,
    );
  }
  const plain = contextOf(tables.web, {
    pending: 0,
    categories: {},
    columns: contexts.web.columns.map((column) => ({ ...column, flags: 0 })),
  });
  assert.ok(examples(plain).every((phrase) => !/maskele/.test(phrase)));
  const nothing = { ...plain, columns: [], rows: 0 };
  assert.ok(Array.isArray(examples(nothing)));
});

test('altmış sütunda bir tuş, ekranın bir karesinin yarısından az sürer', () => {
  const LIMIT = 8;
  const wide = Array.from({ length: 60 }, (_, i) => {
    const source = contexts.customers.columns[i % 8];
    return {
      ...source,
      column: i,
      name: `${source.name} ${i + 1}`,
      values: Array.from({ length: 60 }, (_, j) => `${source.values[j % source.values.length]} ${i * j}`),
    };
  });
  const context = {
    ...contexts.customers,
    columns: wide,
    options: { ...contexts.customers.options, columns: wide.map(({ column }) => column) },
  };
  const phrase = "şehri istanbul olan ve tutar 3 1000'den fazla olanları göster, tarihe göre yeniden eskiye sırala";
  for (let round = 0; round < 3; round++)
    for (let n = 1; n <= phrase.length; n++) understand(phrase.slice(0, n), context);
  // Time of this process only, and the best of some runs: the other tests may be busy at the same time.
  const cost = (typed) => {
    let best = Infinity;
    for (let round = 0; round < 20 && best >= LIMIT; round++) {
      const start = process.cpuUsage();
      understand(typed, context);
      const { user, system } = process.cpuUsage(start);
      best = Math.min(best, (user + system) / 1000);
    }
    return best;
  };
  for (let n = 1; n <= phrase.length; n++) {
    const typed = phrase.slice(0, n);
    const time = cost(typed);
    assert.ok(time < LIMIT, `${typed}: ${time.toFixed(2)} ms`);
  }
});

test('rastgele silmelerde giden satırlar tam olarak söylenen satırlardır', async () => {
  let unread = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const pick = dice(seed);
    const rows = gappyOrders(pick);
    const table = await open(rows);
    const context = contextOf(table);
    for (let i = 0; i < 40; i++) {
      const { text, gone } = deletion(pick, rows);
      const [first] = understand(text, context);
      if (first?.kind !== 'change') {
        unread++;
        continue;
      }
      const wanted = rows.flatMap((_, id) => (id && !gone.includes(id) ? [rows[id]] : []));
      if (!wanted.length) {
        await assert.rejects(carryOut(table, first), /hiç satır kalmıyor/, text);
        continue;
      }
      const { rows: left, next } = await carryOut(table, first);
      assert.deepEqual(left, wanted, `${text} → ${first.title}`);
      // The same rows leave when the rule comes back from a saved recipe.
      const recipe = readRecipe(JSON.stringify(createRecipe({ table: next, original: table.labels, name: 'Silme', keepPersonal: true })));
      assert.deepEqual(applyRecipe(table, recipe, table.labels).options.filters, next.options.filters, text);
    }
  }
  assert.ok(unread <= 3, `${unread} komut anlaşılmadı`);
});

test('olumsuz söz olumlunun tam tersidir, iki olumsuz birbirini götürür', async () => {
  const LISTS = {
    orders: [
      'ankara olanlar', 'ankaralılar', 'ankarada oturanlar', 'izmir siparişleri', 'şehri ankara olanlar', 'ankara ve izmir olanlar',
      'elektronik kategorisinde olanlar', 'kargoda olanlar', 'teslim edilenler', 'havale ile ödeyenler', 'müşterisi a ile başlayanlar',
      'ürününde kulaklık geçenler', 'tutarı 300 ile 5000 arasında olanlar', 'tutarı 5000den büyük olanlar', 'tutarı 1000i geçenler',
      'tutarı 1000i aşanlar', 'tutarı 1000e ulaşanlar', 'tutarı 1000 altında kalanlar', 'tutarı en az 1000 olanlar', 'tutarı 480 olanlar',
      'kasım ayında olanlar', 'kasımda verilenler', '3 kasım siparişleri', '3 kasımdan önce olanlar', '3 kasımdan sonra olanlar',
      '3 kasım ile 5 kasım arasında olanlar', 'kasımdaki izmir siparişleri', 'ankara ve tutarı 100den büyük olanlar',
    ],
    staff: [
      'satışta çalışanlar', 'satış departmanında olanlar', 'müdürler', 'telefonu olanlar', 'telefonu olmayanlar', 'telefonsuzlar',
      'e-postası boş olanlar', 'izni kalmayanlar', 'maaşı 50 bin üstü olanlar', '2019dan önce başlayanlar',
    ],
    stock: ['stokta olanlar', 'stokta olmayanlar', 'stoğu bitenler', 'gıda ürünleri', 'son kullanma tarihi geçenler'],
    invoices: ['ödenenler', 'ödenmeyenler', 'onaylılar', 'onaysızlar', 'vadesi geçen faturalar'],
    campaigns: ['aktif olanlar', 'aktifler'],
  };
  const VERBS = [
    [/ olanlar$/, ' olmayanlar'], [/olmayanlar$/, 'olanlar'], [/ olanlar$/, ' değil'], [/geçenler$/, 'geçmeyenler'], [/başlayanlar$/, 'başlamayanlar'],
    [/aşanlar$/, 'aşmayanlar'], [/ulaşanlar$/, 'ulaşmayanlar'], [/kalanlar$/, 'kalmayanlar'], [/ödeyenler$/, 'ödemeyenler'], [/oturanlar$/, 'oturmayanlar'],
    [/verilenler$/, 'verilmeyenler'], [/çalışanlar$/, 'çalışmayanlar'], [/bitenler$/, 'bitmeyenler'], [/edilenler$/, 'edilmeyenler'],
  ];
  const DOUBLE = [/(?<= )olanlar$/, 'olmayanlar hariç'];
  let checked = 0;
  for (const [which, phrases] of Object.entries(LISTS)) {
    const ids = async (phrase) => {
      const [first] = understand(phrase, contexts[which]);
      if (first?.kind !== 'change') return null;
      const { rows } = await carryOut(tables[which], first).catch((error) => {
        if (/hiç satır kalmıyor/.test(error.message)) return { rows: [] };
        throw error;
      });
      return new Set(rows.map((row) => row.join('|')));
    };
    for (const phrase of phrases) {
      const straight = await ids(phrase);
      assert.ok(straight, phrase);
      const turned = [' hariç', ' dışındakiler', ' haricindekiler'].map((tail) => phrase + tail);
      for (const [from, to] of VERBS) if (from.test(phrase)) turned.push(phrase.replace(from, to));
      for (const text of turned) {
        const others = await ids(text);
        // Not understood is allowed. The same rows, or rows of both, never are.
        if (!others) continue;
        checked++;
        assert.deepEqual([...others].filter((row) => straight.has(row)), [], text);
        if (/(?:hariç|kiler)$/.test(text)) assert.equal(others.size + straight.size, SOURCE[which].length, text);
      }
      if (DOUBLE[0].test(phrase)) {
        const again = await ids(phrase.replace(...DOUBLE));
        if (again) assert.deepEqual([...straight].filter((row) => !again.has(row)), [], `${phrase}, iki olumsuzla`);
      }
    }
  }
  assert.ok(checked > 170, `${checked} olumsuz söz denendi`);
});

test('neyin gizleneceği hiçbir söyleyişte ters anlaşılmaz', async () => {
  // Every phrase is tried on a table whose cells are all open, and on one that is masked already.
  const HIDDEN = [
    'telefon açık kalmasın', 'telefonları açık bırakma', 'hiçbir telefon açık kalmasın', 'telefon görünmesin', 'telefonları gösterme',
    'telefonlar görünür olmasın', 'telefon maskesiz kalmasın', 'telefonu maskesiz bırakma', 'maskesiz telefon kalmasın', 'telefonu açma',
    'telefon maskesini kaldırma', 'telefonların maskesini kaldırmayın', 'telefonu gizli tut', 'telefon gizli kalsın',
    'telefonun maskesi kalsın', 'maskelenmemiş telefon kalmasın', 'telefonu maskelemeden bırakma', 'telefonları olduğu gibi bırakma',
    'telefon maskeleme', 'telefonları maskeli göster', 'maskelenmemiş telefonları maskele', 'açık kalan telefonları maskele',
    'telefonun yarısı görünsün', 'telefonun yarısı açık kalsın', 'telefon açık olmasın', 'telefon maskelensin',
    'müşteri telefonu maskeleme', 'telefon numaraları maskeleme',
  ];
  const OPEN = [
    'telefonu maskeleme', 'telefonları maskelemeyin', 'telefonlar maskelenmesin', 'telefonu maskelemeden bırak', 'telefonları gizleme',
    'telefon gizli kalmasın', 'telefonu gizli tutma', 'telefonları maskelemeyi kaldır', 'telefon maskesini kaldır', 'telefon maskesi olmasın',
    'telefon maskesi istemiyorum', 'telefon maskelensin istemiyorum', 'telefonları maskelemeye gerek yok', 'telefonu maskesiz bırak',
    'telefon sansürsüz kalsın', 'telefonların maskelenmesi gerekmiyor', 'telefon tamamen açık kalsın', 'telefon maskeli olmasın',
    'telefonları maskeli gösterme', 'telefon açık kalsın', 'telefon görünür kalsın', 'müşteri telefonunu maskeleme',
    'telefon numaralarını maskeleme', 'telefona maske koyma', 'kişisel verileri maskeleme',
  ];
  const ALL_HIDDEN = ['hiçbir şey açık kalmasın', 'açık kişisel veri kalmasın', 'kişisel verileri açık bırakma', 'maskelenmemiş veri kalmasın'];
  const ALL_OPEN = ['kişisel verileri maskelemeden bırak', 'maske istemiyorum', 'maskelemeyi kaldır', 'kişisel verilerin maskelenmesine gerek yok'];
  const OTHERS_HIDDEN = ['telefon hariç hiçbir şey açık kalmasın', 'telefon dışındakiler açık kalmasın', 'yalnızca telefon açık kalsın'];
  const open = tables.customers;
  const { next: masked } = await carryOut(open, understand('kişisel verileri maskele', contexts.customers)[0]);
  const after = async (phrase, table) => {
    const [first] = understand(phrase, contextOf(table));
    assert.ok(first, `${phrase} anlaşılmadı`);
    const { names, column } = await carryOut(table, first);
    const isOpen = (name) =>
      names.includes(name) && column(name).some((value, at) => value && value === SOURCE.customers[at][name]);
    return { title: first.title, phone: isOpen('Telefon'), mail: isOpen('E-posta') };
  };
  const check = async (phrases, isRight) => {
    for (const phrase of phrases)
      for (const table of [open, masked]) {
        const seen = await after(phrase, table);
        assert.ok(isRight(seen, table === masked), `${phrase}: ${JSON.stringify(seen)}`);
      }
  };
  await check(HIDDEN, ({ phone }) => !phone);
  await check(OPEN, ({ phone }) => phone);
  await check(ALL_HIDDEN, ({ phone, mail }) => !phone && !mail);
  await check(ALL_OPEN, ({ phone, mail }) => phone && mail);
  await check(OTHERS_HIDDEN, ({ phone, mail }, wasMasked) => (phone || wasMasked) && !mail);
  // The others are to stay readable: nothing may be masked in their place.
  for (const phrase of ['telefon hariç hiçbir şeyi maskeleme', 'telefon dışındakileri maskeleme', 'telefonları kısmen maskeleme'])
    assert.deepEqual(understand(phrase, contexts.customers).filter(({ kind }) => kind === 'change'), [], phrase);
});

test('sözün geri kalanı kiminle ilgiliyse olumsuzluk onundur', async () => {
  const none = (which, phrase) => assert.ok(!understand(phrase, contexts[which]).some(({ kind }) => kind === 'change'), phrase);
  const only = async (which, phrase, check) => keeps(check)(which, understand(phrase, contexts[which])[0]);
  // They live in Ankara; whether they paid stands nowhere.
  none('orders', 'ankarada ödemeyenler');
  none('staff', 'maaşı düşük olmayanlar');
  await only('staff', 'ne uzman ne müdür olanlar', (row) => !/^(?:Uzman|Müdür)$/.test(row.Unvan));
  await only('staff', 'ne telefonu ne e-postası olanlar', (row) => !row.Telefon && !row['E-posta']);
  await only('invoices', 'onaysız olmayanlar', (row) => row.Onay === 'Onaylandı');
  await only('staff', 'ne telefonu ne de e-postası olmayanlar', (row) => !row.Telefon && !row['E-posta']);
  await only('orders', 'ne ankara ne de izmir', (row) => !/^(?:Ankara|İzmir)$/.test(row.Şehir));
  await only('invoices', 'onaylı olmayan ödenmeyenler', (row) => row.Onay !== 'Onaylandı' && row.Durum === 'Ödenmedi');
  await only('invoices', 'tutarı 5000i bulmayanlar', (row) => number(row.Tutar) < 5000);
  assert.equal(understand('şehri konya olmasın', contexts.orders)[0].title, 'Şehir sütununda “konya” geçen satırları çıkar');
  await only('campaigns', 'aktif olmasın', (row) => row.Aktif !== 'Evet');
  await only('stock', 'stokta olmasın', (row) => !(number(row.Stok) > 0));
});

test('silme bir sonraki silmeyi geri almaz', async () => {
  const table = tables.staff;
  const [first] = understand('telefonu boş olanları sil', contexts.staff);
  const next = await reviseTable({ table, options: first.patch(table.options) });
  const [second] = understand('telefonu dolu olan satışçıları sil', contextOf(next));
  const { rows } = await carryOut(next, second);
  const phone = STAFF[0].indexOf('Telefon');
  assert.deepEqual(rows, STAFF.slice(1).filter((row) => row[phone] && row[2] !== 'Satış'));
});

test('emir gibi biten başlık ile emir karışmaz', async () => {
  const table = await open([['Ad', 'Maaş', 'Gizli', 'Maske'], ['Ali', '10', 'x', 'a'], ['Veli', '20', 'y', 'b']]);
  for (const [phrase, title] of [
    ['Maaş sütununu gizle', 'Maaş sütununu gizle'],
    ['gizliyi gizle', 'Gizli sütununu gizle'],
    ['Ad sütununu maskele', 'Ad sütununu maskele'],
    ['maske sütununu maskele', 'Maske sütununu maskele'],
  ])
    assert.equal(understand(phrase, contextOf(table))[0]?.title, title);
});

test('bir başka sütunla seçilen satırlar için ad değişikliği önerilmez', () => {
  for (const phrase of ['izmirdekilerin durumunu Yolda yap', 'eski durumu Yeni yap', 'durumu kargoda olanları Yolda yap'])
    assert.deepEqual(understand(phrase, contexts.orders).map(({ title }) => title), [], phrase);
});

test('iki ayrı küme çaprazlanmaz', async () => {
  const rows = [['Departman', 'Unvan'], ['Satış', 'Müdür'], ['Satış', 'Stajyer'], ['Muhasebe', 'Müdür'], ['Muhasebe', 'Stajyer'], ['Depo', 'Müdür'], ['Depo', '']];
  const table = await open(rows);
  for (const phrase of [
    'satıştaki müdürler ile muhasebedeki stajyerleri sil',
    'satıştaki müdürleri ve muhasebedeki stajyerleri sil',
    'departmanı satış ve unvanı müdür veya departmanı muhasebe ve unvanı stajyer olanları sil',
    'satıştaki müdürler ve muhasebedeki stajyerler hariç',
  ]) {
    const { rows: left } = await carryOut(table, understand(phrase, contextOf(table))[0]);
    assert.deepEqual(left, [rows[2], rows[3], rows[5], rows[6]], phrase);
  }
  // Neither one nor the other; the empty title stays.
  const { rows: left } = await carryOut(table, understand('satış veya müdür dışındakileri sil', contextOf(table))[0]);
  assert.deepEqual(left, [rows[1], rows[2], rows[3], rows[5], rows[6]]);
});

test('silme başlığı neyin gittiğini söyler, boş hücreyi saymaz', () => {
  for (const [phrase, title] of [
    ['izmirdekileri ve iptalleri sil', 'Şehir sütunu İzmir olan satırları ve Durum sütunu İptal olan satırları çıkar'],
    ['havale olmayan izmir siparişlerini sil', 'Ödeme sütunu dolu olup Havale olmayan ve Şehir sütunu İzmir olan satırları çıkar'],
    ['kasımda olmayan siparişleri sil', 'Sipariş Tarihi sütunu tarih olup Kasım 2025 içinde olmayan satırları çıkar'],
    ['tutarı 480 olmayanları sil', 'Tutar sütunu sayı olup 480 olmayan satırları çıkar'],
  ])
    assert.equal(understand(phrase, contexts.orders)[0].title, title);
  const [kept] = understand('google harici sil', contexts.web);
  assert.equal(kept.caution, 'Hücresi boş olanlar da çıkar.');
});

test('hangi sütunun toplamı istendiyse onun toplamı verilir', async () => {
  const first = (phrase, context = contexts.orders) => understand(phrase, context)[0];
  // An empty column named like the question itself: its own answer is that it holds no numbers.
  const empty = contextOf(await open([['Ürün', 'Adet', 'Birim Fiyat', 'Toplam'], ['Kalem', '3', '10', ''], ['Silgi', '4', '5', '']]));
  assert.deepEqual(first('toplam sütununun toplamı', empty).ask, { op: 'sum', column: 3 });
  const full = contextOf(await open([['Ürün', 'Adet', 'Birim Fiyat', 'Toplam'], ['Kalem', '3', '10', '30'], ['Silgi', '4', '5', '20']]));
  for (const [phrase, ask] of [
    ['toplam sütununun toplamı', { op: 'sum', column: 3 }],
    ['adet toplamı', { op: 'sum', column: 1 }],
    ['toplam adet', { op: 'sum', column: 1 }],
    ['ürüne göre adet toplamı', { op: 'sum', column: 1, by: 0 }],
  ])
    assert.deepEqual({ ...first(phrase, full).ask }, ask, phrase);
});

test('satırların adı bir grup değil, bütün satırlardır', () => {
  const first = (phrase) => understand(phrase, contexts.orders)[0];
  const column = (name) => contexts.orders.columns.find((own) => own.name === name).column;
  assert.deepEqual(first('siparişlerin toplam tutarı').ask, { op: 'sum', column: column('Tutar') });
  assert.equal(first('siparişlere göre toplam tutar').ask.by, column('Sipariş No'));
  assert.equal(first('müşterilerin toplam tutarı').ask.by, column('Müşteri'));
});

test('hiçbir satırın bilmediği bir sınır başka bir sütuna uygulanmaz', () => {
  const read = (phrase) => understand(phrase, contexts.orders);
  const column = (name) => contexts.orders.columns.find((own) => own.name === name).column;
  for (const [phrase, order] of [
    ['birden fazla sipariş veren müşteriler', 'en çoğu'],
    ["3'ten fazla sipariş veren müşterileri göster", 'en çoğu'],
    ['en az 2 sipariş veren müşteriler', 'en çoğu'],
    ['2’den az sipariş veren müşteriler', 'en azı'],
  ]) {
    const [only, ...others] = read(phrase);
    assert.equal(only.ask.op, 'count', phrase);
    assert.equal(only.ask.by, column('Müşteri'), phrase);
    assert.match(only.detail, new RegExp(`^Sınır uygulanmaz, ${order} en üstte\\.`), phrase);
    assert.deepEqual(others, [], phrase);
  }
  // Rows are never taken away for it either.
  assert.deepEqual(read('3ten az sipariş veren müşterileri sil'), []);
  const [sums] = read('toplam tutarı 1000’den fazla olan müşteriler');
  assert.deepEqual([sums.ask.op, sums.ask.by, sums.detail], ['sum', column('Müşteri'), 'Sınır uygulanmaz, en büyüğü en üstte.']);
  // Amounts and columns that are named stay limits for single rows.
  for (const phrase of ['1000 tl üzeri siparişler', '5 binden pahalı siparişler', 'adedi 5ten fazla olan siparişler', 'toplam tutarı 1000den fazla olan siparişler'])
    assert.match(read(phrase)[0].title, /^Yalnızca (?:Tutar|Adet) sütunu [\d.]+’[dt][ae]n büyük olan satırları göster$/, phrase);
});

test('ortalama ve toplam sözcükleri, hücrelerde de geçseler hesap sorar', async () => {
  const shop = contextOf(await open([
    ['Ürün', 'Durum', 'Fiyat', 'Adet'],
    ['Masa', 'İyi', '500', '2'],
    ['Koltuk', 'Ortalama', '300', '3'],
    ['Lamba', 'Kötü', '100', '4'],
    ['Perde', 'Toplam', '200', '5'],
  ]));
  const first = (phrase) => understand(phrase, shop)[0];
  const named = (value) => [{ column: 1, op: 'in', values: [value] }];
  for (const [phrase, ask] of [
    ['ortalama fiyat', { op: 'avg', column: 2 }],
    ['fiyat ortalaması', { op: 'avg', column: 2 }],
    ['toplam adet', { op: 'sum', column: 3 }],
    ['duruma göre toplam adet', { op: 'sum', column: 3, by: 1 }],
    ['toplam olanların toplam adedi', { op: 'sum', column: 3, filters: named('Toplam') }],
  ])
    assert.deepEqual({ ...first(phrase).ask }, ask, phrase);
  for (const phrase of ['durumu ortalama olanlar', 'ortalama olanlar', 'ortalama durumdaki ürünler', 'yalnızca ortalama'])
    assert.equal(first(phrase).title, 'Yalnızca Durum sütunu Ortalama olan satırları göster', phrase);
});

test('toplam satırı komutla çıkar', () => {
  const read = (phrase, totals) => understand(phrase, { ...contexts.orders, totals })[0];
  for (const phrase of ['toplam satırını sil', 'toplam satırını çıkar', 'genel toplam satırını kaldır', 'toplamı sil']) {
    const { title, patch } = read(phrase, [9]);
    assert.equal(title, 'Toplam satırını çıkar', phrase);
    assert.deepEqual([...patch(contexts.orders.options).removed], [9], phrase);
  }
  assert.equal(read('toplam satırlarını sil', [4, 9]).title, 'Toplam satırlarını çıkar');
  assert.notEqual(read('toplam satırını sil', [])?.title, 'Toplam satırını çıkar');
});

// The tests below keep people from losing rows they asked to keep, and from opening cells they asked to hide.
const lines = (text) => open(text.trim().split('\n').map((line) => line.split(';')));
const PEOPLE = await lines(`
Müşteri Adı;Telefon;E-posta;Şehir;Not
Ayşe Yılmaz;0532 123 45 67;ayse@example.com;İzmir;VIP
Mehmet Demir;0533 222 11 00;;Ankara;
Işıl Kaya;;isil@example.com;İzmir;Arandı
Can Aksoy;0537 666 55 44;;İstanbul;VIP`);
const SALES = await lines(`
Müşteri;Şehir;Ürün;Adet;Tutar;Durum
Ayşe Yılmaz;İzmir;Defter;3;150,00;Ödendi
Mehmet Demir;Ankara;Kalem;10;500,00;Ödenmedi
Ali Çelik;İzmir;Defter;5;250,00;İptal edildi
Zeynep Şahin;;Kalem;20;1.000,00;Bekliyor
Can Aksoy;Iğdır;Silgi;;75,25;Ödenmedi
İpek Aydın;Bursa;Çanta;2;;Ödendi
Burak Öztürk;Ankara;Kalem;8;400,00;İade edildi
Selin Koç;İzmir;Çanta;1;625,00;Kısmen ödendi`);
const TEAM = await lines(`
Ad Soyad;Departman;Unvan;Maaş;Çalışıyor
Ayşe Yılmaz;Muhasebe;Uzman;45.000;Evet
Mehmet Demir;Satış;Müdür;80.000;Evet
Işıl Kaya;İnsan Kaynakları;Uzman;48.500;Hayır
Ali Çelik;Satış;Temsilci;38.000;Evet
Can Aksoy;Bilgi İşlem;Uzman;62.000;Hayır
İpek Aydın;Muhasebe;Müdür;75.000;Evet
Burak Öztürk;Satış;Temsilci;40.000;`);
const first = (table, phrase) => understand(phrase, contextOf(table))[0];
/** The names in the first column that are left after a phrase; nothing may be opened on the way. */
async function whoStays(table, phrase) {
  const suggestion = first(table, phrase);
  assert.ok(suggestion, phrase);
  const { next, rows } = await carryOut(table, suggestion);
  const { allowed, allowedColumns, columns } = next.options;
  assert.deepEqual([allowed, allowedColumns.size, columns], [0, 0, table.options.columns], phrase);
  return rows.map(([name]) => name);
}
const namesOf = (table, but = []) => table.memory.slice(1).map(([name]) => name).filter((name) => !but.includes(name));
const changesNothing = (table, phrases) => {
  for (const phrase of phrases)
    assert.deepEqual(understand(phrase, contextOf(table)).filter(({ kind }) => kind === 'change').map(({ title }) => title), [], phrase);
};

test('“telefonu olanlar kalsın” satırları seçer, telefonları açmaz', async () => {
  for (const phrase of [
    'telefonu olanlar kalsın',
    'telefonu bulunanlar kalsın',
    'telefonu kayıtlı olanlar kalsın',
    'telefon numarası olanlar kalsın',
    'telefon bilgisi olanlar kalsın',
    'telefonu olmayanları sil',
    'telefonu bulunmayanları sil',
    'telefonu kayıtlı olmayanları sil',
    'telefon numarası olmayanları sil',
    'telefon numarası boş olanları sil',
    'telefon bilgisi olmayanları çıkar',
  ])
    assert.deepEqual(await whoStays(PEOPLE, phrase), namesOf(PEOPLE, ['Işıl Kaya']), phrase);
  for (const phrase of ['telefon numarası olanları sil', 'telefonu bulunanları sil'])
    assert.deepEqual(await whoStays(PEOPLE, phrase), ['Işıl Kaya'], phrase);
  const PHONE = DETECTORS.find(({ key }) => key === 'phone').flag;
  for (const phrase of ['telefonlar açık kalsın', 'telefonları açık bırak'])
    assert.equal(first(PEOPLE, phrase).patch(PEOPLE.options).allowed, PHONE, phrase);
  // A cell that says it is a value, not a word about the column.
  const state = await lines('Ad;Durum\nAyşe;Kayıtlı\nCan;Silindi\nEce;');
  assert.deepEqual(await whoStays(state, 'durumu kayıtlı olanlar kalsın'), ['Ayşe']);
});

test('yalnızca bazı satırlar için söylenen maskeleme bütün sütuna uygulanmaz', async () => {
  changesNothing(PEOPLE, [
    'izmirdekilerin telefonunu açık bırak',
    'vipler hariç telefonları maskele',
    'izmir dışındaki telefonları gizle',
    'izmir notlarını sil',
  ]);
  // Masking more than was asked for hurts nobody, as long as it is said.
  assert.deepEqual(first(PEOPLE, 'telefonları maskele ama vipler kalsın').unread, ['vipler']);
  changesNothing(TEAM, ['müdürlerin maaşlarını sil', 'müdürler hariç maaşları gizle', 'satış hariç isimleri maskele']);
  assert.deepEqual(await whoStays(PEOPLE, 'izmir müşterilerini sil'), ['Mehmet Demir', 'Can Aksoy']);
  assert.deepEqual(await whoStays(PEOPLE, 'izmir hariç müşterileri sil'), ['Ayşe Yılmaz', 'Işıl Kaya']);
  for (const suggestion of understand('izmir telefonlarını sil', contextOf(PEOPLE)).filter(({ patch }) => patch))
    assert.deepEqual(suggestion.patch(PEOPLE.options).filters, [], suggestion.title);
});

test('Evet ve Hayır yazan sütun başlığındaki fiille sorulur', async () => {
  const count = async (phrase, by = 'count') => {
    const { ask } = first(TEAM, phrase);
    assert.equal(ask.op, by, phrase);
    return (await answer(TEAM, ask)).value;
  };
  assert.equal(await count('kaç kişi çalışıyor'), 4);
  assert.equal(await count('kaç kişi çalışmıyor'), 2);
  assert.equal(await count('çalışmayanların toplam maaşı', 'sum'), 110500);
  assert.equal(await count('çalışanların toplam maaşı', 'sum'), 238000);
  assert.deepEqual(await whoStays(TEAM, 'çalışmayanları sil'), namesOf(TEAM, ['Işıl Kaya', 'Can Aksoy']));
  const paid = await lines('Müşteri;Ödendi\nAyşe Yılmaz;Evet\nCan Aksoy;Hayır\nEce Koç;Evet');
  assert.deepEqual(await whoStays(paid, 'ödenmeyenleri sil'), ['Ayşe Yılmaz', 'Ece Koç']);
  assert.deepEqual(await whoStays(paid, 'ödenenleri sil'), ['Can Aksoy']);
});

test('emir, onunla başlayan bir değere tamamlanmaz', async () => {
  assert.deepEqual(await whoStays(SALES, 'ödenmeyenleri sil'), namesOf(SALES, ['Mehmet Demir', 'Can Aksoy']));
  const places = await lines('Ad;İlçe;Ürün\nAyşe;Silivri;Çıkartma\nCan;Şile;Kalem\nEce;Gebze;Maske');
  assert.deepEqual(await whoStays(places, 'silivri satırlarını sil'), ['Can', 'Ece']);
  assert.deepEqual(await whoStays(places, 'şiledekileri sil'), ['Ayşe', 'Ece']);
  assert.deepEqual(await whoStays(places, 'ürünü maske olanları göster'), ['Ece']);
});

test('“değil” önünde duran sözü geri çevirir', async () => {
  assert.deepEqual(await whoStays(SALES, 'ödenenleri değil ödenmeyenleri sil'), namesOf(SALES, ['Mehmet Demir', 'Can Aksoy']));
  assert.deepEqual(await whoStays(SALES, 'iptalleri değil iadeleri sil'), namesOf(SALES, ['Burak Öztürk']));
  assert.deepEqual(await whoStays(SALES, 'izmir değil ankara kalsın'), ['Mehmet Demir', 'Burak Öztürk']);
});

test('“ama … kalsın” silinecekleri azaltır, ayrı bir iş değildir', async () => {
  for (const phrase of [
    'ankara siparişlerini sil ama ödenmeyenler kalsın',
    'ankara siparişlerini sil, ödenmeyenler kalsın',
    'ankara siparişlerini gizle ama ödenmeyenler görünsün',
    'ödenmeyenler kalsın ama ankara siparişlerini sil',
  ])
    assert.deepEqual(await whoStays(SALES, phrase), namesOf(SALES, ['Burak Öztürk']), phrase);
  assert.deepEqual(await whoStays(SALES, 'iptalleri sil iadeler kalsın'), namesOf(SALES, ['Ali Çelik']));
  changesNothing(SALES, ['ankara siparişlerini sil ama ödenmeyenleri silme']);
  for (const phrase of ['müşterileri maskele ama tutar kalsın', 'müşterileri maskele, tutar kalsın', 'müşteriyi maskele tutar açık kalsın'])
    assert.deepEqual([...first(SALES, phrase).patch(SALES.options).masks.keys()], [0], phrase);
});

test('“hariç” yalnızca adı geçenleri açık bırakır', async () => {
  const two = await lines(`
Müşteri Adı;Yetkili;Telefon;Cep;E-posta;Not
Ayşe Yılmaz;Mehmet Demir;0532 123 45 67;0533 222 11 00;ayse@example.com;Mehmet Demir aradı
Işıl Kaya;Can Aksoy;0535 444 33 22;0536 555 44 33;isil@example.com;Teslim edildi
Ali Çelik;Zeynep Şahin;0537 666 55 44;0538 777 66 55;ali@example.com;Yarın aranacak
Ece Koç;Efe Arslan;0539 888 77 66;0541 999 88 77;ece@example.com;Fatura kesildi`);
  const readable = async (table, phrase) => {
    const { names, rows } = await carryOut(table, first(table, phrase));
    return names.filter((name, i) => rows.some((row) => row[i] && !row[i].includes('[GİZLİ]')));
  };
  for (const [phrase, open_] of [
    ['müşteri adı hariç hepsini maskele', ['Müşteri Adı', 'Not']],
    ['yetkili hariç hepsini maskele', ['Yetkili', 'Not']],
    ['cep hariç hepsini maskele', ['Cep', 'Not']],
    ['ad ve telefon hariç hepsini maskele', ['Müşteri Adı', 'Telefon', 'Not']],
    ['telefonlar hariç hepsini maskele', ['Telefon', 'Cep', 'Not']],
    ['isimler hariç hepsini maskele', ['Müşteri Adı', 'Yetkili', 'Not']],
    ['yalnızca müşteri adı açık kalsın', ['Müşteri Adı', 'Not']],
  ])
    assert.deepEqual(await readable(two, phrase), open_, phrase);
  // Names inside a note cannot be told apart from the names that are to stay, so this is said beforehand.
  assert.equal(first(two, 'müşteri adı hariç hepsini maskele').caution, 'Not sütunundaki kişi adları açık kalabilir.');
  assert.equal(first(two, 'e-posta hariç hepsini maskele').caution, undefined);
  for (const phrase of ['isim ve telefon hariç hepsini maskele', 'telefon ve isim hariç hepsini maskele', 'isim, telefon hariç hepsini maskele', 'isim ve telefon dışındakileri maskele'])
    assert.deepEqual(await readable(PEOPLE, phrase), ['Müşteri Adı', 'Telefon', 'Şehir', 'Not'], phrase);
});

test('en çok satan, en çok adet satılandır', async () => {
  const top = async (phrase) => {
    const { ask } = first(SALES, phrase);
    const { groups: [{ key, value }] } = await answer(SALES, ask);
    return [key, value];
  };
  assert.deepEqual(await top('en çok satan ürün'), ['Kalem', 38]);
  assert.deepEqual(await top('en çok satılan ürün'), ['Kalem', 38]);
  assert.deepEqual(await top('en az satan ürün'), ['Çanta', 3]);
  assert.equal(first(tables.orders, 'en çok sipariş veren müşteri').ask.column, 1);
  assert.equal(first(tables.orders, 'en çok hangi şehirden sipariş gelmiş').ask.column, ORDERS[0].indexOf('Şehir'));
});

test('“sütununun adını” başlığı anlatır, Ad sütununu değil', async () => {
  const table = await lines('Ad;Tutar\nAyşe;10\nCan;20');
  assert.equal(first(table, 'tutar sütununun adını fiyat yap').title, 'Tutar sütununun adını “fiyat” yap');
  assert.equal(first(table, 'ad sütununun adını isim yap').title, 'Ad sütununun adını “isim” yap');
  assert.equal(first(table, 'adı maskele').title, 'Ad sütununu maskele');
});
