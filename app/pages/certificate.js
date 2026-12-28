// "Mühür belgesi": says which file it belongs to, what was done to it, and checks a file against its hash.
import client from 'bundle:./certificate-client.js';
import css from 'style:./certificate.css';
import { sizeText } from '../engine/files.js';
import { escapeHtml, page } from './shell.js';
import { brand, drawing } from './marks.js';
import { groupsOf, nameParts, number, plainName, tableText } from './text.js';

const DAY = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' });
const TIME = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit', timeZoneName: 'short' });
const moment = (when) => `${DAY.format(when)}, ${TIME.format(when).replace(' ', '\u00a0')}`;

const quoted = (name) => `'${(name.startsWith('-') ? './' : '') + name.replaceAll("'", "'\\''")}'`;
/** Windows shells act on these even inside quotes, PowerShell on curly quotes too: the reader fills such a name in. */
const windowsQuoted = (name) => (/["“”„%!^$`]/.test(name) ? '"dosya"' : `"${name}"`);

const sizeOf = (bytes) => (bytes < 1000 ? sizeText(bytes) : `${sizeText(bytes)} (${number(bytes)} bayt)`);
const fact = (term, value) => value && `<div><dt>${term}</dt><dd>${value}</dd></div>`;
const list = (items) => `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`;
const breakable = (parts) => parts.map((part) => `<span>${escapeHtml(part)}</span>`).join('<wbr>');
const command = (system, text) => `<div><dt>${system}</dt><dd><code>${escapeHtml(text)}</code></dd></div>`;

function markup({ file, table, steps, notes, when, svg }) {
  const name = plainName(file.name);
  return `<div class="frame">
<header class="head">${brand}</header>
<main class="stage" id="certificate" data-sha256="${escapeHtml(file.sha256)}">
<div class="seal">${drawing(svg)}</div>
<div class="words">
<section class="identity">
<h1>Mühür belgesi</h1>
<p class="lead">Bir dosyanın kimliğini ve ona ne yapıldığını gösterir.</p>
<dl class="facts">
${fact('Dosya', `<bdi class="name">${breakable(nameParts(name))}</bdi>`)}
${fact('Boyut', sizeOf(file.size))}
${fact('Biçim', escapeHtml(file.format))}
${fact('Tablo', tableText(table ?? {}))}
${fact('Tarih', `<time datetime="${when.toISOString()}">${moment(when)}</time>`)}
</dl>
</section>
<section class="hash">
<h2>SHA-256 özeti</h2>
<p class="digest">${breakable(groupsOf(file.sha256))}</p>
<p class="quiet">Mührün çevresindeki 64 ışın, bu özetin 64 hanesidir. Hane büyüdükçe ışın uzar. Sıra en \
üstten saat yönünde ilerler.</p>
</section>
<section class="verify" id="verify" hidden>
<h2>Dosyayı doğrula</h2>
<p class="quiet">Elinizdeki dosyanın bu belgedeki dosya olup olmadığına bakın. Dosya bu cihazdan çıkmaz.</p>
<div class="target" id="target">
<input type="file" id="file" class="sr-only" tabindex="-1" aria-hidden="true">
<button type="button" class="solid-button" id="choose">Dosya seç</button>
<div class="result" id="result" role="status"><p class="hint">Dosyayı buraya da bırakabilirsiniz.</p></div>
</div>
</section>
<section class="done${steps?.length > 5 ? ' many' : ''}">
<h2>Yapılanlar</h2>
${steps?.length ? list(steps) : '<p>Tabloda değişiklik yapılmadı.</p>'}
</section>
${notes?.length ? `<section class="notes"><h2>Notlar</h2>${list(notes)}</section>` : ''}
<section class="limits">
<h2>Bu belge neyi kanıtlamaz</h2>
<p>Bu belge bir imza değildir ve dosyayı kimin hazırladığını kanıtlamaz. Denetimler kurallara dayanır, bazı kişisel \
verileri gözden kaçırabilir.</p>
</section>
<section class="terminal">
<h2>Terminalde doğrulama</h2>
<p class="quiet">Komutun yazdığı özet yukarıdakiyle aynıysa dosya da aynıdır.</p>
<dl class="commands">
${command('macOS ve Linux', `shasum -a 256 ${quoted(name)}`)}
${command('Windows', `certutil -hashfile ${windowsQuoted(name)} SHA256`)}
</dl>
</section>
</div>
</main>
</div>`;
}

/** Returns the parts of a Blob. `steps` and `notes` are finished sentences without any value from the table. */
export function certificatePage({ file, table, steps, notes, when, svg, fontCss }) {
  return page({
    title: `Mühür belgesi: ${plainName(file.name)}`,
    description: 'Bir dosyanın kimliğini ve ona ne yapıldığını gösterir, elinizdeki dosyayı bununla karşılaştırır.',
    styles: [fontCss, css],
    scripts: [client],
    body: markup({ file, table, steps, notes, when, svg }),
  });
}
