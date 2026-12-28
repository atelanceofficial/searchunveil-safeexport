// A customer list as many offices keep one: every row full of (invented) personal data.
import { file } from './app.mjs';

const FIRST = ['Ayşe', 'Mehmet', 'Zeynep', 'Can', 'Elif', 'Murat', 'Deniz', 'Selin', 'Burak', 'İpek', 'Kerem', 'Fatma'];
const LAST = ['Yılmaz', 'Kaya', 'Demirtaş', 'Şahin', 'Çelik', 'Karaosmanoğlu', 'Aydın', 'Arslan'];
const CITIES = ['İstanbul', 'Ankara', 'İzmir', 'Bursa', 'Eskişehir', 'Trabzon'];
const LETTERS = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' };
const ascii = (name) => name.toLocaleLowerCase('tr').replace(/[çğıöşü]/g, (letter) => LETTERS[letter]);

/** An ID number whose check digits are right, so that it is found. */
function idNumber(i) {
  const digits = [1 + (i % 9), ...String(10000000 + ((i * 7919) % 89999999)).slice(0, 8)].map(Number);
  const sum = (start) => digits.reduce((all, digit, at) => (at % 2 === start && at < 9 ? all + digit : all), 0);
  digits.push((sum(0) * 7 - sum(1) + 100) % 10);
  return [...digits, digits.reduce((all, digit) => all + digit, 0) % 10].join('');
}

function customer(i) {
  const first = FIRST[i % FIRST.length];
  const last = LAST[(i * 5) % LAST.length];
  const phone = String(1000000 + i * 7331).slice(-7);
  const amount = ((i * 73331) % 900000) / 100 + 12;
  return [
    `${first} ${last}`,
    `${ascii(first)}.${ascii(last)}@example.test`,
    `0532 ${phone.slice(0, 3)} ${phone.slice(3, 5)} ${phone.slice(5)}`,
    idNumber(i),
    `TR${10 + (i % 89)} 0006 1005 1978 6457 ${1000 + i} 26`,
    CITIES[i % CITIES.length],
    `"${amount.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}"`,
  ].join();
}

export const customers = (rows = 400) => file('müşteriler.csv', ['Ad Soyad,E-posta,Telefon,TC Kimlik No,IBAN,Şehir,Tutar', ...Array.from({ length: rows }, (_, i) => customer(i))].join('\n'));
