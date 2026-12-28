// Word, PowerPoint and OpenDocument: words, tables, and what a document holds without showing it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { zip } from './support/fixtures.mjs';
import { open } from './support/reader.mjs';

const p = (text, own = '') => `<w:p><w:r>${own}<w:t>${text}</w:t></w:r></w:p>`;
const word = (body, more) => zip({ 'word/document.xml': `<w:document xmlns:w="w"><w:body>${body}</w:body></w:document>`, ...more });
const table = (rows) => `<w:tbl>${rows.map((row) => `<w:tr>${row.map((own) => (own.startsWith?.('<') ? own : `<w:tc>${p(own)}</w:tc>`)).join('')}</w:tr>`).join('')}</w:tbl>`;
const odt = (body, styles = '') => zip({ mimetype: 'application/vnd.oasis.opendocument.text', 'content.xml': `<r><s>${styles}</s><b>${body}</b></r>` });
const LIST = [['Ad', 'Tutar'], ['Ali', '1.250,50'], ['Ayşe', '300,00']];

test('a document that is one table opens as this table', async () => {
  assert.deepEqual(await open(await word(table(LIST)), 'liste.docx'), LIST);
  const rows = LIST.map((row) => `<table:table-row>${row.map((text) => `<table:table-cell><text:p>${text}</text:p></table:table-cell>`).join('')}</table:table-row>`).join('');
  assert.deepEqual(await open(await odt(`<table:table>${rows}</table:table>`), 'liste.odt'), LIST);
  const slide = `<p:sld><a:tbl>${LIST.map((row) => `<a:tr>${row.map((text) => `<a:tc><a:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p></a:txBody></a:tc>`).join('')}</a:tr>`).join('')}</a:tbl></p:sld>`;
  assert.deepEqual(await open(await zip({ 'ppt/slides/slide1.xml': slide }), 'liste.pptx'), LIST);
});

test('words and tables of one document are a question', async () => {
  const letter = await word(p('Sayın yetkili, istediğiniz liste aşağıdadır.') + table(LIST) + p('Saygılarımızla') + table([['Not', 'Tarih'], ['Ödendi', '03.11.2025']]));
  const choices = ['Belgenin metni (12 paragraf)', 'Tablo 1 (2 satır, 2 sütun)', 'Tablo 2 (1 satır, 2 sütun)', 'Bütün tablolar, alt alta'];
  assert.deepEqual(await open(letter, 'mektup.docx'), { choices, choice: 0 });
  assert.deepEqual(await open(letter, 'mektup.docx', 1), { rows: LIST, notes: ['tablonun dışındaki yazılar alınmadı'] });
  assert.equal((await open(letter, 'mektup.docx', 3)).rows.length, 5);
  const words = await open(letter, 'mektup.docx', 0);
  assert.deepEqual([words.length, words[0], words[1], words[2]], [13, ['Paragraf', 'Metin'], ['1', 'Sayın yetkili, istediğiniz liste aşağıdadır.'], ['2', 'Ad']]);
  // Mostly a table: then this is what somebody wants.
  assert.equal((await open(await word(p('Liste') + table(LIST)), 'liste.docx')).choice, 1);
  // A frame around some words is no table.
  assert.deepEqual(await open(await word(p('Bir') + table([['Çerçeve']])), 'bir.docx'), [['Paragraf', 'Metin'], ['1', 'Bir'], ['2', 'Çerçeve']]);
});

test('merged cells and tables inside of cells keep every value in its column', async () => {
  const wide = `<w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>${p('Toplam')}</w:tc>`;
  const inner = `<w:tc>${p('Dış')}${table([['iç', '1'], ['alt', '2']])}</w:tc>`;
  const rows = [['Ad', 'Şehir', 'Tutar'], ['Ali', inner, '5'], [wide, '5']];
  const asked = await open(await word(table(rows)), 'a.docx');
  assert.deepEqual(asked.choices.slice(1), ['Tablo 1 (2 satır, 3 sütun)', 'Tablo 2 (1 satır, 2 sütun)', 'Bütün tablolar, alt alta']);
  assert.deepEqual(await open(await word(table(rows)), 'a.docx', 1), [['Ad', 'Şehir', 'Tutar'], ['Ali', 'Dış\niç\n1\nalt\n2', '5'], ['Toplam', '', '5']]);
  const cell = (text, own = '') => `<table:table-cell${own}><text:p>${text}</text:p></table:table-cell>`;
  const spread = `<table:table><table:table-row>${cell('Ad')}${cell('Ay')}${cell('Tutar')}</table:table-row><table:table-row>${cell('Toplam', ' table:number-columns-spanned="2"')}<table:covered-table-cell/>${cell('5')}</table:table-row></table:table>`;
  assert.deepEqual(await open(await odt(spread), 'a.odt'), [['Ad', 'Ay', 'Tutar'], ['Toplam', '', '5']]);
});

