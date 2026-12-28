import assert from 'node:assert/strict';
import { test } from 'node:test';
import { passwordBits, suggestPassword } from '../app/engine/vault.js';

const WEAK = 28;
const STRONG = 44;

test('önerilen parola her zaman güçlüdür ve kelime yinelemez', () => {
  for (let i = 0; i < 3000; i++) {
    const words = suggestPassword(6).split('-');
    assert.equal(new Set(words).size, 6);
    assert.ok(passwordBits(words.join('-')) >= STRONG, words.join('-'));
  }
});
test('kolay tahmin edilen parolalar zayıf sayılır', () => {
  for (const password of ['a', 'abc', '12345678', 'Ankara06', 'gizli parola', 'istanbul1453', 'aaaaaaaaaaaaaaaa', 'qwertyuiop', 'Zeynep2024!', '29101923', '05321234567', '0532 123 45 67', 'İzmir35İzmir35İzmir35', 'Şifre123', 'P4r0la', 'gT9#', 'fenerbahçe1907'])
    assert.ok(passwordBits(password) < WEAK, `${password}: ${passwordBits(password)}`);
});
test('uzun ya da gerçekten rastgele parolalar güçlü sayılır', () => {
  for (const password of ['kX4vbTq9Lm2', 'x7Kp!q2LmZ', '8f3Qz!vR2wT', 'mavi kaplan sessizce uçuyor bugün', 'correct horse battery staple', 'b7#Rw9$kQz2'])
    assert.ok(passwordBits(password) >= STRONG, `${password}: ${passwordBits(password)}`);
});
test('boş parola sıfırdır, uzatmak hiçbir zaman zarar vermez', () => {
  assert.equal(passwordBits(''), 0);
  const long = 'mavi kaplan sessizce uçuyor bugün';
  let before = 0;
  for (const word of long.split(' ').map((_, i, all) => all.slice(0, i + 1).join(' '))) {
    assert.ok(passwordBits(word) >= before);
    before = passwordBits(word);
  }
});
