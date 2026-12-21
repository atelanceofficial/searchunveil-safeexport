// Run against the portable build by default. STUDIO_URL also exercises
// real, same-origin reader downloads or WebKit's file:// implementation.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { chromium, webkit } from 'playwright-core';
import { dataFile, docx, image, pdf, workbook, xml, zip } from './fixtures.mjs';
import { parseTable } from '../studio/import.js';

const engine = process.env.WEBKIT_PATH ? webkit : chromium;
const browser = await engine.launch({
  executablePath: process.env.WEBKIT_PATH || process.env.CHROMIUM_PATH || '/usr/bin/chromium',
});
const url = process.env.STUDIO_URL || 'https://offline.test/';
const network = !!process.env.STUDIO_URL && !url.startsWith('file:');
const files = Object.values(JSON.parse(await readFile('dist/readers.json', 'utf8')));
const allowed = new Set([url, ...(network ? files.map((path) => new URL(path, url).href) : [])]);
const errors = [],
  requested = new Set();
let count = 0;
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  locale: 'tr-TR',
  reducedMotion: 'reduce',
  hasTouch: true,
});
page.setDefaultTimeout(12500);
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text().slice(0, 200));
});
page.on('request', (req) => {
  if (/^(blob:|data:)/.test(req.url())) return;
  if (!allowed.has(req.url()) || req.method() !== 'GET' || req.postData() != null)
    errors.push('Unexpected request ' + req.method() + ' ' + req.url().slice(0, 120));
  requested.add(req.url());
});
const click = (selector) => page.locator(selector).click();
const text = (selector) => page.locator(selector).textContent();
const wait = (selector) => page.locator(selector).waitFor();
async function fresh() {
  await page.goto(url);
  await wait('tbody tr:first-child');
  assert.equal(await page.getAttribute('#file', 'accept'), null);
}
async function open(file) {
  count++;
  await fresh();
  await page.setInputFiles('#file', file);
}
async function ready(name) {
  await page.waitForFunction((expected) => {
    const $ = (s) => document.querySelector(s);
    return !$('#modal').open && !$('#work').open && $('#source').textContent === expected && $('tbody tr');
  }, name);
}
async function download(selector = '#download') {
  const [file] = await Promise.all([page.waitForEvent('download'), click(selector)]);
  return { name: file.suggestedFilename(), body: await readFile(await file.path()) };
}
async function csv() {
  const { body } = await download();
  return parseTable(body.toString('utf8'), ',');
}
async function expectRows(file, expected) {
  await open(file);
  await ready(file.name);
  assert.deepEqual(await csv(), expected, file.name);
}
try {
  if (!process.env.STUDIO_URL) {
    await page.route(/^https?:/, (r) =>
      r.request().url() === url
        ? r.fulfill({ contentType: 'text/html', path: 'dist/SafeExport.html' })
        : r.abort(),
    );
  }
  await fresh();
  assert.deepEqual([...requested], [url]);
  await click('#help');
  if (network) {
    const result = await download('#offline');
    assert.equal(result.name, 'SafeExport.html');
    assert.ok(result.body.equals(await readFile('dist/SafeExport.html')));
  } else assert.equal(await page.locator('#offline').count(), 0);
  await click('#close');
  await click('#merge');
  assert.equal(await page.getAttribute('#merge-files', 'accept'), null);
  await click('#cancel');

  const cities = [
    ['İl', 'Kod'],
    ['İzmir', '001'],
  ];
  await expectRows(dataFile('uzantısız', 'İl;Kod\nİzmir;001'), cities);
  await expectRows(dataFile('rapor.PSV', 'İl|Kod\nİzmir|001'), cities);
  await expectRows(dataFile('yeniden.log', 'İl|Kod\nİzmir|001'), [['İl|Kod'], ['İzmir|001']]);
  await click('#source-details');
  await page.selectOption('#file-action', 'table');
  await page.selectOption('#source-delimiter', '|');
  await click('#confirm');
  await ready('yeniden.log');
  assert.deepEqual(await csv(), cities);
  await click('#source-details');
  assert.equal(await page.inputValue('#source-delimiter'), '|');
  await click('#cancel');
  const damaged = dataFile('eksik.csv', 'İl,Kod\r\n"İzmir,001');
  await open(damaged);
  await wait('#content textarea');
  await page.locator('#content textarea').fill('İl;Kod\nİzmir;001');
  await page.selectOption('#content select', ';');
  await click('#confirm');
  await ready(damaged.name);
  assert.deepEqual(await csv(), cities);
  await click('#source-details');
  assert.equal(await page.inputValue('#source-delimiter'), ';');
  assert.ok((await download('#original-file')).body.equals(damaged.buffer));
  await click('#cancel');
  assert.deepEqual(await csv(), cities);
  await expectRows(dataFile('UTF16.dat', Buffer.from('\ufeffİl\tKod\nİzmir\t001', 'utf16le')), cities);
  await expectRows(dataFile('metin.log', '[saat] selam\n"alıntı\nson, örnek'), [
    ['[saat] selam'],
    ['"alıntı'],
    ['son, örnek'],
  ]);
  await expectRows(dataFile('markup.html', '<script>window.INJECTED=1</script>\n=command'), [
    ['<script>window.INJECTED=1</script>'],
    ["'=command"],
  ]);
  assert.equal(await page.evaluate(() => window.INJECTED), undefined);

  const bookRows = [
    ['İl', 'Kod', 'Not'],
    ['İzmir', '001', "'=3+4"],
    ['Ankara', '002', 'arda@example.test'],
  ];
  for (const type of ['xlsx', 'xls', 'xlsb', 'ods'])
    await expectRows(dataFile('kitap.' + type, workbook(type)), bookRows);
  await expectRows(
    dataFile(
      'kimlik.json',
      '[{"ad":"Ali","id":99999999999999999999,"nesne":{"i":1}},{"ad":"Ece","not":"=5"}]',
    ),
    [
      ['ad', 'id', 'nesne', 'not'],
      ['Ali', '99999999999999999999', '{"i":1}', ''],
      ['Ece', '', '', "'=5"],
    ],
  );
  await expectRows(dataFile('veri.ndjson', '{"ad":"Ada"}\r\n\n{"no":2,"ad":"Bora"}'), [
    ['ad', 'no'],
    ['Ada', ''],
    ['Bora', '2'],
  ]);
  await expectRows(dataFile('sayfa.json', '[["İl","Kod"],["İzmir","001"]]'), cities);
  await expectRows(dataFile('kayit.xml', xml), [
    ["'@id", 'Ad', 'Not'],
    ['001', 'İpek', 'selam'],
    ['002', 'Öykü', "'=2"],
  ]);
  await expectRows(dataFile('sayfa.pdf', pdf()), [
    ['Sayfa', 'Metin'],
    ['1', 'Hello Atelance'],
  ]);
  await expectRows(dataFile('metin.docx', await docx()), [
    ['Paragraf', 'Metin'],
    ['1', 'Merhaba Çağrı & İpek'],
    ['2', "'=12"],
  ]);
  await expectRows(
    dataFile(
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
  await expectRows(
    dataFile(
      'a.odt',
      await zip({
        mimetype: 'application/vnd.oasis.opendocument.text',
        'content.xml': '<r><text:p>Bir<text:s/>iki</text:p></r>',
      }),
    ),
    [
      ['Paragraf', 'Metin'],
      ['1', 'Bir iki'],
    ],
  );
  await open(dataFile('paket.zip', await zip({ 'a.md': 'selam', 'b/c.txt': 'hello' })));
  await wait('#section-choice');
  await click('#confirm');
  await ready('paket.zip');
  const archive = await csv();
  assert.deepEqual(
    archive.slice(1).map((r) => r.slice(0, 2)),
    [
      ['a.md', '5'],
      ['b/c.txt', '5'],
    ],
  );
  await click('#source-details');
  await page.selectOption('#section-choice', '1');
  await click('#confirm');
  await ready('paket.zip');
  assert.deepEqual(await csv(), [['hello']]);

  const gz = dataFile('veri.csv.gz', gzipSync('İl,Kod\nİzmir,001'));
  await open(gz);
  await wait('#section-choice');
  await click('#confirm');
  await ready(gz.name);
  assert.deepEqual(await csv(), cities);
  const archiveFile = dataFile(
    'mart.zip',
    await zip({ 'notlar/a.csv': 'Kod;İl\n202;Van', 'özel.exe': 'gizli' }),
  );
  await open([gz, archiveFile]);
  await wait('.merge-list select[aria-label="mart.zip bölüm"]');
  await page.selectOption('.merge-list select[aria-label="veri.csv.gz bölüm"]', '0');
  await page.selectOption('.merge-list select[aria-label="mart.zip bölüm"]', '1');
  await wait('#confirm:enabled');
  await click('#confirm');
  await ready('birlesik.csv');
  assert.deepEqual(await csv(), [...cities, ['Van', '202']]);
  await open(dataFile('bozuk.gz', gz.buffer.subarray(0, 12)));
  await wait('#section-choice');
  await click('#confirm');
  await wait('#error:not([hidden])');
  assert.equal(await text('#source'), 'trafik-raporu.csv');
  await page.selectOption('#section-choice', 'inventory');
  await click('#confirm');
  await ready('bozuk.gz');
  assert.equal((await csv())[1][3], '12');

  const multi = dataFile('dönemler.xlsx', workbook('xlsx', true));
  await open(multi);
  await wait('#section-choice');
  assert.deepEqual(await page.locator('#section-choice optgroup:first-child option').allTextContents(), [
    'Ocak',
    'Şubat',
  ]);
  await page.selectOption('#section-choice', '1');
  await click('#confirm');
  await ready(multi.name);
  assert.deepEqual(await csv(), bookRows);
  await click('#source-details');
  assert.equal(await page.inputValue('#section-choice'), '1');
  await page.selectOption('#section-choice', '0');
  await click('#confirm');
  await ready(multi.name);
  assert.match(await text('tbody'), /Bursa/);
  await click('#merge');
  await click('#merge-current');
  await click('#list-files');
  await click('#confirm');
  await ready('dosya-listesi.csv');
  assert.equal((await csv())[1][3], String(multi.buffer.length));

  await open(dataFile('gruplar.json', '{"tr":[{"il":"Van"}],"it":[{"il":"Roma"}]}'));
  await wait('#section-choice');
  await page.selectOption('#section-choice', '1');
  await click('#confirm');
  await ready('gruplar.json');
  assert.deepEqual(await csv(), [['il'], ['Roma']]);

  await open(dataFile('tarama.pdf', pdf('')));
  await wait('#file-action');
  assert.match(await text('#content'), /seçilebilir metin/);
  await click('#confirm');
  await ready('tarama.pdf');
  assert.equal((await csv())[1][0], 'tarama.pdf');
  for (const file of [
    dataFile('bozuk.xlsx', Buffer.from('PK\x03\x04invalid')),
    dataFile('bozuk.json', '[{"a":'),
    dataFile('veri.xml', '<?xml version="1.0"?><!DOCTYPE root><root><child>value</child></root>'),
    dataFile('boş', ''),
  ]) {
    await open(file);
    await wait('#file-action');
    assert.equal(await page.inputValue('#file-action'), 'inventory');
    await click('#confirm');
    await ready(file.name);
    assert.equal((await csv())[1][3], String(file.buffer.length));
  }

  const binary = dataFile(
    'rastgele.Ω',
    Buffer.from(Array.from({ length: 601 }, (_, i) => i % 256)),
    'text/html',
  );
  await page.setViewportSize({ width: 320, height: 640 });
  await open(binary);
  await wait('.source-preview pre');
  assert.ok(
    await page.locator('.source-card').evaluate((card) => {
      const icon = card.querySelector('.file-icon');
      return (
        icon.getBoundingClientRect().width > 0 &&
        card.scrollWidth <= card.clientWidth &&
        [...icon.querySelectorAll('[fill^="url"]')].every((shape) =>
          icon.querySelector(shape.getAttribute('fill').slice(4, -1)),
        )
      );
    }),
    'The source card must work independently of the hidden mobile toolbar icon',
  );
  const copy = await download('#original-file');
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(copy.body.equals(binary.buffer));
  assert.equal(copy.name, binary.name);
  await page.selectOption('#file-action', 'hex');
  await click('#confirm');
  await ready(binary.name);
  const raw = await csv();
  assert.deepEqual(raw[0], ['Offset', 'Hex']);
  assert.deepEqual(
    raw.slice(1).map((row) => Number(row[0])),
    [0, 128, 256, 384, 512],
  );
  assert.ok(
    Buffer.concat(raw.slice(1).map((row) => Buffer.from(row[1].slice(2), 'hex'))).equals(binary.buffer),
  );
  const picture = dataFile('foto.unknown', image);
  await page.setInputFiles('#file', picture);
  await wait('.source-preview img');
  await page.waitForFunction(() => document.querySelector('.source-preview img')?.naturalWidth === 1);
  await click('#cancel');
  assert.equal(await text('#source'), binary.name);
  await page.setInputFiles('#file', dataFile('a.csv', 'a,b\n1,2'));
  await wait('#modal[open]');
  await click('#cancel');
  assert.equal(await text('#source'), binary.name);

  await open(dataFile('eski.txt', Buffer.from([0xdd, 0xfe, 0xfd, 0xf0, 0xfd])));
  await page.selectOption('#file-action', 'lines');
  await page.selectOption('#source-encoding', 'windows-1254');
  await click('#confirm');
  await ready('eski.txt');
  assert.deepEqual(await csv(), [['İşığı']]);
  await click('#source-details');
  assert.equal(await page.inputValue('#source-encoding'), 'windows-1254');
  await click('#cancel');

  await open([
    dataFile('a.log', '\ufeffBirinci satır\nİkinci satır'),
    dataFile('b.log', '\ufeffÜçüncü satır'),
  ]);
  await wait('#confirm:enabled');
  await click('#confirm');
  await ready('birlesik.csv');
  assert.deepEqual(await csv(), [['Metin'], ['Birinci satır'], ['İkinci satır'], ['Üçüncü satır']]);

  await open([picture, binary, dataFile('=rapor.txt', 'test')]);
  await wait('#list-files[aria-pressed="true"]');
  await click('#confirm');
  await ready('dosya-listesi.csv');
  assert.deepEqual(
    (await csv()).slice(1).map((r) => r[0]),
    [picture.name, binary.name, "'=rapor.txt"],
  );

  await open([
    multi,
    dataFile('il.csv', 'Kod,Not,İl\n099,kayıt,Van'),
    dataFile('liste.json', '[{"İl":"Muş","Kod":42,"Not":"x"}]'),
  ]);
  await wait('.merge-list select[aria-label="dönemler.xlsx bölüm"]');
  await page.selectOption('.merge-list select[aria-label="dönemler.xlsx bölüm"]', '1');
  await wait('#confirm:enabled');
  await click('#confirm');
  await ready('birlesik.csv');
  assert.deepEqual(await csv(), [...bookRows, ['Van', '099', 'kayıt'], ['Muş', '42', 'x']]);

  for (const type of ['paste', 'drop']) {
    await fresh();
    await page.evaluate((type) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array([0, 1, 2])], type + '.other'));
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, type === 'paste' ? 'clipboardData' : 'dataTransfer', { value: dt });
      document.dispatchEvent(event);
    }, type);
    await wait('#file-action');
    await click('#confirm');
    await ready(type + '.other');
    assert.equal((await csv())[1][3], '3');
  }
  assert.deepEqual(errors, []);
  if (network) for (const path of files) assert.ok(requested.has(new URL(path, url).href), path);
  console.log('Passed ' + count + ' file workflows, clipboard and drop at ' + url);
} catch (error) {
  console.error(
    'Workflow',
    count,
    (await text('#source')).slice(0, 80),
    (await text('#content')).slice(0, 300),
    (await text('#error')).slice(0, 160),
    errors.slice(0, 3),
  );
  throw error;
} finally {
  await browser.close();
}