test('a merged cell of a document names all of its rows', async () => {
  const rows = [['Şube', 'Ürün', 'Tutar'], ['Van', 'Masa', '100'], ['Van', 'Lamba', '200'], ['Muş', 'Halı', '50']];
  const expected = { rows, notes: ['Birleşik hücrelerin yazısı kapladığı her satıra yazıldı.'] };
  const first = `<w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr>${p('Van')}</w:tc>`;
  const below = '<w:tc><w:tcPr><w:vMerge/></w:tcPr><w:p/></w:tc>';
  assert.deepEqual(await open(await word(table([rows[0], [first, 'Masa', '100'], [below, 'Lamba', '200'], rows[3]])), 'a.docx'), expected);
  const cell = (text, own = '') => `<table:table-cell${own}><text:p>${text}</text:p></table:table-cell>`;
  const covered = [rows[0].map((text) => cell(text)), [cell('Van', ' table:number-rows-spanned="2"'), cell('Masa'), cell('100')], ['<table:covered-table-cell/>', cell('Lamba'), cell('200')], rows[3].map((text) => cell(text))];
  assert.deepEqual(await open(await odt(`<table:table>${covered.map((row) => `<table:table-row>${row.join('')}</table:table-row>`).join('')}</table:table>`), 'a.odt'), expected);
  const box = (text, own = '') => `<a:tc${own}><a:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p></a:txBody></a:tc>`;
  const slide = [rows[0].map((text) => box(text)), [box('Van', ' rowSpan="2"'), box('Masa'), box('100')], ['<a:tc vMerge="1"><a:txBody><a:p/></a:txBody></a:tc>', box('Lamba'), box('200')], rows[3].map((text) => box(text))];
  assert.deepEqual(await open(await zip({ 'ppt/slides/slide1.xml': `<p:sld><a:tbl>${slide.map((row) => `<a:tr>${row.join('')}</a:tr>`).join('')}</a:tbl></p:sld>` }), 'a.pptx'), expected);
});

test('deleted, hidden and doubled words stay out, and it is told', async () => {
  const box = `<w:txbxContent>${p('Toplam 1.250,00')}</w:txbxContent>`;
  const body = [
    p('Giriş'),
    `<w:p><w:r><mc:AlternateContent><mc:Choice><wps:txbx>${box}</wps:txbx></mc:Choice><mc:Fallback><v:textbox>${box}</v:textbox></mc:Fallback></mc:AlternateContent></w:r></w:p>`,
    p('GİZLİ 10000000146', '<w:rPr><w:vanish/></w:rPr>'),
    p('Açık', '<w:rPr><w:vanish w:val="0"/></w:rPr>'),
    '<w:p><w:del><w:r><w:delText>silinmiş</w:delText></w:r></w:del><w:moveFrom><w:r><w:t>taşınmış</w:t></w:r></w:moveFrom><w:r><w:t>kalan</w:t></w:r></w:p>',
  ].join('');
  assert.deepEqual(await open(await word(body, { 'word/footnotes.xml': `<w:footnotes xmlns:w="w">${p('Dipnot')}</w:footnotes>` }), 'a.docx'), {
    rows: [['Paragraf', 'Metin'], ['1', 'Giriş'], ['2', 'Toplam 1.250,00'], ['3', 'Açık'], ['4', 'kalan']],
    notes: ['Belgenin gizli metinleri alınmadı.', 'Belgenin dipnotları alınmadı.'],
  });

  const tracked = '<text:tracked-changes><text:changed-region><text:deletion><text:p>silinmiş</text:p></text:deletion></text:changed-region></text:tracked-changes>';
  const note = '<text:note><text:note-citation>1</text:note-citation><text:note-body><text:p>Dipnot</text:p></text:note-body></text:note>';
  const styles = '<style:style style:name="T1"><style:text-properties text:display="none"/></style:style><style:style style:name="T2"><style:text-properties/></style:style>';
  const text = `${tracked}<text:p>Tutar 1.250,00${note}</text:p><text:p>Kalan <office:annotation><text:p>yorum</text:p></office:annotation><text:span text:style-name="T1">gizli </text:span><text:span text:style-name="T2">metin</text:span></text:p><text:section text:display="none"><text:p>bölüm</text:p></text:section>`;
  assert.deepEqual(await open(await odt(text, styles), 'a.odt'), {
    rows: [['Paragraf', 'Metin'], ['1', 'Tutar 1.250,00\nDipnot'], ['2', 'Kalan metin']],
    notes: ['Belgenin gizli metinleri alınmadı.', 'silinmiş metinler ve yorumlar alınmadı'],
  });
});

test('slides that are not shown come as hidden rows', async () => {
  const slide = (text, own = '') => `<p:sld${own}><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:sld>`;
  const rows = [['Slayt', 'Metin'], ['1', 'Bir'], ['2', 'İki']];
  assert.deepEqual(await open(await zip({ 'ppt/slides/slide1.xml': slide('Bir'), 'ppt/slides/slide2.xml': slide('İki', ' show="0"') }), 'a.pptx'), { rows, hidden: { rows: [2], columns: [] } });
  const style = '<style:style style:name="dp2"><style:drawing-page-properties presentation:visibility="hidden"/></style:style>';
  const page = (text, name) => `<draw:page draw:style-name="${name}"><text:p>${text}</text:p><presentation:notes><text:p>not</text:p></presentation:notes></draw:page>`;
  const show = await zip({ mimetype: 'application/vnd.oasis.opendocument.presentation', 'content.xml': `<r>${style}${page('Bir', 'dp1')}${page('İki', 'dp2')}</r>` });
  assert.deepEqual(await open(show, 'a.odp'), { rows, hidden: { rows: [2], columns: [] }, notes: ['konuşmacı notları alınmadı'] });
});
