// The engine behind the interface in a real browser: the same answers from a worker as from the page, whatever goes
// wrong. Run with `node --test test/browser/*.test.mjs`.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { truncate, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { launch, openPage, source } from '../support/browser.mjs';

const CHUNK = 196608;

/** Everything below runs inside the page, where it is reachable as `lab`. */
function equip(lab) {
  /** Keeps every worker with the actions it has not finished yet. */
  const workers = [];
  lab.Worker = class extends Worker {
    constructor(url) {
      super(url);
      this.open = new Map();
      this.sent = [];
      this.reads = 0;
      workers.push(this);
      this.addEventListener('message', ({ data }) => {
        if (data.read) this.reads++;
        if ('result' in data || data.error || data.missing) this.open.delete(data.id);
      });
    }
    postMessage(message, transfer) {
      super.postMessage(message, transfer);
      if (!message.action) return;
      this.open.set(message.id, message.action);
      this.sent.push(message);
    }
    terminate() {
      this.ended = true;
      super.terminate();
    }
  };
  lab.RealWorker = Worker;
  globalThis.Worker = lab.Worker;
  lab.workers = workers;
  lab.living = () => workers.filter((worker) => !worker.ended);
  lab.wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  lab.until = async (condition, ms = 5000) => {
    const limit = performance.now() + ms;
    while (!condition()) {
      if (performance.now() > limit) throw new Error('Beklenen durum oluşmadı: ' + condition);
      await lab.wait(2);
    }
  };
  /** Resolves once no worker has anything left to do. */
  lab.idle = () => lab.until(() => lab.living().every((worker) => !worker.open.size));

  const CITIES = ['İstanbul', 'Ankara', 'İzmir', 'Şanlıurfa', 'Muğla', 'Çorum', 'Ağrı', 'Eskişehir'];
  const NOTES = [
    '',
    'düzenli müşteri',
    '  boşluklu ',
    '=1+1',
    '"tırnak ""içinde"" var"',
    '"iki\r\nsatır; tek hücre"',
    '-12',
    '😀 ğüşıöç',
  ];
  const two = (n) => String(n).padStart(2, '0');
  lab.HEADER = 'No;Unvan;Şehir;Tarih;Tutar;E-posta;Telefon;Not\r\n';
  lab.row = (i) =>
    i % 97 === 5
      ? ';;;;;;;\r\n'
      : `${i % 89 === 7 ? 7 : i};Müşteri ${i % 977};${CITIES[(i * 7) % 8]};${two(1 + (i % 28))}.${two(1 + (i % 12))}.2025;` +
        `${String(((i * 37) % 100000) / 100).replace('.', ',')};kisi${i % 5000}@example.test;0 (532) ${100 + (i % 900)} ` +
        `${two(i % 100)} ${two((i * 3) % 100)};${NOTES[i % 40 < 8 ? i % 40 : 0]}\r\n`;
  lab.body = (bytes) => {
    const parts = [];
    for (let i = 1, size = 0; size < bytes; i++) {
      const row = lab.row(i);
      parts.push(row);
      size += row.length;
    }
    return parts;
  };
  lab.file = (bytes) => new File([lab.HEADER, ...lab.body(bytes)], 'deneme.csv');
  /** The same five megabytes again and again, so that a huge file costs almost nothing to make. */
  lab.hugeFile = (bytes) => {
    const chunk = new Blob(lab.body(5e6));
    return new File([lab.HEADER, ...Array(Math.ceil(bytes / chunk.size)).fill(chunk)], 'büyük.csv');
  };

  const OWN = new Set(['uid', 'origin', 'file']);
  /** What belongs to one table alone. Every opened file draws its own secret key for stand-in names. */
  const isOwn = (value, name) => OWN.has(name) || value[name] === undefined || (name === 'key' && ArrayBuffer.isView(value.key));
  /** Where two values differ first; an empty text when they are equal, types and order included. */
  lab.differ = (a, b, path = '') => {
    if (Object.is(a, b)) return '';
    const kind = (value) => Object.prototype.toString.call(value);
    if (kind(a) !== kind(b) || typeof a !== 'object' || !a) return `${path}: ${String(a)} ≠ ${String(b)}`;
    if (a instanceof Map || a instanceof Set) return lab.differ([...a], [...b], path + '()');
    if (ArrayBuffer.isView(a) || Array.isArray(a)) {
      if (a.length !== b.length) return `${path}.length: ${a.length} ≠ ${b.length}`;
      for (let i = 0; i < a.length; i++) {
        const found = lab.differ(a[i], b[i], `${path}[${i}]`);
        if (found) return found;
      }
      return '';
    }
    const names = (value) =>
      Object.keys(value)
        .filter((name) => !isOwn(value, name))
        .sort();
    const found = lab.differ(names(a), names(b), path + '{}');
    if (found) return found;
    for (const name of names(a)) {
      const inside = lab.differ(a[name], b[name], `${path}.${name}`);
      if (inside) return inside;
    }
    return '';
  };

  /** Longest pause between two frames while `work` runs. */
  lab.watched = async (work) => {
    let gap = 0;
    let last = performance.now();
    let on = true;
    const frame = () => {
      const now = performance.now();
      gap = Math.max(gap, now - last);
      last = now;
      if (on) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    const from = performance.now();
    const result = await work();
    const ms = Math.round(performance.now() - from);
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    on = false;
    return { result, ms, gap: Math.round(gap) };
  };
  lab.join = (chunks) => {
    const out = new Uint8Array(chunks.reduce((sum, { length }) => sum + length, 0));
    let at = 0;
    for (const chunk of chunks) {
      out.set(chunk, at);
      at += chunk.length;
    }
    return out;
  };
  lab.fail = (promise) =>
    promise.then(
      () => 'sonuç geldi',
      (error) => `${error.name}: ${error.message}`,
    );
  lab.failName = (promise) =>
    promise.then(
      () => 'sonuç geldi',
      (error) => error.name,
    );
  /** A short text that is equal for equal values, for results that live in different pages. */
  lab.print = (value) => {
    const hash = new lab.Sha256();
    const add = (item) => {
      if (item instanceof Map || item instanceof Set) return add([...item]);
      if (ArrayBuffer.isView(item) || Array.isArray(item)) {
        hash.update(lab.utf8(`[${item.length}`));
        if (item instanceof Uint8Array) hash.update(item);
        else for (const inner of item) add(inner);
      } else if (item && typeof item === 'object')
        for (const name of Object.keys(item).sort()) {
          if (isOwn(item, name)) continue;
          hash.update(lab.utf8('.' + name));
          add(item[name]);
        }
      else hash.update(lab.utf8(typeof item + String(item)));
      return undefined;
    };
    add(value);
    return lab.toHex(hash.digest());
  };

  lab.key = new Uint8Array(32).fill(7);
  lab.open = (host, file, run, more) =>
    host.run('open', { file, delimiter: 'auto', ...more }, run);
}

const entry = (worker = `import worker from 'bundle:${source('worker.js')}';`) => `
import { createHost } from '${source('ui/host.js')}';
import { actions } from '${source('engine/actions.js')}';
import * as table from '${source('engine/table.js')}';
import { parseRows } from '${source('engine/csv.js')}';
import { joinFiles } from '${source('engine/merge.js')}';
import { FORMATS } from '${source('engine/formats/index.js')}';
import { Sha256, toHex, utf8 } from '${source('engine/hash.js')}';
${worker}
const lab = { createHost, worker, actions, ...table, parseRows, joinFiles, FORMATS, Sha256, toHex, utf8 };
(${equip})(lab);
globalThis.lab = lab;
`;

let browser;
let main;
before(async () => {
  browser = await launch({ args: ['--js-flags=--expose-gc'] });
  main = await openPage(browser, entry());
});
after(async () => {
  await main?.close();
  await browser?.close();
});

/** Runs `work(host, input)` in the page with a fresh host; nothing may be left uncaught or unfinished afterwards. */
async function inPage(work, input = null, { page, errors } = main) {
  const out = await page.evaluate(`(async () => {
    const host = lab.createHost(lab.worker);
    try {
      const result = await (${work})(host, ${JSON.stringify(input)});
      await lab.idle();
      return result;
    } finally {
      host.forget();
    }
  })()`);
  assert.deepEqual(errors, []);
  return out;
}

/** Every action in several states of a table, once per host; returns what differs. */
async function compareHosts(host, { bytes, formats, studied }) {
  const page = lab.createHost();
  const file = lab.file(bytes);
  const found = [];
  const seen = { progress: 0, previews: 0 };
  const run = {
    progress: () => seen.progress++,
    preview: (first) => {
      seen.previews++;
      if (!first.cells.length) found.push('boş önizleme');
    },
  };
  const both = async (name, action, args, options) => {
    const [mine, theirs] = await Promise.all([
      host.run(action, args(0), { ...run, ...options }),
      page.run(action, args(1)),
    ]);
    const difference = lab.differ(mine, theirs);
    if (difference) found.push(`${name} ${difference}`);
    return [mine, theirs];
  };
  const opened = await both('open', 'open', () => ({ file, delimiter: 'auto' }));
  if (opened[0].file !== file || opened[1].file !== file) found.push('dosya tabloda değil');

  const states = { opened };
  const revise = async (name, from, patch, changes) =>
    (states[name] = await both(name, 'revise', (side) => ({
      table: states[from][side],
      ...(patch && { options: { ...states[from][side].options, ...patch } }),
      ...(changes && { changes }),
    })));
  const last = opened[0].length - 1;
  await revise('masked', 'opened', {
    key: lab.key,
    personal: -1,
    mode: 'alias',
    masks: new Map([
      [1, 'partial'],
      [2, 'full'],
    ]),
  });
  await revise('cleaned', 'opened', {
    trim: true,
    dropEmpty: true,
    transforms: new Map([[2, ['upper']]]),
    replace: [{ find: 'Müşteri', to: 'Üye', column: 1 }],
    removed: new Set([3, last - 1]),
    columns: [7, 1, 2, 4],
  });
  await revise('edited', 'cleaned', null, [
    { id: 2, column: 1, value: 'elle yazılan' },
    { id: last, column: 7, value: '=2+2' },
  ]);
  await revise('undone', 'edited', null, [{ id: 2, column: 1, value: undefined }]);
  await revise('renamed', 'opened', null, [{ id: 0, column: 4, value: 'Bakiye' }]);
  await revise('headless', 'opened', { hasHeaders: false });
  await revise('unique', 'cleaned', { unique: true });
  await revise('uniqueBy', 'opened', { uniqueBy: [5] });
  await revise('byAmount', 'cleaned', { sort: { column: 4, descending: true } });
  await revise('byCity', 'opened', {
    sort: { column: 2, descending: false },
    filters: [{ column: 2, op: 'contains', value: 'i' }],
  });

  for (const [name, tables] of Object.entries(states)) {
    const at = (more) => (side) => ({ table: tables[side], ...more });
    const whole = tables.map((table) => lab.wholeView(table));
    const narrow = await both(name + ' search', 'search', at({ query: 'müşteri 1' }));
    await both(name + ' search exact', 'search', at({ query: 'izmir', column: 2, exact: true }));
    for (const [kind, views] of [
      ['bütün', whole],
      ['bulunan', narrow],
    ])
      for (const offset of [0, 3, Math.floor(views[0].total / 2), Math.max(0, views[0].total - 40), views[0].total])
        await both(`${name} rows ${kind} ${offset}`, 'rows', (side) => ({
          table: tables[side],
          view: views[side],
          offset,
          limit: 40,
        }));
    await both(name + ' byId', 'byId', at({ ids: [0, 1, 3, 5, last] }));
    await both(name + ' source', 'source', at({ id: 2 }));
    if (!studied.includes(name)) continue;
    await both(name + ' search open', 'search', at({ onlyOpen: true, query: '@example' }));
    await both(name + ' profile', 'profile', at(), { background: true });
    await both(name + ' repeats', 'repeats', at(), { background: true });
    await both(name + ' answer', 'answer', at({ ask: { op: 'sum', column: 4, by: 1 } }));
    await both(name + ' answer date', 'answer', at({ ask: { op: 'count', by: 3, bucket: 'month' } }));
    await both(name + ' answer top', 'answer', at({ ask: { op: 'top', column: 1 } }));
  }

  const exported = {};
  for (const [name, wanted] of Object.entries(formats))
    for (const format of wanted ?? lab.FORMATS.map(({ key }) => key)) {
      const [mine, theirs] = await Promise.all(
        [host, page].map(async (one, side) => {
          const chunks = [];
          const args = { table: states[name][side], format, options: {} };
          const result = await one.run('export', args, { write: (bytes) => void chunks.push(bytes) });
          return { result, bytes: lab.join(chunks) };
        }),
      );
      const difference = lab.differ(mine, theirs);
      if (difference) found.push(`${name} ${format} ${difference}`);
      if (!mine.result.size || mine.bytes.length !== mine.result.size) found.push(`${name} ${format}: boyut tutmuyor`);
      (exported[name] ??= []).push(format);
    }
  return { found, seen, exported, blocks: opened[0].blocks.length, memory: !!opened[0].memory };
}

test('küçük dosya sayfada işlenir, iş parçacığı açılmaz', async () => {
  const before = await main.page.evaluate(() => lab.workers.length);
  const out = await inPage(compareHosts, {
    bytes: 6000,
    studied: ['opened', 'masked', 'edited', 'byAmount', 'uniqueBy'],
    formats: { opened: null, masked: null, edited: null, byCity: null },
  });
  assert.deepEqual(out.found, []);
  assert.equal(out.memory, true);
  assert.equal(await main.page.evaluate(() => lab.workers.length), before);
});

test('orta boy dosyada iş parçacığı sayfayla aynı sonucu verir', async (t) => {
  const { result, ms } = await inPage(`async (host, input) => lab.watched(() => (${compareHosts})(host, input))`, {
    bytes: 5e6,
    studied: ['opened'],
    formats: { edited: null, byCity: ['csv'] },
  });
  assert.deepEqual(result.found, []);
  assert.equal(result.memory, false);
  assert.ok(result.blocks > 20);
  assert.ok(result.seen.progress > 50);
  assert.equal(result.seen.previews, 1);
  t.diagnostic(`${ms} ms, ${result.blocks} blok, ${result.exported.edited.join(' ')}`);
});

test('dosya sınırları: blok boyu ve bir bayt çevresi, bölünen karakterler, tırnak içi satır sonları', async () => {
  const out = await inPage(async (host, chunk) => {
    const found = [];
    const page = lab.createHost();
    const bytesOf = (text) => new TextEncoder().encode(text);
    /** Text of an exact length in bytes, whose last cell takes up the slack. */
    const exactly = (size) => {
      const row = 'Çağrı;"ş\nğ"\n';
      const text = 'Ad;Not\n' + row.repeat(Math.floor((size - 200) / bytesOf(row).length)) + 'son;';
      return text + 'x'.repeat(size - bytesOf(text).length);
    };
    const check = async (name, text, delimiter = ';') => {
      const file = new File([text], 'a.csv');
      const mine = await lab.open(host, file);
      const theirs = await lab.open(page, file);
      const difference = lab.differ(mine, theirs);
      if (difference) found.push(`${name}: ${difference}`);
      const truth = lab.parseRows(text, delimiter).slice(1);
      const view = lab.wholeView(mine);
      const rows = await host.run('rows', { table: mine, view, offset: 0, limit: Infinity });
      const cells = lab.differ(
        rows.map(({ values }) => values),
        truth,
      );
      if (cells) found.push(`${name}, hücreler: ${cells}`);
      return mine;
    };
    for (const size of [chunk - 1, chunk, chunk + 1, 2 * chunk - 1, 2 * chunk, 2 * chunk + 1]) {
      const text = exactly(size);
      if (bytesOf(text).length !== size) found.push('deneme verisi yanlış boyda');
      const table = await check(`${size} bayt`, text);
      if (!!table.memory !== size <= chunk) found.push(`${size} bayt yanlış yerde açıldı`);
    }
    // Each shift puts another byte of the pattern on the border between two blocks.
    const pattern = '"😀ş\r\n""ı"" "';
    for (let shift = 0; shift <= bytesOf(pattern).length + 1; shift++) {
      const head = 'Ad;Not\r\n';
      const text =
        head +
        'x'.repeat(chunk - bytesOf(head).length - 1 - shift) +
        ';' +
        pattern +
        '\r\nson;"ğ"\r\n' +
        'dolgu;1\r\n'.repeat(50);
      await check(`kayma ${shift}`, text);
    }
    const wide = Array.from({ length: 300 }, (_, i) => 'Sütun ' + i).join(';') + '\n';
    const line = (row) =>
      Array.from({ length: 300 }, (_, i) => (i % 50 === 9 ? `kisi${row}@example.test` : `${row}.${i}`)).join(';') +
      '\n';
    const table = await check('300 sütun', wide + Array.from({ length: 700 }, (_, row) => line(row)).join(''));
    if (table.width !== 300 || table.blocks.length < 4) found.push('300 sütun açılmadı');
    return found;
  }, CHUNK);
  assert.deepEqual(out, []);
});

test('20 MB’lık tek satır, tırnaklı ve tırnaksız', async (t) => {
  const { found, times } = await inPage(async (host) => {
    const found = [];
    const times = [];
    for (const [quote, filler] of [
      ['', 'uzun metin '],
      ['"', 'uzun\nmetin '],
    ]) {
      const cell = filler.repeat(Math.ceil(20e6 / filler.length)).trim();
      const file = new File([`Ad;Not\nilk;1\ntek;${quote}`, cell, `${quote}\nson;ş\n`], 'satır.csv');
      const { result: table, ms, gap } = await lab.watched(() => lab.open(host, file));
      const rows = await host.run('rows', { table, view: lab.wholeView(table), offset: 0, limit: 10 });
      if (rows.length !== 3 || rows[1].values[1] !== cell || rows[2].values[1] !== 'ş')
        found.push('satır eksik ' + quote);
      const { total } = await host.run('search', { table, query: 'METİN' });
      if (total !== 1) found.push('uzun hücrede arama ' + total);
      times.push(`${ms} ms, en uzun duraklama ${gap} ms`);
    }
    return { found, times };
  });
  assert.deepEqual(found, []);
  t.diagnostic(times.join('; '));
});

test('birleştirilmiş dosyalar iki tarafta da aynı', async () => {
  const out = await inPage(async (host) => {
    const page = lab.createHost();
    const found = [];
    for (const size of [900, 3e5, 1e6]) {
      const joined = lab.joinFiles([{ file: lab.file(size) }, { file: lab.file(size * 1.5) }], true);
      const tables = await Promise.all([
        lab.open(host, joined.file, {}, joined),
        lab.open(page, joined.file, {}, joined),
      ]);
      found.push(lab.differ(...tables));
      const last = tables[0].length - 1;
      const rows = await Promise.all(
        [host, page].map((one, i) => one.run('byId', { table: tables[i], ids: [1, last] })),
      );
      found.push(lab.differ(...rows));
      if (rows[0][0].values.at(-1) !== 'deneme.csv') found.push('kaynak adı yok');
      const views = await Promise.all(
        [host, page].map((one, i) => one.run('search', { table: tables[i], query: 'ankara' })),
      );
      found.push(lab.differ(...views));
    }
    return found.filter(Boolean);
  });
  assert.deepEqual(out, []);
});

test('durdurma: her aşamada hemen AbortError, geride iş kalmaz, sonraki işlem çalışır', async (t) => {
  const out = await inPage(async (host) => {
    const file = lab.file(5e6);
    const table = await lab.open(host, file);
    const names = {
      open: () => ['open', { file, delimiter: 'auto' }],
      search: () => ['search', { table, query: 'müşteri 9' }],
      revise: () => ['revise', { table, options: { ...table.options, unique: true } }],
      profile: () => ['profile', { table }],
      answer: () => ['answer', { table, ask: { op: 'top', column: 1 } }],
      export: () => ['export', { table, format: 'xlsx' }],
    };
    const problems = [];
    let slowest = 0;
    const expected = (await host.run('search', { table, query: 'müşteri 9' })).total;
    for (const [name, make] of Object.entries(names))
      for (const moment of ['before', 'same tick', 'first read', 'progress', 'later']) {
        const label = `${name} ${moment}`;
        const stop = new AbortController();
        let from = 0;
        let late = 0;
        const halt = () => {
          from ||= performance.now();
          stop.abort();
        };
        const spy = () => {
          if (stop.signal.aborted) late++;
        };
        if (moment === 'before') halt();
        const [action, args] = make();
        const [worker] = lab.living();
        const reads = worker.reads;
        const promise = host.run(action, args, {
          signal: stop.signal,
          write: spy,
          preview: spy,
          progress: () => {
            spy();
            if (moment === 'progress') halt();
          },
        });
        if (moment === 'same tick') halt();
        if (moment === 'first read') lab.until(() => worker.reads > reads || stop.signal.aborted).then(halt, () => {});
        if (moment === 'later') setTimeout(halt, 60);
        const result = await lab.failName(promise);
        slowest = Math.max(slowest, performance.now() - from);
        halt();
        if (result !== 'AbortError') problems.push(`${label}: ${result}`);
        const next = await host.run('search', { table, query: 'müşteri 9' });
        if (next.total !== expected) problems.push(`${label}: sonraki arama ${next.total}`);
        await lab.idle();
        if (late) problems.push(`${label}: durduktan sonra ${late} çağrı`);
      }
    // A newer request takes over in the same tick, again and again.
    const results = [];
    let stop = new AbortController();
    for (let i = 0; i < 12; i++) {
      const promise = host.run('search', { table, query: 'müşteri 9' }, { signal: stop.signal });
      results.push(
        promise.then(
          ({ total }) => total,
          (error) => error.name,
        ),
      );
      if (i < 11) {
        stop.abort();
        stop = new AbortController();
      }
    }
    const settled = await Promise.all(results);
    return { problems, slowest: Math.round(slowest), settled, expected };
  });
  assert.deepEqual(out.problems, []);
  assert.ok(out.slowest < 100, `${out.slowest} ms`);
  assert.deepEqual(out.settled, [...Array(11).fill('AbortError'), out.expected]);
  t.diagnostic(`en geç ${out.slowest} ms içinde durdu`);
});

test('durdurulan arama, aynı bloğu bekleyen öbür aramayı bozmaz', async () => {
  const out = await inPage(async (host) => {
    const totals = [];
    for (let round = 0; round < 8; round++) {
      const table = await lab.open(host, lab.file(6e6));
      const stop = new AbortController();
      const first = host.run('search', { table, query: 'müşteri 97' }, { signal: stop.signal });
      const second = host.run('search', { table, query: 'müşteri 97' });
      setTimeout(() => stop.abort(), round * 9);
      totals.push([await lab.failName(first), await second.then(({ total }) => total, String)]);
    }
    return totals;
  });
  for (const [first, second] of out) {
    assert.equal(first, 'AbortError');
    assert.equal(second, out[0][1]);
    assert.equal(typeof second, 'number');
  }
});

test('bölünemeyen uzun iş durdurulunca bekleyen işlemler yeni iş parçacığında sürer', async (t) => {
  const out = await inPage(async (host) => {
    const row = (i) => `${(i * 7919) % 1000003} öğe ${i % 1009} ç;${i}\n`;
    const chunk = new Blob([Array.from({ length: 1e5 }, (_, i) => row(i)).join('')]);
    const file = new File(['Ad;No\n', ...Array(8).fill(chunk)], 'uzun.csv');
    const table = await lab.open(host, file);
    const [worker] = lab.living();
    const stop = new AbortController();
    const sorted = host.run(
      'revise',
      { table, options: { ...table.options, sort: { column: 0, descending: false } } },
      {
        signal: stop.signal,
        progress: (done, total, note) => (sorted.last = note === 'Sıralanıyor' && done === total),
      },
    );
    sorted.catch(() => {});
    await lab.until(() => sorted.last, 30000);
    await lab.wait(30);
    stop.abort();
    const from = performance.now();
    const view = await host.run('search', { table, query: 'öğe 77 ' });
    return {
      stopped: await lab.failName(sorted),
      total: view.total,
      ms: Math.round(performance.now() - from),
      replaced: !!worker.ended,
    };
  });
  assert.equal(out.stopped, 'AbortError');
  assert.equal(out.total, 800);
  assert.equal(out.replaced, true);
  t.diagnostic(`sonraki arama ${out.ms} ms sürdü`);
});

test('yavaş yazan taraf iş parçacığını bekletir; yazılanlar sırayla ve teker teker gider', async () => {
  const out = await inPage(async (host) => {
    const table = await lab.open(host, lab.file(5e6));
    const [worker] = lab.living();
    let made = 0;
    worker.addEventListener('message', ({ data }) => {
      if (data.chunk) made++;
    });
    let written = 0;
    let busy = 0;
    let most = 0;
    let ahead = 0;
    const chunks = [];
    const result = await host.run(
      'export',
      { table, format: 'csv' },
      {
        write: async (bytes) => {
          most = Math.max(most, ++busy);
          await lab.wait(written % 2 ? 1 : 40);
          ahead = Math.max(ahead, made - written);
          chunks.push(bytes);
          written++;
          busy--;
        },
      },
    );
    const whole = lab.join(chunks);
    return {
      made,
      written,
      most,
      ahead,
      sameHash: lab.toHex(new lab.Sha256().update(whole).digest()) === result.sha256,
    };
  });
  assert.ok(out.made > 15);
  assert.equal(out.written, out.made);
  assert.equal(out.most, 1);
  assert.ok(out.ahead <= 4, `${out.ahead} parça önden gitti`);
  assert.equal(out.sameHash, true);
});

test('yazma hatası dışa aktarmayı bitirir ve olduğu gibi iletilir', async () => {
  const out = await inPage(async (host) => {
    const results = [];
    for (const bytes of [4000, 3e6]) {
      const table = await lab.open(host, lab.file(bytes));
      let total = 0;
      await host.run('export', { table, format: 'csv' }, { write: () => void total++ });
      for (const failing of [1, Math.ceil(total / 2), total]) {
        let calls = 0;
        const message = await lab.fail(
          host.run(
            'export',
            { table, format: 'csv' },
            {
              async write() {
                if (++calls < failing) return;
                await lab.wait(20);
                throw new DOMException('Diskte yer kalmadı.', 'QuotaExceededError');
              },
            },
          ),
        );
        await lab.idle();
        results.push([message, calls === failing]);
      }
      await host.run('export', { table, format: 'csv' }, { write() {} });
    }
    return results;
  });
  for (const result of out) assert.deepEqual(result, ['QuotaExceededError: Diskte yer kalmadı.', true]);
});

test('eski tablolara dönülür: unutulan tablo yeniden gönderilir', async () => {
  const out = await inPage(async (host) => {
    const file = lab.file(1e6);
    const tables = [await lab.open(host, file)];
    for (let i = 0; i < 12; i++)
      tables.push(
        await host.run('revise', { table: tables.at(-1), changes: [{ id: 5, column: 1, value: `adım ${i}` }] }),
      );
    const seen = [];
    for (let i = 12; i >= 0; i--) {
      const [row] = await host.run('byId', { table: tables[i], ids: [5] });
      seen.push(row.values[1]);
    }
    const back = await host.run('search', { table: tables[0], query: 'adım' });
    const forth = await host.run('search', { table: tables[12], query: 'adım 11' });
    const [worker] = lab.living();
    const whole = worker.sent.filter(({ args }) => args.table && !args.table.ref).length;
    // The table was made by the front worker; the one in the background has never heard of it.
    const behind = await host.run('search', { table: tables[7], query: 'adım 6' }, { background: true });
    return { seen, back: back.total, forth: forth.total, whole, behind: behind.total, workers: lab.living().length };
  });
  assert.deepEqual(
    out.seen.slice(0, 12),
    Array.from({ length: 12 }, (_, i) => `adım ${11 - i}`),
  );
  assert.deepEqual([out.back, out.forth, out.behind], [0, 1, 1]);
  assert.equal(out.workers, 2);
  assert.ok(out.whole > 0 && out.whole <= 8, `${out.whole} tablo baştan gönderildi`);
});

test('son kullanılan tablo iş parçacığında kalır', async () => {
  const out = await inPage(async (host) => {
    const table = await lab.open(host, lab.file(1e6));
    const view = await host.run('search', { table, query: 'ankara' });
    for (let i = 0; i < 20; i++) {
      await host.run('rows', { table, view, offset: i, limit: 5 });
      await host.run('search', { table, query: 'izmir ' + i });
    }
    return lab.living()[0].sent.filter(({ args }) => args.table && !args.table.ref).length;
  });
  assert.equal(out, 0);
});

test('okunamaz olan dosya Türkçe NotReadableError verir', async () => {
  const text = await main.page.evaluate(() => new Blob([lab.HEADER, ...lab.body(2e6)]).text());
  const paths = ['small.csv', 'shorter.csv', 'changed.csv'].map((name) => join(main.folder, name));
  await writeFile(paths[0], text.slice(0, 5000));
  await writeFile(paths[1], text);
  await writeFile(paths[2], text);
  await main.page.setInputFiles('input', paths);
  await main.page.evaluate(async () => {
    const [, shorter, changed] = document.querySelector('input').files;
    lab.kept = lab.createHost(lab.worker);
    lab.pair = [await lab.open(lab.kept, shorter), await lab.open(lab.kept, changed)];
  });
  await truncate(paths[0], 100);
  await truncate(paths[1], 1e6);
  await writeFile(paths[2], text.replaceAll('Müşteri', 'Tedarik'));
  const out = await inPage(async (host) => {
    const [small] = document.querySelector('input').files;
    const pageOnly = lab.createHost();
    const tries = [lab.fail(lab.open(host, small))];
    for (const table of lab.pair)
      for (const one of [lab.kept, pageOnly]) {
        tries.push(lab.fail(one.run('revise', { table, options: { ...table.options, trim: true } })));
        tries.push(lab.fail(lab.open(one, table.file)));
        tries.push(lab.fail(one.run('export', { table, format: 'csv' }, { write() {} })));
      }
    const messages = await Promise.all(tries);
    const next = await lab.open(lab.kept, lab.file(5e5));
    lab.kept.forget();
    return { messages, next: next.length };
  });
  for (const message of out.messages)
    assert.match(message, /^NotReadableError: Kaynak dosya (artık okunamıyor|eksik okundu veya değişti)/);
  assert.ok(out.next > 1000);
});

test('çöken iş parçacığı bildirilir, sonraki işlem yenisinde çalışır', async () => {
  const out = await inPage(async () => {
    // Throws where nothing catches it, as a browser fault would.
    const fragile =
      'addEventListener("message",({data})=>{if(data.args?.query==="çök")throw new Error("çöktü")});' + lab.worker;
    const host = lab.createHost(fragile);
    const table = await lab.open(host, lab.file(2e6));
    const steps = [];
    for (let round = 0; round < 2; round++) {
      const beside = lab.fail(lab.open(host, lab.file(2e6)));
      steps.push(await lab.fail(host.run('search', { table, query: 'çök' })), await beside);
      steps.push((await host.run('search', { table, query: 'müşteri 97' })).total > 0);
    }
    await lab.idle();
    host.forget();
    return steps;
  });
  const failed = 'Error: İşlem tamamlanamadı. Cihazın kullanılabilir belleği yetmemiş olabilir.';
  assert.deepEqual(out, [failed, failed, true, failed, failed, true]);
});

test('iş parçacığı kurulamazsa aynı işlem sayfada yapılır', async () => {
  const work = async (kind) => {
    const before = lab.workers.length;
    const Real = globalThis.Worker;
    if (kind === 'throws')
      globalThis.Worker = class {
        constructor() {
          throw new DOMException('Refused', 'SecurityError');
        }
      };
    const host = lab.createHost(kind === 'broken' ? 'bu bir betik değil (' : lab.worker);
    try {
      let previews = 0;
      const table = await lab.open(host, lab.file(1e6), { preview: () => previews++ });
      const [view, behind] = await Promise.all([
        host.run('search', { table, query: 'ankara' }),
        host.run('search', { table, query: 'ankara' }, { background: true }),
      ]);
      let size = 0;
      const { size: told } = await host.run(
        'export',
        { table, format: 'csv' },
        { write: (bytes) => (size += bytes.length) },
      );
      const stop = new AbortController();
      const stopping = lab.failName(host.run('search', { table, query: 'x' }, { signal: stop.signal }));
      stop.abort();
      return [
        previews,
        view.total > 0 && view.total === behind.total,
        size === told,
        await stopping,
        lab.workers.length - before,
      ];
    } finally {
      host.forget();
      globalThis.Worker = Real;
    }
  };
  const run = (kind, page) => inPage(`() => (${work})('${kind}')`, null, page);
  assert.deepEqual(await run('broken'), [1, true, true, 'AbortError', 1]);
  assert.deepEqual(await run('throws'), [1, true, true, 'AbortError', 0]);
  const strict = await openPage(browser, entry(), { workerSource: "'none'" });
  try {
    assert.deepEqual(await run('refused', strict), [1, true, true, 'AbortError', 1]);
  } finally {
    await strict.close();
  }
});

test('unutma: süren işler durur, iş parçacıkları kapanır, sonra yeniden kullanılır', async () => {
  const out = await inPage(async (host) => {
    const file = lab.file(3e6);
    const small = lab.file(3000);
    const steps = [];
    for (const one of [host, lab.createHost()]) {
      const table = await lab.open(one, file);
      const pending = ['front', 'back'].map((name) =>
        lab.failName(one.run('profile', { table }, { background: name === 'back' })),
      );
      pending.push(lab.failName(lab.open(one, small)));
      await lab.wait(15);
      one.forget();
      steps.push(await Promise.all(pending), lab.living().length);
      const again = await lab.open(one, file);
      steps.push((await one.run('search', { table: again, query: 'ankara' })).total > 0);
      steps.push((await one.run('search', { table, query: 'ankara' })).total > 0);
    }
    return steps;
  });
  const stopped = ['AbortError', 'AbortError', out[0][2]];
  assert.deepEqual(out, [stopped, 0, true, true, [...stopped.slice(0, 2), out[4][2]], 1, true, true]);
});

test('aynı anda çalışan işler birbirine karışmaz', async () => {
  const out = await inPage(async (host) => {
    const files = [lab.file(2e6), new File([lab.HEADER.replace('Unvan', 'Ad'), ...lab.body(3e6)], 'b.csv')];
    const tables = await Promise.all(files.map((file) => lab.open(host, file)));
    const alone = [];
    const jobs = tables.flatMap((table) => [
      ['search', { table, query: 'müşteri 5' }],
      ['search', { table, query: 'şanlı' }],
      ['revise', { table, options: { ...table.options, personal: -1 } }],
      ['profile', { table }],
      ['rows', { table, view: lab.wholeView(table), offset: 9000, limit: 30 }],
      ['answer', { table, ask: { op: 'avg', column: 4, by: 2 } }],
    ]);
    for (const [action, args] of jobs) alone.push(await host.run(action, args));
    const together = await Promise.all(
      jobs.map(([action, args], i) => host.run(action, args, { background: i % 3 === 2, progress() {} })),
    );
    const sizes = await Promise.all(
      tables.map(async (table) => {
        const chunks = [];
        const { sha256 } = await host.run(
          'export',
          { table, format: 'csv' },
          { write: (bytes) => void chunks.push(bytes) },
        );
        return lab.toHex(new lab.Sha256().update(lab.join(chunks)).digest()) === sha256;
      }),
    );
    return {
      labels: tables.map(({ labels }) => labels[1]),
      differences: jobs.map((_, i) => lab.differ(alone[i], together[i])),
      sizes,
    };
  });
  assert.deepEqual(out.labels, ['Unvan', 'Ad']);
  assert.deepEqual(out.differences.filter(Boolean), []);
  assert.deepEqual(out.sizes, [true, true]);
});

test('gönderilemeyen bir ayar hatayla döner, geride iş bırakmaz', async () => {
  const out = await inPage(async (host) => {
    const file = lab.file(5e5);
    const message = await lab.failName(host.run('open', { file, options: { bad: () => 1 } }));
    return [message, (await lab.open(host, file)).length > 100];
  });
  assert.deepEqual(out, ['DataCloneError', true]);
});

/** Memory of the process that draws the page and runs its workers, after a collection, in MB. */
async function memoryOf(page) {
  const session = await browser.newBrowserCDPSession();
  for (const one of [page, ...page.workers()]) await one.evaluate(() => gc());
  const { processInfo } = await session.send('SystemInfo.getProcessInfo');
  await session.detach();
  const sizes = processInfo
    .filter(({ type }) => type === 'renderer')
    .map(({ id }) => Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${id}/status`, 'utf8'))?.[1] ?? 0) / 1024);
  return Math.round(Math.max(...sizes));
}

/** A page of its own that holds one huge file, open on both sides or on one. */
async function hugePage(withWorker) {
  const own = await openPage(browser, entry());
  await own.page.evaluate(
    ([bytes, worker]) => {
      lab.big = { host: lab.createHost(worker ? lab.worker : ''), file: lab.hugeFile(bytes) };
    },
    [150e6, withWorker],
  );
  return own;
}

/** The daily actions on the huge file: what they return as short prints, what they cost, how smooth the page stays. */
async function useHuge() {
  const { host, file } = lab.big;
  const prints = {};
  const cost = {};
  let progress = 0;
  let previewAt = 0;
  const step = async (name, action, args, run) => {
    const from = performance.now();
    const { result, ms, gap } = await lab.watched(() =>
      host.run(action, args, {
        progress: () => progress++,
        preview: () => (previewAt = performance.now() - from),
        ...run,
      }),
    );
    prints[name] = lab.print(result);
    cost[name] = { ms, gap };
    return result;
  };
  const table = await step('open', 'open', { file, delimiter: 'auto' });
  const revised = await step('revise', 'revise', { table, options: { ...table.options, trim: true, personal: -1 } });
  await step('edit', 'revise', { table: revised, changes: [{ id: 900000, column: 1, value: 'elle' }] });
  // Scrolling goes on while something long is under way.
  const enough = new AbortController();
  const beside = lab.failName(host.run('search', { table, query: 'İzmir' }, { signal: enough.signal }));
  const from = performance.now();
  for (let i = 0; i < 10; i++) await host.run('byId', { table: revised, ids: [i * 1e5 + 1] });
  const scroll = Math.round((performance.now() - from) / 10);
  enough.abort();
  if ((await beside) !== 'AbortError') throw new Error('Arama kaydırma ölçülürken bitti');
  const found = await step('search', 'search', { table, query: 'müşteri 97' });
  const whole = lab.wholeView(revised);
  for (const [name, view] of [
    ['whole', whole],
    ['found', found],
  ])
    for (const offset of [0, Math.floor(view.total / 2), view.total - 60])
      await step(`rows ${name} ${offset}`, 'rows', {
        table: view === found ? table : revised,
        view,
        offset,
        limit: 60,
      });
  let bytes = 0;
  await step(
    'export',
    'export',
    { table: revised, format: 'csv', options: { delimiter: ';' } },
    { write: (chunk) => void (bytes += chunk.length) },
  );
  Object.assign(lab.big, { table, revised });
  return {
    prints,
    cost,
    progress,
    previewAt: Math.round(previewAt),
    scroll,
    size: file.size,
    rows: table.length,
    bytes,
  };
}

test('150 MB: sonuçlar aynı, sayfa akıcı, ilerleme ve önizleme gelir, bellek büyümez', async (t) => {
  const [mine, theirs] = await Promise.all([hugePage(true), hugePage(false)]);
  try {
    // Two pages are two processes, so the reference does not slow the page that is being watched.
    const [worker, page] = await Promise.all([mine, theirs].map((own) => own.page.evaluate(`(${useHuge})()`)));
    await theirs.close();
    assert.deepEqual(worker.prints, page.prints);
    assert.ok(worker.size > 150e6 && worker.bytes > 100e6);
    assert.ok(worker.progress > 200, `${worker.progress} ilerleme bildirimi`);
    assert.ok(worker.previewAt > 0 && worker.previewAt < 1500, `önizleme ${worker.previewAt} ms sonra`);
    const longest = Math.max(...Object.values(worker.cost).map(({ gap }) => gap));
    assert.ok(longest < 200, `sayfa ${longest} ms durakladı`);
    for (const name of ['open', 'revise', 'edit', 'search', 'export'])
      t.diagnostic(`${name}: ${worker.cost[name].ms} ms, sayfada ${page.cost[name].ms} ms`);
    t.diagnostic(`en uzun duraklama ${longest} ms, önizleme ${worker.previewAt} ms, ${worker.rows} satır`);
    t.diagnostic(`arama sürerken bir satır ${worker.scroll} ms`);
    assert.ok(worker.scroll < 250, `arama sürerken bir satır ${worker.scroll} ms`);

    const before = await memoryOf(mine.page);
    const sizes = [];
    for (let i = 0; i < 10; i++) {
      await mine.page.evaluate(async (n) => {
        const { host, revised, history = (lab.big.history = []) } = lab.big;
        const changes = [{ id: 9000 * n + 3, column: 1, value: 'x' }];
        lab.big.revised = await host.run('revise', { table: revised, changes });
        history.push(revised);
      }, i);
      sizes.push(await memoryOf(mine.page));
    }
    t.diagnostic(`bellek: önce ${before} MB, on değişiklik boyunca ${sizes.join(' ')} MB`);
    assert.ok(sizes.at(-1) - before < 60, sizes.join(' '));
    const copied = await mine.page.evaluate(() => {
      const { history, revised } = lab.big;
      return revised.blocks.filter((block, i) => block !== history.at(-1).blocks[i]).length;
    });
    assert.equal(copied, 1);
    const failures = [];
    for (const moment of [0, 40, 700])
      failures.push(
        await mine.page.evaluate(async (ms) => {
          const { host, table, file } = lab.big;
          const out = [];
          for (const [action, args] of [
            ['open', { file, delimiter: 'auto' }],
            ['search', { table, query: 'ankara' }],
            ['export', { table, format: 'csv' }],
          ]) {
            const stop = new AbortController();
            const promise = lab.failName(host.run(action, args, { signal: stop.signal, write() {} }));
            await lab.wait(ms);
            const from = performance.now();
            stop.abort();
            out.push(await promise);
            await host.run('byId', { table, ids: [1] });
            await lab.idle();
            if (performance.now() - from > 400) out.push(`${action}: ${performance.now() - from} ms`);
          }
          return out;
        }, moment),
      );
    assert.deepEqual(failures.flat(), Array(9).fill('AbortError'));
    assert.deepEqual(mine.errors, []);
  } finally {
    await mine.close();
  }
});
