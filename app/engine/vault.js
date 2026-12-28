// Password protection: AES-256-GCM in independent pieces, with a key stretched by PBKDF2-SHA-256.
// The same module seals files in the app and opens them inside the locked page.

const ITERATIONS = 1000000;
const PIECE = 1024 * 1024;
const TAG = 16;
const SHIFT = 32768;

const utf8 = (text) => new TextEncoder().encode(text);

export function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += SHIFT) binary += String.fromCharCode(...bytes.subarray(i, i + SHIFT));
  return btoa(binary);
}
function fromBase64(text) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export const vaultSupported = () => !!globalThis.crypto?.subtle;

async function deriveKey(password, salt, iterations, use) {
  const secret = await crypto.subtle.importKey('raw', utf8(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    secret,
    { name: 'AES-GCM', length: 256 },
    false,
    [use],
  );
}

/** Position, end marker and header are all authenticated: pieces cannot be cut, swapped or relabelled. */
function binding(header, nonce, index, last) {
  const iv = new Uint8Array(12);
  iv.set(nonce);
  new DataView(iv.buffer).setUint32(8, index);
  const label = utf8(header);
  const additionalData = new Uint8Array(label.length + 5);
  additionalData.set(label);
  new DataView(additionalData.buffer).setUint32(label.length, index);
  additionalData[label.length + 4] = Number(last);
  return { name: 'AES-GCM', iv, additionalData };
}

/** Splits any byte stream into pieces of one fixed size; the final one may be shorter or empty. */
async function* pieces(chunks, size) {
  let held = new Uint8Array(size);
  let used = 0;
  for await (const chunk of chunks) {
    for (let at = 0; at < chunk.length; ) {
      if (used === size) {
        yield { bytes: held, last: false };
        held = new Uint8Array(size);
        used = 0;
      }
      const take = Math.min(size - used, chunk.length - at);
      held.set(chunk.subarray(at, at + take), used);
      used += take;
      at += take;
    }
  }
  yield { bytes: held.subarray(0, used), last: true };
}

/**
 * Encrypts `meta` (file name, preview …) and the file itself.
 * `header` stays readable; everything else needs the password.
 */
export async function seal({ chunks, meta, password, iterations = ITERATIONS, progress, signal }) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const nonce = crypto.getRandomValues(new Uint8Array(8));
  const key = await deriveKey(password, salt, iterations, 'encrypt');
  const header = JSON.stringify({
    v: 1,
    kdf: 'PBKDF2-SHA-256',
    cipher: 'AES-256-GCM',
    iterations,
    salt: toBase64(salt),
    nonce: toBase64(nonce),
    piece: PIECE,
  });
  const about = await crypto.subtle.encrypt(binding(header, nonce, 0, false), key, utf8(JSON.stringify(meta)));
  const body = [];
  let index = 0;
  let done = 0;
  for await (const { bytes, last } of pieces(chunks, PIECE)) {
    signal?.throwIfAborted();
    const sealed = await crypto.subtle.encrypt(binding(header, nonce, ++index, last), key, bytes);
    // Whole groups of three bytes keep the text of each piece independent.
    body.push(toBase64(new Uint8Array(sealed)));
    done += bytes.length;
    progress?.(done);
  }
  return { header, about: toBase64(new Uint8Array(about)), body };
}

/** Returns `{ meta, blob }`; throws "WrongPassword" when the password does not fit. */
export async function unseal({ header, about, body, password, progress }) {
  const { iterations, salt, nonce: prefix, v } = JSON.parse(header);
  if (v !== 1) throw new Error('Bu kasa daha yeni bir sürümle kilitlenmiş.');
  if (!(iterations >= 1 && iterations <= 20000000)) throw new Error('Kasa bozulmuş.');
  const nonce = fromBase64(prefix);
  const key = await deriveKey(password, fromBase64(salt), iterations, 'decrypt');
  let meta;
  try {
    const plain = await crypto.subtle.decrypt(binding(header, nonce, 0, false), key, fromBase64(about));
    meta = JSON.parse(new TextDecoder().decode(plain));
  } catch {
    throw Object.assign(new Error('Parola uymadı.'), { name: 'WrongPassword' });
  }
  const parts = [];
  for (const [i, text] of body.entries()) {
    const bytes = fromBase64(text);
    if (bytes.length < TAG) throw new Error('Kasa bozulmuş.');
    try {
      parts.push(new Blob([await crypto.subtle.decrypt(binding(header, nonce, i + 1, i === body.length - 1), key, bytes)]));
    } catch {
      throw new Error('Kasa eksik ya da değiştirilmiş. Gönderenden yeniden isteyin.');
    }
    await progress?.(i + 1, body.length);
  }
  return { meta, blob: new Blob(parts, { type: meta.type }) };
}

