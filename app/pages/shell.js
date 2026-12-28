// The frame both documents share: one file, no requests, a hash for every inline part.
import theme from 'bundle:./theme.js';
import { Sha256, utf8 } from '../engine/hash.js';
import { toBase64 } from '../engine/vault.js';

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ENTITIES[char]);

/** The parser turns every line ending into \n before the browser compares hashes. */
const lines = (text) => text.replace(/\r\n?/g, '\n');
export const inScript = (code) => lines(code).replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const inStyle = (css) => lines(css).replace(/<\/(style)/gi, '<\\/$1');

const hashOf = (text) => `'sha256-${toBase64(new Sha256().update(utf8(text)).digest())}'`;

/** Paper is always light, and a page without scripts still follows the system: both reuse the light values. */
function lightRules(styles) {
  const light = /\[data-theme=["']?light["']?\]\s*\{([^}]*)\}/.exec(styles.join('\n'))?.[1];
  if (!light) return [];
  const system = `@media screen and (prefers-color-scheme:light){:root:not([data-theme]){${light}}}`;
  return [`${system}@media print{:root:root{${light}}}`];
}

/**
 * Returns the parts of a Blob. `body` and `data` are finished markup; `data` comes after the scripts, so that a file
 * cut short on its way can still say so, and stays in pieces because it can be hundreds of megabytes long.
 */
export function page({ title, description, styles, scripts, body, data = [] }) {
  const sheets = [...styles, ...lightRules(styles)].map(inStyle);
  const early = inScript(theme);
  const codes = scripts.map(inScript);
  const policy = [
    "default-src 'none'",
    'img-src data:',
    'font-src data:',
    `style-src ${sheets.map(hashOf).join(' ')}`,
    `script-src ${[early, ...codes].map(hashOf).join(' ')}`,
    "base-uri 'none'",
    "form-action 'none'",
    "require-trusted-types-for 'script'",
    "trusted-types 'none'",
  ].join('; ');
  return [
    '<!doctype html>\n<html lang="tr">\n<head>\n<meta charset="utf-8">\n',
    `<meta http-equiv="Content-Security-Policy" content="${policy}">\n`,
    '<meta name="viewport" content="width=device-width,initial-scale=1">\n',
    '<meta name="referrer" content="no-referrer">\n<meta name="robots" content="noindex">\n',
    '<meta name="format-detection" content="telephone=no,email=no,address=no,date=no">\n',
    '<meta name="color-scheme" content="dark light">\n',
    `<meta name="description" content="${escapeHtml(description)}">\n<title>${escapeHtml(title)}</title>\n`,
    '<link rel="icon" href="data:,">\n',
    ...sheets.map((css) => `<style>${css}</style>\n`),
    `<script>${early}</script>\n</head>\n<body>\n`,
    body,
    ...codes.map((code) => `\n<script>${code}</script>`),
    '\n',
    ...data,
    '\n</body>\n</html>\n',
  ];
}
