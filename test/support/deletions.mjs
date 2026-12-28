// Random deletions in Turkish, each with the rows that have to leave, worked out here without the program's own reader.
import { ORDERS } from './tables.mjs';

/** The same numbers for the same seed, so that a failure can be repeated. */
export function dice(seed) {
  let state = seed >>> 0;
  const roll = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return (list) => list[Math.floor(roll() * list.length)];
}

const NUMBERS = { Adet: ['2', '5', '10'], Tutar: ['500', '1000', '5000'] };
/** Orders with gaps and words where numbers and dates belong. */
export function gappyOrders(pick, count = 40) {
  const [names, ...body] = ORDERS;
  const rows = Array.from({ length: count }, (_, i) =>
    names.map((name, column) => {
      if (name === 'Sipariş No') return `S-${2001 + i}`;
      const chance = pick([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
      if (chance === 0) return '';
      if (chance === 1 && ['Adet', 'Tutar', 'Sipariş Tarihi'].includes(name)) return 'belli değil';
      return pick(body)[column];
    }),
  );
  return [names, ...rows];
}

const numberOf = (text) => (/^[\d.]+(?:,\d+)?$/.test(text) ? Number(text.replaceAll('.', '').replace(',', '.')) : null);
const dayOf = (text) => (/^\d\d\.\d\d\.\d{4}$/.test(text) ? text.split('.').reverse().join('-') : null);
/** True, false, or null where the cell says nothing. */
const known = (read, test) => (text) => {
  const value = read(text);
  return value === null || value === '' ? null : test(value);
};

const OWNED = {
  Şehir: 'şehri',
  Ürün: 'ürünü',
  Kategori: 'kategorisi',
  Adet: 'adedi',
  Tutar: 'tutarı',
  'Sipariş Tarihi': 'sipariş tarihi',
  Durum: 'durumu',
  Ödeme: 'ödemesi',
};
/** One condition: `said` stands in front of "olan", `test` looks at the cell. */
function condition(pick, names, rows, name) {
  const own = OWNED[name];
  const make = (said, test) => ({ said: `${own} ${said}`, test: (row) => test(row[names.indexOf(name)]) });
  const kind = pick(['usual', 'usual', 'usual', 'usual', 'empty', 'filled']);
  if (kind === 'empty') return make('boş', (text) => text === '');
  if (kind === 'filled') return make('dolu', (text) => text !== '');
  if (NUMBERS[name]) {
    const [a, b] = [pick(NUMBERS[name]), pick(NUMBERS[name])].map(Number).sort((x, y) => x - y);
    return pick([
      make(`${a}’den büyük`, known(numberOf, (n) => n > a)),
      make(`${a}’den küçük`, known(numberOf, (n) => n < a)),
      make(`en az ${a}`, known(numberOf, (n) => n >= a)),
      make(`en çok ${a}`, known(numberOf, (n) => n <= a)),
      make(`${a} üstü`, known(numberOf, (n) => n > a)),
      make(`${a} altı`, known(numberOf, (n) => n < a)),
      ...(a < b ? [make(`${a} ile ${b} arasında`, known(numberOf, (n) => n >= a && n <= b))] : []),
    ]);
  }
  if (name === 'Sipariş Tarihi')
    return pick([
      make('kasım 2025', known(dayOf, (day) => day.startsWith('2025-11'))),
      make('1 aralık 2025 sonrası', known(dayOf, (day) => day > '2025-12-01')),
      make('1 aralık 2025 öncesi', known(dayOf, (day) => day < '2025-12-01')),
    ]);
  const value = pick([...new Set(rows.map((row) => row[names.indexOf(name)]))].filter(Boolean));
  return make(value.toLocaleLowerCase('tr'), known((text) => text, (text) => text === value));
}

const PLACES = { İzmir: 'izmirdeki', Ankara: 'Ankara’daki', İstanbul: 'istanbuldaki', Bursa: 'Bursa’daki' };
const THINGS = { Elektronik: 'elektronikleri', Laptop: 'laptopları', Nevresim: 'nevresimleri', İade: 'iadeleri', İptal: 'iptalleri' };
/** "İzmirdeki durumu iade olmayan laptopları sil": conditions one behind the other, without a word between them. */
function chained(pick, names, rows) {
  const parts = [];
  const left = Object.keys(OWNED);
  const take = (name) => left.splice(left.indexOf(name), 1)[0];
  const at = (name) => names.indexOf(name);
  if (pick([true, false])) {
    const city = pick(Object.keys(PLACES).filter((own) => rows.some((row) => row[at('Şehir')] === own)));
    parts.push({ said: PLACES[city], test: (row) => row[at('Şehir')] === city });
    take('Şehir');
  }
  const homeOf = (value) => ['Kategori', 'Ürün', 'Durum'].find((name) => rows.some((row) => row[at(name)] === value));
  const thing = pick([...Object.keys(THINGS).filter(homeOf), null, null]);
  const home = thing && homeOf(thing);
  if (home) take(home);
  for (let i = pick(parts.length || thing ? [0, 1, 2] : [1, 2]); i > 0; i--) {
    const name = take(pick(left));
    const own = condition(pick, names, rows, name);
    // Only a value can be denied without a change of the words.
    const no = !NUMBERS[name] && name !== 'Sipariş Tarihi' && !/ (?:boş|dolu)$/.test(own.said) && pick([true, false]);
    parts.push(no ? { said: `${own.said} olmayan`, test: (row) => (own.test(row) === null ? null : !own.test(row)) } : { said: `${own.said} olan`, test: own.test });
  }
  if (home) parts.push({ said: '', test: (row) => row[at(home)] === thing });
  const text = `${parts.map(({ said }) => said).filter(Boolean).join(' ')} ${home ? THINGS[thing] : pick(['siparişleri', 'satırları', 'kayıtları'])} ${pick(['sil', 'çıkar'])}`;
  return { text, gone: rows.flatMap((row, i) => (parts.every(({ test }) => test(row) === true) ? [i + 1] : [])) };
}

/** A command, and the rows it names, numbered from 1. */
export function deletion(pick, [names, ...rows]) {
  if (pick([true, false, false])) return chained(pick, names, rows);
  const left = Object.keys(OWNED);
  const parts = Array.from({ length: pick([1, 2, 2, 3, 3]) }, () => condition(pick, names, rows, left.splice(left.indexOf(pick(left)), 1)[0]));
  const link = pick([' ve ', ' ve ', ' olup ', ' olan ve ', ', ', ' veya ', ' olanları ve ']);
  const either = link === ' veya ' || link === ' olanları ve ';
  const end = pick(['olanları sil', 'olan satırları sil', 'olan kayıtları çıkar', 'olan siparişleri kaldır']);
  // "A, B ve C"
  const said = parts.map((part) => part.said);
  const text = link === ', ' && said.length > 1 ? `${said.slice(0, -1).join(', ')} ve ${said.at(-1)}` : said.join(link);
  const meets = (row) => {
    const answers = parts.map(({ test }) => test(row));
    return either ? answers.includes(true) : answers.every((own) => own === true);
  };
  return { text: `${text} ${end}`, gone: rows.flatMap((row, i) => (meets(row) ? [i + 1] : [])) };
}
