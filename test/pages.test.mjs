import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import vm from 'node:vm';
import { bundleScript } from '../scripts/build.mjs';

const source = resolve(import.meta.dirname, '../app');

/** The build's own import schemes only exist inside a bundle. */
async function loadPages() {
  const folder = await mkdtemp(join(tmpdir(), 'pages-'));
  const entry = join(folder, 'entry.js');
  const from = (names, path) => `import { ${names} } from ${JSON.stringify(join(source, path))};\n`;
  await writeFile(
    entry,
    from('page, escapeHtml', 'pages/shell.js') +
      from('vaultPage', 'pages/vault.js') +
      from('certificatePage', 'pages/certificate.js') +
      from('sealSvg', 'ui/body/seal.js') +
      from('savedName, plainName, nameParts', 'pages/text.js') +
      'globalThis.pages = { page, escapeHtml, vaultPage, certificatePage, sealSvg, savedName, plainName, nameParts };',
  );
  const { code } = await bundleScript(entry);
  await rm(folder, { recursive: true });
  vm.runInThisContext(code);
  return globalThis.pages;
}
const { page, escapeHtml, vaultPage, certificatePage, sealSvg, savedName, plainName, nameParts } = await loadPages();

const sha256 = createHash('sha256').update('dosya').digest('hex');
const svg = sealSvg({ sha256 });
const fontCss = "@font-face{font-family:'Atelance Text';src:url(data:font/woff2;base64,AAAA) format('woff2')}";
const header = JSON.stringify({ v: 1, cipher: 'AES-256-GCM', iterations: 1000000, salt: 'a"b', nonce: '', piece: 9 });
const HOSTILE = '</script><img src=x onerror=alert(1)>"\'&<!--';
const vault = (more = {}) =>
  vaultPage({ sealed: { header, about: 'QUJD', body: ['QUFB', 'QkJC'] }, hint: '', size: 6, svg, fontCss, ...more });
const certificate = (more = {}) =>
  certificatePage({
    file: { name: 'satışlar.csv', size: 1234567, sha256, format: 'CSV' },
    table: { rows: 12480, columns: 9 },
    steps: ['3 sütun çıkarıldı.'],
    notes: [],
    when: new Date('2026-12-26T09:05:00Z'),
    svg,
    fontCss,
    ...more,
  });

const hashOf = (text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
const contents = (html, tag) => [...html.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => m[1]);
const directive = (html, name) => new RegExp(`${name} ([^;"]*)`).exec(html)[1].split(' ');

test('escapes everything HTML gives a meaning to', () => {
  assert.equal(escapeHtml(`<a b="c" d='e'>&`), '&lt;a b=&quot;c&quot; d=&#39;e&#39;&gt;&amp;');
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(0), '0');
});

test('the policy names exactly the inline parts of the page', () => {
  for (const parts of [vault(), certificate()]) {
    const html = parts.join('');
    const scripts = contents(html, 'script');
    const styles = contents(html, 'style');
    assert.equal(scripts.length, 2);
    assert.equal(styles.length, 3);
    assert.deepEqual(directive(html, 'script-src'), scripts.map(hashOf));
    assert.deepEqual(directive(html, 'style-src'), styles.map(hashOf));
    assert.match(html, /default-src 'none'; img-src data:; font-src data:;/);
    assert.match(html, /base-uri 'none'; form-action 'none'; require-trusted-types-for 'script'; trusted-types 'none'/);
    assert.doesNotMatch(html, /unsafe|\son[a-z]+=|\sstyle=/);
  }
});

test('closing tags and comment openers cannot end a script early', () => {
  const parts = page({
    title: HOSTILE,
    description: HOSTILE,
    styles: ['a::before{content:"</style>"}\r\n'],
    scripts: ['x("</script><!--")\r\ny()'],
    body: '',
  });
  const html = parts.join('');
  const own = contents(html, 'script')[1];
  assert.equal(own, 'x("<\\/script><\\!--")\ny()');
  assert.ok(directive(html, 'script-src').includes(hashOf(own)));
  assert.ok(directive(html, 'style-src').includes(hashOf(contents(html, 'style')[0])));
  assert.ok(html.includes(`<title>${escapeHtml(HOSTILE)}</title>`));
  assert.doesNotMatch(html, /<img/);
});

