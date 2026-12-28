// The locked page: carries the encrypted file and everything needed to open it.
import client from 'bundle:./vault-client.js';
import css from 'style:./vault.css';
import { escapeHtml, page } from './shell.js';
import { brand, drawing } from './marks.js';
import { number } from './text.js';

const OPEN_TAG = '<script type="application/octet-stream" data-piece>';

function protection(header) {
  const { cipher, iterations } = JSON.parse(header);
  return `Dosya bu cihazdan çıkmaz. ${cipher} ile şifreli, parola PBKDF2 ile ${number(iterations)} tur güçlendirildi.`;
}

const note = (hint) =>
  hint?.trim()
    ? `<div class="note"><h2>Göndericinin notu</h2><p dir="auto">${escapeHtml(hint.trim())}</p></div>`
    : '';

const markup = ({ sealed, hint, size, svg }) => `<div class="frame">
<header class="head">${brand}</header>
<main class="stage">
<div class="seal">${drawing(svg)}</div>
<section class="words" id="locked" data-header="${escapeHtml(sealed.header)}" data-pieces="${sealed.body.length}" \
data-size="${Number(size) || 0}">
<h1 id="title" tabindex="-1">Kilitli dosya</h1>
<p class="lead" id="lead">Açmak için göndericinin size ilettiği parolayı yazın.</p>
${note(hint)}
<form id="form" novalidate hidden>
<label for="password">Parola</label>
<div class="entry">
<div class="password">
<input id="password" type="password" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" \
enterkeyhint="go" aria-describedby="message">
<button type="button" id="reveal" aria-controls="password" aria-label="Parolayı göster">Göster</button>
</div>
<button class="solid-button" id="open">Aç</button>
</div>
<p class="message" id="message" role="status"></p>
</form>
<p class="lead" id="unopened">Bu dosya güncel bir tarayıcıda açılır. Telefonda önizleme yerine “Tarayıcıda aç” \
seçeneğini kullanın.</p>
</section>
<section class="words opened" id="opened" aria-labelledby="name" hidden>
<h1 id="name" tabindex="-1" dir="auto"></h1>
<p class="lead" id="facts"></p>
<div class="actions">
<button type="button" class="solid-button" id="save">İndir</button>
<button type="button" class="text-button" id="relock">Yeniden kilitle</button>
</div>
<div id="preview" hidden>
<h2 id="preview-title"></h2>
<div class="scroller" id="scroller" role="region" aria-labelledby="preview-title" tabindex="0"><table>\
<thead id="columns"></thead><tbody id="rows"></tbody></table></div>
</div>
<div class="check">
<p id="check" role="status"></p>
<p class="digest" id="digest" hidden></p>
</div>
</section>
</main>
<footer class="foot"><p>${escapeHtml(protection(sealed.header))}</p></footer>
</div>`;

/** Returns the parts of a Blob; the encrypted pieces are never joined. */
export function vaultPage({ sealed, hint = '', size, svg, fontCss }) {
  return page({
    title: 'Kilitli dosya',
    description: 'Parolayla açılan bir dosya. Tarayıcınızda açılır, hiçbir yere yüklenmez.',
    styles: [fontCss, css],
    scripts: [client],
    body: markup({ sealed, hint, size, svg }),
    data: [
      `<script type="application/octet-stream" id="about">${sealed.about}</script>\n`,
      ...sealed.body.flatMap((piece) => [OPEN_TAG, piece, '</script>\n']),
      '<i id="end" hidden></i>',
    ],
  });
}
