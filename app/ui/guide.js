// The guide, and what "on this device" means.
import { version } from '../../package.json';
import { $, h, icon, toggle } from './dom.js';
import { KEY, keyText } from './command.js';
import { closePopover, modal, narrow, popover, toast } from './layers.js';

const SOURCE = 'https://github.com/atelanceofficial/searchunveil-safeexport';
const link = (text) => h('a', { href: SOURCE, target: '_blank', rel: 'noopener noreferrer', class: 'link' }, text);
/** Opened from a web address, the page can be kept as a file. */
const served = location.protocol.startsWith('http');

const parts = () => [
  [
    'Dosyanızı açın',
    'Dosya seçin, sürükleyip bırakın ya da kopyaladığınız tabloyu yapıştırın. Excel, CSV, JSON, XML, PDF ve Word belgeleri okunur. PDF satır satır açılır, sütunlara ayrılmaz. Okunamayan dosyaların yalnızca adı, boyutu ve tarihi listelenir. Sütun başlıkları aynı olan dosyaları tek tabloda birleştirebilirsiniz.',
  ],
  [
    'Ne istediğinizi yazın',
    'Üstteki satıra günlük Türkçeyle yazın: “telefonları maskele”, “Google satırları kalsın”, “ziyaretçiye göre sırala”, “Ziyaretçi toplamı”. Ne olacağını, siz onaylamadan önce görürsünüz.',
  ],
  [
    'Kişisel verileri maskeleyin',
    `Turuncu hücrelerde kişisel veri görünüyor. Hepsini birden ya da tek tek maskeleyin. Sıralamak, süzmek veya adını değiştirmek için sütun başlığına ${narrow.matches ? 'dokunun' : 'tıklayın'}. ${narrow.matches ? 'Bir değeri düzeltmek için satırına dokunun.' : 'Bir değeri düzeltmek için hücresine çift tıklayın.'}`,
  ],
  [
    'Kopyanızı indirin',
    'Excel, CSV ve JSON dosyaları kendi biçiminde, PDF ve Word belgeleri Excel, XML dosyaları CSV olarak iner. Alttaki satırdan başka bir biçim de seçebilirsiniz: CSV, Excel, JSON, SQL, Markdown ya da web sayfası. Excel, CSV dosyasını sütunlara ayırmıyorsa ayırıcıyı noktalı virgül yapın. İsterseniz kopyayı parolayla kilitleyin. Dosyanızın aslı hiç değişmez.',
  ],
  [
    'Ayarlarınızı saklayın',
    'Yaptığınız ayarları tarif olarak kaydedin. Aynı sütunları olan yeni bir dosyayı bu tarifle tek adımda hazırlayın.',
  ],
];

export function openGuide() {
  const keys = [
    [[KEY], 'Komut yaz'],
    [[keyText('F'), '/'], 'Tabloda ara'],
    [['Enter'], 'Hücreyi düzenle'],
    [['Boşluk'], 'Satırın tümünü göster'],
    [['Shift+F10'], 'Hücre menüsünü aç'],
    [['Home', 'End'], 'Satırın başına veya sonuna git'],
    [[keyText('C')], 'Seçili hücreleri kopyala'],
    [[keyText('Z')], 'Geri al'],
    [[keyText('Shift+Z')], 'Yinele'],
    [[keyText('S')], 'İndir'],
    [['Esc'], 'Vazgeç veya kapat'],
    [['?'], 'Kılavuzu aç'],
  ];
  modal({
    title: 'Nihandar kılavuzu',
    className: 'guide',
    body: [
      h('p', null, 'Nihandar, tablonuzun paylaşılacak kopyasını hazırlar. Aslı sizde kalır.'),
      h('ol', { class: 'guide-parts' }, ...parts().map(([title, text]) => h('li', null, h('h3', null, title), h('p', null, text)))),
      h('dl', { class: 'keys' }, ...keys.map(([own, text]) => h('div', null, h('dt', null, ...own.flatMap((key, i) => [i > 0 && ' veya ', h('kbd', null, key)])), h('dd', null, text)))),
      h('p', { class: 'quiet-note' }, 'Tarama hatalı veya eksik olabilir. Paylaşmadan önce tabloya bir kez de siz bakın.'),
      h(
        'p',
        { class: 'quiet-note ways' },
        served && h('a', { href: 'Nihandar.html', download: 'Nihandar.html', class: 'link' }, 'İnternetsiz kullanmak için indir'),
        link('Kaynak kodu'),
        // A file cannot update itself, so it has to say which one it is.
        h('span', null, `Sürüm ${version}`),
      ),
    ].filter(Boolean),
  });
}

export function openPrivacy(app, anchor) {
  const { session } = app;
  popover(
    anchor,
    h(
      'div',
      { class: 'stack' },
      h('h3', { class: 'popover-title' }, 'Dosyanız bu cihazdan çıkmaz'),
      h(
        'ul',
        { class: 'facts' },
        h('li', null, icon('check'), h('span', null, 'Sayfanın kodu hiçbir sunucuya veri göndermez. Tarayıcı kuralı arka plandaki istekleri de engeller.')),
        h('li', null, icon('check'), h('span', null, 'İnternet kapalıyken de çalışır. Denemek için bağlantınızı kesebilirsiniz.')),
        h('li', null, icon('check'), h('span', null, 'Tablo yalnızca bellekte durur, sekmeyi kapatınca silinir. Kaydettiğiniz tarifler bu tarayıcıda kalır.')),
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'line-button full',
          disabled: !session.table,
          onclick() {
            closePopover();
            app.wipe();
          },
        },
        icon('trash', 18),
        'Tabloyu bellekten sil',
      ),
      h('p', { class: 'quiet-note' }, 'Kodun tamamı herkese açık. ', link('GitHub’da inceleyin')),
    ),
    { label: 'Gizlilik' },
  );
}

export async function wipe(app) {
  const { session, recipes } = app;
  const more = recipes.list().length ? toggle({ label: 'Kayıtlı tarifleri de sil' }) : null;
  if ((session.changed || more) && !(await agreed(session.changed, more?.element))) return;
  const all = !!more?.box.checked;
  session.forget();
  if (all) recipes.wipe();
  toast(all ? 'Tablo ve kayıtlı tarifler silindi' : 'Tablo bellekten silindi');
  $('#open-file').focus();
}
const agreed = (changed, more) =>
  new Promise((resolve) => {
    let answer = false;
    const own = modal({
      title: 'Tabloyu bellekten sil',
      className: 'small',
      body: [
        h('p', null, `${changed ? 'Tablo, yaptığınız değişiklikler ve geçmiş silinecek' : 'Tablo bu sayfadan silinecek'}. Cihazınızdaki dosya olduğu gibi kalır.`),
        more,
      ].filter(Boolean),
      foot: [
        h('button', { type: 'button', class: 'line-button', onclick: () => own.close() }, 'Vazgeç'),
        h('button', { type: 'button', class: 'solid-button', data: { focus: '' }, onclick: () => ((answer = true), own.close()) }, 'Sil'),
      ],
      onclose: () => resolve(answer),
    });
  });
