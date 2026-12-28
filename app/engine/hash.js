// Synchronous, incremental SHA-256 and HMAC. WebCrypto is asynchronous, which row-by-row masking cannot wait for.

const K = new Int32Array(64);
const H0 = new Int32Array(8);
{
  // The constants are the fractional parts of the square and cube roots of the first primes.
  const frac = (x) => ((x - Math.floor(x)) * 4294967296) | 0;
  let found = 0;
  for (let n = 2; found < 64; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) prime = false;
    if (!prime) continue;
    if (found < 8) H0[found] = frac(Math.sqrt(n));
    K[found++] = frac(Math.cbrt(n));
  }
}

const W = new Int32Array(64);

function compress(h, data, at) {
  for (let i = 0; i < 16; i++, at += 4)
    W[i] = (data[at] << 24) | (data[at + 1] << 16) | (data[at + 2] << 8) | data[at + 3];
  for (let i = 16; i < 64; i++) {
    const a = W[i - 15];
    const b = W[i - 2];
    const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
    const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
    W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
  }
  let a = h[0];
  let b = h[1];
  let c = h[2];
  let d = h[3];
  let e = h[4];
  let f = h[5];
  let g = h[6];
  let k = h[7];
  for (let i = 0; i < 64; i++) {
    const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
    const t1 = (k + s1 + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0;
    const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
    const t2 = (s0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
    k = g;
    g = f;
    f = e;
    e = (d + t1) | 0;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) | 0;
  }
  h[0] = (h[0] + a) | 0;
  h[1] = (h[1] + b) | 0;
  h[2] = (h[2] + c) | 0;
  h[3] = (h[3] + d) | 0;
  h[4] = (h[4] + e) | 0;
  h[5] = (h[5] + f) | 0;
  h[6] = (h[6] + g) | 0;
  h[7] = (h[7] + k) | 0;
}

export class Sha256 {
  constructor() {
    this.h = H0.slice();
    this.tail = new Uint8Array(64);
    this.used = 0;
    this.length = 0;
  }

  clone() {
    const copy = new Sha256();
    copy.h.set(this.h);
    copy.tail.set(this.tail);
    copy.used = this.used;
    copy.length = this.length;
    return copy;
  }

  update(bytes) {
    let at = 0;
    this.length += bytes.length;
    if (this.used) {
      const take = Math.min(64 - this.used, bytes.length);
      this.tail.set(bytes.subarray(0, take), this.used);
      this.used += take;
      at = take;
      if (this.used < 64) return this;
      compress(this.h, this.tail, 0);
      this.used = 0;
    }
    for (; at + 64 <= bytes.length; at += 64) compress(this.h, bytes, at);
    if (at < bytes.length) {
      this.tail.set(bytes.subarray(at));
      this.used = bytes.length - at;
    }
    return this;
  }

  digest() {
    const end = new Uint8Array(this.used < 56 ? 64 : 128);
    end.set(this.tail.subarray(0, this.used));
    end[this.used] = 128;
    const view = new DataView(end.buffer);
    view.setUint32(end.length - 8, Math.floor(this.length / 536870912));
    view.setUint32(end.length - 4, (this.length << 3) >>> 0);
    const h = this.h.slice();
    for (let at = 0; at < end.length; at += 64) compress(h, end, at);
    const out = new Uint8Array(32);
    const words = new DataView(out.buffer);
    for (let i = 0; i < 8; i++) words.setUint32(i * 4, h[i]);
    return out;
  }
}

const encoder = new TextEncoder();
export const utf8 = (text) => encoder.encode(text);
export const toHex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
export const sha256 = (data) => new Sha256().update(typeof data === 'string' ? utf8(data) : data).digest();

/** Returns a reusable keyed hash; the two key blocks are absorbed once. */
export function hmac(key) {
  if (key.length > 64) key = sha256(key);
  const inner = new Uint8Array(64).fill(0x36);
  const outer = new Uint8Array(64).fill(0x5c);
  key.forEach((byte, i) => {
    inner[i] ^= byte;
    outer[i] ^= byte;
  });
  const start = new Sha256().update(inner);
  const finish = new Sha256().update(outer);
  return (data) => finish.clone().update(start.clone().update(typeof data === 'string' ? utf8(data) : data).digest()).digest();
}

const LETTERS = '0123456789abcdefghjkmnpqrstvwxyz';

/** Ten characters (50 bits): one million distinct values collide with a probability under 0.05 percent. */
export function shortCode(bytes, length = 10) {
  let out = '';
  let bits = 0;
  let held = 0;
  for (let i = 0; out.length < length; i++) {
    held = (held << 8) | bytes[i];
    bits += 8;
    while (bits >= 5 && out.length < length) {
      bits -= 5;
      out += LETTERS[(held >>> bits) & 31];
    }
    held &= (1 << bits) - 1;
  }
  return out;
}