// Short, common words without accented letters, so they can be read out on the phone
// and typed on any keyboard. 256 words, eight bits each.
const WORDS = (
  'adres akademi albay ambar anahtar apartman arena armut asma astar atlas atlet avize avlu ayak ayna ayran ayva ' +
  'badem bahar balina balkon balon bambu banka baraj bardak beton beyaz biber biblo bilet bilezik bina bisiklet ' +
  'bodrum bora boru bostan bronz buket bulut buzul cadde cam ceket cemre cetvel ceviz cila cisim dakika dalga damla ' +
  'dantel davet davul defne defter demet demir deniz dere deri destan dolap dolma dolunay domates dost duman dut ' +
  'duvar ebru eksen eldiven elma emek erik esnaf etek evrak fabrika fanus fare fener fidan fil filiz fincan firma ' +
  'flama fosil gazete gelincik gemi gitar gizem gondol gramofon granit hafta halat halka hamak hamsi hamur harf ' +
  'harita hasat hava havlu hazine hece hedef helva hindi hisar huzur iklim ilham ilke inci incir iskele istasyon ' +
  'kablo kadife kahve kale kalem kamera kamp kanat kanyon kapak kaplan karga karpuz kartal kavun kaya kaymak kazan ' +
  'kedi keman kestane kilim kiraz kitap kivi kolye konak koza kristal kubbe kule kumsal kutu lale lamba lavanta ' +
  'leylek liman limon lokum madalya makas mandalina manolya mantar manzara masa masal mavi mektup melodi meltem ' +
  'mercan meydan mimar mimoza misket moda muska nane nehir nisan nokta nota opera orman ova oyun palto pamuk panda ' +
  'papatya pazar pelikan pergel petek piknik pilav piramit plaj poyraz pusula radyo robot roman saat sabun safran ' +
  'sahil salata salon sandal saray sedir sehpa senfoni sepet sincap soba sofra sokak soru tablo tarla tavan tekne ' +
  'tempo tepe terazi timsah tiyatro toprak tren turna tuval uzay vadi vagon vapur vazo yakut yaprak yelken yelpaze ' +
  'yonca zambak zarf zemin zeytin zirve'
).split(' ');

/** Six different words from a list of 256, about 48 bits: with the stretched key this resists years of guessing. */
export function suggestPassword(count = 6) {
  const chosen = new Set();
  while (chosen.size < count) chosen.add(WORDS[crypto.getRandomValues(new Uint8Array(1))[0]]);
  return [...chosen].join('-');
}

const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's' };
const VOWELS = /[aeıioöuüâîû]/g;
const isWord = (run) => run.length > 2 && (run.match(VOWELS)?.length ?? 0) >= run.length / 4 && !/[^aeıioöuüâîû]{4}/.test(run);

function wordBits(run) {
  const small = run.toLocaleLowerCase('tr');
  if (small.length > 2 && new Set(small).size < 3) return 4;
  if (/^(?:abc|qwe|asd|zxc|qaz)/.test(small)) return 5;
  // Somebody who guesses tries whole words, not letters. Names and long words are no exception.
  const bits = isWord(small) ? Math.min(small.length * 4.7, WORDS.includes(small) ? 8 : 11) : small.length * 4.7;
  const capitals = run.length - (run.match(/\p{Ll}/gu)?.length ?? 0);
  return bits + (capitals === 0 ? 0 : capitals === run.length || (capitals === 1 && /^\p{Lu}/u.test(run)) ? 1 : Math.min(run.length, capitals * 2));
}
function digitBits(run) {
  if (new Set(run).size === 1) return 3;
  if ('01234567890123456789'.includes(run) || '98765432109876543210'.includes(run)) return 4;
  // Years, whole dates and phone numbers are the first numbers anybody tries.
  if (/^(?:1[4-9]|20)\d\d$/.test(run)) return 7;
  if (/^(?:0[1-9]|[12]\d|3[01])(?:0[1-9]|1[0-2])(?:(?:19|20)?\d\d)$/.test(run)) return 13;
  return /^(?:90|0)?5\d{9}$/.test(run) ? 14 : run.length * 3.3;
}
function measure(password) {
  const seen = new Map();
  let bits = 0;
  for (const run of password.match(/\p{L}+|\d+|[^\p{L}\d]+/gu) ?? []) {
    const times = seen.get(run) ?? 0;
    seen.set(run, times + 1);
    if (times) bits += 1;
    else if (/^\p{L}/u.test(run)) bits += wordBits(run);
    else if (/^\d/.test(run)) bits += digitBits(run);
    else bits += /^[\s\-_.]$/.test(run) ? 0 : new Set(run).size * 4;
  }
  return bits;
}
/** A cautious estimate of the effort of guessing, in bits. */
export function passwordBits(password) {
  if (!password) return 0;
  // "Tr4f1k" costs hardly more than "Trafik".
  const plain = password.replace(/[\p{L}013457@$]{5,}/gu, (run) => {
    const word = run.replace(/[013457@$]/g, (char) => LEET[char] ?? char);
    return /^\p{L}+$/u.test(word) && isWord(word.toLocaleLowerCase('tr')) ? word : run;
  });
  const bits = plain === password ? measure(password) : Math.min(measure(password), measure(plain) + 3);
  return Math.max(1, Math.round(bits));
}