test('names, notes and steps stay text', () => {
  const file = { name: HOSTILE, size: 1, sha256, format: HOSTILE };
  const pages = [vault({ hint: HOSTILE }), certificate({ file, steps: [HOSTILE], notes: [HOSTILE] })];
  for (const parts of pages) {
    const html = parts.join('');
    assert.doesNotMatch(html, /<img/);
    assert.ok(html.includes('&lt;/script&gt;&lt;img'));
  }
});

test('there is no address in either document', () => {
  for (const parts of [vault(), certificate()]) assert.doesNotMatch(parts.join(''), /https?:|\/\/www|xmlns/i);
});

test('encrypted pieces keep their own strings, after the scripts', () => {
  const body = ['QUFB'.repeat(1000), 'QkJC'.repeat(1000)];
  const parts = vault({ sealed: { header, about: 'QUJD', body } });
  assert.ok(Array.isArray(parts));
  for (const piece of body) assert.equal(parts.filter((part) => part === piece).length, 1);
  const script = parts.findLastIndex((part) => part.includes('<script>'));
  assert.ok(parts.indexOf(body[0]) > script);
});

test('the locked page repeats the header exactly and reads the strength from it', () => {
  const html = vault().join('');
  assert.ok(html.includes(`data-header="${escapeHtml(header)}"`));
  assert.match(html, /AES-256-GCM/);
  assert.match(html, /1\.000\.000 tur/);
  assert.doesNotMatch(html, /Göndericinin notu/);
  assert.match(vault({ hint: 'Doğum yeriniz' }).join(''), /Göndericinin notu/);
});

test('the certificate shows the facts in Turkish', () => {
  const html = certificate().join('');
  assert.match(html, /1,2 MB \(1\.234\.567 bayt\)/);
  assert.match(html, /12\.480 satır, 9 sütun/);
  assert.match(html, /26 Aralık 2026 Cumartesi/);
  const groups = sha256.match(/.{8}/g).map((group) => `<span>${group}</span>`);
  assert.ok(html.includes(groups.join('<wbr>')));
});

test('terminal commands cannot be turned into other commands by a file name', () => {
  const html = (name) => certificate({ file: { name, size: 1, sha256, format: 'CSV' } }).join('');
  assert.ok(html("a'; rm -rf ~; '").includes(escapeHtml(`shasum -a 256 'a'\\''; rm -rf ~; '\\'''`)));
  assert.ok(html('-c.csv').includes(escapeHtml("shasum -a 256 './-c.csv'")));
  for (const name of ['a"&calc.csv', '$(calc).csv', '%TEMP%.csv', '`calc`.csv', 'a”; calc; “.csv', 'a„; calc.csv'])
    assert.ok(html(name).includes(escapeHtml('certutil -hashfile "dosya" SHA256')));
});

test('names lose direction marks, and long ones keep their extension', () => {
  assert.equal(plainName('rapor\u202Evsc.exe\n'), 'raporvsc.exe');
  assert.equal(plainName(''), 'dosya');
  assert.equal(savedName('../a:b?.csv'), '.._a_b_.csv');
  assert.match(savedName('ş'.repeat(400) + '.xlsx'), /^ş{145}\.xlsx$/);
});

test('names break after a separator and lose nothing', () => {
  assert.deepEqual(nameParts('satış_2026-son.csv'), ['satış_', '2026-', 'son.csv']);
  for (const name of ['dosya', '.gizli', 'a__b..c', '-']) assert.equal(nameParts(name).join(''), name);
});

test('a table without changes says so, beside what the format did to it', () => {
  const html = certificate({ steps: [], notes: ['3 hücrede formül etkisiz yapıldı.'] }).join('');
  assert.match(html, /Tabloda değişiklik yapılmadı\./);
  assert.match(html, /3 hücrede formül etkisiz yapıldı\./);
});
