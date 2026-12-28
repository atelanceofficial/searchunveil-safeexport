// What the columns hold, and answers to questions about them. Works on the output as it stands:
// left-out rows do not count and hidden cells are never read out. Rows that add the others up are not counted again.
import { compileDoubts, compileFilters, readOrdered } from './filter.js';
import { isOrdered, measured } from './infer.js';
import { columnName, createProjector, hasBit, outputType, rowsOfBlock } from './table.js';
import { fold } from './text.js';
import { asksForTotals } from './totals.js';
import { currencyOf, isoDate, readPeriod } from './values.js';

const EXACT = 5000;
const SAMPLE = 4096;
const BINS = 24;
const REGISTERS = 4096;

/** Estimates how many different texts were added, within about 2 %. */
function createCounter() {
  const registers = new Uint8Array(REGISTERS);
  return {
    add(text) {
      let a = 2166136261;
      let b = 52711;
      for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i);
        a = Math.imul(a ^ code, 16777619);
        b = Math.imul(b ^ code, 2246822519) ^ (b >>> 13);
      }
      a = Math.imul(a ^ (a >>> 16), 2246822507);
      a = Math.imul(a ^ (a >>> 13), 3266489909);
      b = Math.imul(b ^ (b >>> 15), 2654435761);
      const slot = (a ^ (a >>> 16)) & (REGISTERS - 1);
      const zeros = Math.clz32((b ^ (b >>> 14)) >>> 0) + 1;
      if (zeros > registers[slot]) registers[slot] = zeros;
    },
    get size() {
      let sum = 0;
      let blank = 0;
      for (const value of registers) {
        sum += 2 ** -value;
        if (!value) blank++;
      }
      const guess = ((0.7213 / (1 + 1.079 / REGISTERS)) * REGISTERS ** 2) / sum;
      return Math.round(guess <= 2.5 * REGISTERS && blank ? REGISTERS * Math.log(REGISTERS / blank) : guess);
    },
  };
}

/** Adds many numbers without losing the small ones. */
function createSum() {
  let sum = 0;
  let rest = 0;
  return {
    add(value) {
      const next = sum + value;
      rest += Math.abs(sum) >= Math.abs(value) ? sum - next + value : value - next + sum;
      sum = next;
    },
    get value() {
      return sum + rest;
    },
  };
}

/** Keeps at most SAMPLE values, spread evenly over everything it was given. */
function createSample() {
  let stride = 1;
  let seen = 0;
  let values = [];
  return {
    add(value) {
      if (seen++ % stride) return;
      values.push(value);
      if (values.length === SAMPLE) {
        values = values.filter((_, i) => !(i % 2));
        stride *= 2;
      }
    },
    get values() {
      return values;
    },
    get whole() {
      return stride === 1;
    },
  };
}

/** Amounts of money, kept apart by currency: lira and dollars do not add up. */
function createPurses(create) {
  const purses = new Map();
  return {
    of(text) {
      const sign = currencyOf(text);
      let purse = purses.get(sign);
      if (!purse) purses.set(sign, (purse = create(sign)));
      return purse;
    },
    /** All of them when there is more than one currency, the largest first; amounts without a sign go last. */
    get mixed() {
      const signs = [...purses.keys()].filter(Boolean);
      if (signs.length < 2) return null;
      return [...purses.values()].sort((a, b) => !a.sign - !b.sign || b.count - a.count);
    },
  };
}

function createColumn(type) {
  return {
    type,
    /** How the values are measured: a few stray words among numbers do not count as numbers, the rest does. */
    scale: measured(type),
    filled: 0,
    empty: 0,
    hidden: 0,
    misfits: 0,
    totals: 0,
    values: new Map(),
    counter: null,
    sum: createSum(),
    count: 0,
    min: Infinity,
    max: -Infinity,
    sample: createSample(),
    purses: createPurses((sign) => ({ sign, count: 0 })),
    longest: 0,
  };
}

function addValue(own, value) {
  if (!value || !value.trim()) {
    own.empty++;
    return;
  }
  own.filled++;
  if (value.length > own.longest) own.longest = value.length;
  if (own.counter) own.counter.add(value);
  else {
    own.values.set(value, (own.values.get(value) ?? 0) + 1);
    if (own.values.size > EXACT) {
      own.counter = createCounter();
      for (const known of own.values.keys()) own.counter.add(known);
      own.values.clear();
    }
  }
  const { scale } = own;
  if (!isOrdered(scale)) return;
  const number = readOrdered(value, scale);
  if (Number.isNaN(number)) {
    own.misfits++;
    return;
  }
  own.count++;
  own.sum.add(number);
  if (scale.kind === 'number') own.purses.of(value).count++;
  if (number < own.min) own.min = number;
  if (number > own.max) own.max = number;
  own.sample.add(number);
}

function histogram(values, min, max) {
  const bins = new Array(BINS).fill(0);
  const span = max - min;
  for (const value of values) bins[span ? Math.min(BINS - 1, Math.floor(((value - min) / span) * BINS)) : BINS >> 1]++;
  return bins;
}

/** The value in the middle. Between two days or two years there is none, so the earlier one stands for both. */
function middle(sorted, type) {
  const at = (sorted.length - 1) / 2;
  const low = sorted[Math.floor(at)];
  return type.years || type.kind === 'date' ? low : tidy(low + (sorted[Math.ceil(at)] - low) / 2);
}

/** The same number of digits people wrote, so 0.1 + 0.2 does not become 0.30000000000000004. */
export const tidy = (value) => (Number.isFinite(value) ? Number(value.toPrecision(14)) : value);

function finishColumn(own, column) {
  const { type, scale, counter, values, count } = own;
  const out = {
    column,
    kind: type.kind,
    type,
    filled: own.filled,
    empty: own.empty,
    hidden: own.hidden,
    misfits: own.misfits,
    totals: own.totals,
    distinct: counter ? Math.min(counter.size, own.filled) : values.size,
    exact: !counter,
    longest: own.longest,
    top: [...values]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'tr', { numeric: true }))
      .slice(0, 12)
      .map(([value, n]) => ({ value: value.slice(0, 120), count: n })),
  };
  if (count) {
    const sorted = Float64Array.from(own.sample.values).sort();
    Object.assign(out, {
      count,
      min: own.min,
      max: own.max,
      sum: tidy(own.sum.value),
      mean: tidy(own.sum.value / count),
      median: middle(sorted, scale),
      medianExact: own.sample.whole,
      bins: histogram(sorted, own.min, own.max),
      currencies: own.purses.mixed?.map(({ sign }) => sign).filter(Boolean),
    });
  }
  return out;
}

/** Calls `visit(values, id, isHidden)` for every data row of the output. */
async function eachRow(table, { signal, progress, note = '' } = {}, visit) {
  const projector = createProjector(table);
  const { options } = table;
  const { width } = projector;
  const chosen = options.columns.map((column) => options.masks.has(column));
  const ruled = options.personal !== 0;
  const collect = ruled ? { flags: new Uint16Array(width), masked: 0, pending: 0, guards: 0 } : undefined;
  const isHidden = (place) => chosen[place] || (ruled && (collect.flags[place] & options.personal) !== 0);
  for (const block of table.blocks) {
    signal?.throwIfAborted();
    if (block.count) {
      const rows = await rowsOfBlock(table, block);
      for (let i = 0; i < block.length; i++) {
        const id = block.first + i;
        if ((!id && options.hasHeaders) || (block.kept && !hasBit(block.kept, i))) continue;
        if (collect) collect.flags.fill(0);
        visit(projector.row(rows[i], id, collect), id, isHidden, rows[i], projector);
      }
    }
    progress?.(block.end, table.file?.size, note);
  }
}

/** One summary per output column, in output order. */
export async function profileTable(table, run = {}) {
  const columns = table.options.columns.map((column) => createColumn(outputType(table, column)));
  const { totals } = table;
  await eachRow(table, run, (values, id, isHidden) => {
    const isTotal = totals?.has(id);
    for (let place = 0; place < columns.length; place++) {
      if (isTotal) {
        if (values[place]?.trim()) columns[place].totals++;
        continue;
      }
      if (isHidden(place) && values[place]) columns[place].hidden++;
      else addValue(columns[place], values[place]);
    }
  });
  return columns.map((own, place) => finishColumn(own, table.options.columns[place]));
}

export const OPERATIONS = ['sum', 'avg', 'median', 'min', 'max', 'count', 'distinct', 'top'];
const GROUPS = 10000;
const NEEDS_NUMBERS = new Set(['sum', 'avg', 'median']);

const BUCKETS = {
  day: (time) => isoDate(time),
  month: (time) => isoDate(time).slice(0, 7),
  year: (time) => isoDate(time).slice(0, 4),
};
const coarser = { day: 'month', month: 'year' };

function createGroup() {
  return { count: 0, used: 0, sum: createSum(), min: Infinity, max: -Infinity, minId: -1, maxId: -1, values: null };
}

function valueOf(op, group, distinctOf, type) {
  if (op === 'count' || op === 'top') return group.count;
  if (op === 'distinct') return distinctOf(group);
  if (!group.used) return NaN;
  if (op === 'sum') return tidy(group.sum.value);
  if (op === 'avg') return tidy(group.sum.value / group.used);
  if (op === 'min') return group.min;
  if (op === 'max') return group.max;
  return middle(Float64Array.from(group.values).sort(), type);
}

/**
 * Answers `{ op, column, by, bucket, ranked, filters, limit, totals }` about the output. Rows with totals are left out,
 * unless `totals` or a condition asks for them. `top` counts the values of `column`;
 * every other operation can be split with `by`. Months follow the calendar, unless `ranked` asks for the "max" or "min"
 * of them. Amounts in several currencies come as `purses`, one for each.
 */
export async function answer(table, ask, run = {}) {
  const { op, filters = [], limit = 12 } = ask;
  if (!OPERATIONS.includes(op)) throw new Error('Bu hesap bilinmiyor.');
  const column = ask.column ?? null;
  const by = op === 'top' ? column : (ask.by ?? null);
  const { options } = table;
  const name = (id) => columnName(table, id);
  if (column === null && op !== 'count') throw new Error('Bu hesap için bir sütun seçin.');
  const type = column === null ? { kind: 'text' } : measured(outputType(table, column));
  const ordered = isOrdered(type);
  if (NEEDS_NUMBERS.has(op) && type.kind !== 'number') throw new Error(`“${name(column)}” sütunu sayı içermiyor.`);
  if ((op === 'min' || op === 'max') && !ordered) throw new Error(`“${name(column)}” sütununda sayı veya tarih yok.`);
  // How many different values there are says nothing about any of them.
  if (column !== null && !['top', 'count', 'distinct'].includes(op) && options.masks.has(column))
    throw new Error(`“${name(column)}” sütunu maskeli. Bu hesap için önce maskeyi kaldırın.`);

  const typeOf = (column) => outputType(table, column);
  const meets = compileFilters(filters, typeOf);
  const doubts = compileDoubts(filters, typeOf);
  const place = column === null ? -1 : options.columns.indexOf(column);
  const byPlace = by === null ? -1 : options.columns.indexOf(by);
  const sums = ask.totals || asksForTotals([...options.filters, ...filters]) ? null : table.totals;
  const byOwn = by === null ? null : outputType(table, by);
  // Stray words among the dates do not matter to somebody who asks for months.
  const byType = byOwn && (ask.bucket ? measured(byOwn) : byOwn);
  const byDate = byType?.kind === 'date' && op !== 'top';
  const whole = createGroup();
  const wantsValues = op === 'median';
  const wantsDistinct = op === 'distinct';
  if (wantsValues) whole.values = [];
  if (wantsDistinct) whole.values = new Set();
  let wholeCounter = null;
  const purses = createPurses((sign) => ({ ...createGroup(), sign, values: wantsValues ? [] : null }));
  const groups = new Map();
  let bucket = byDate ? (ask.bucket ?? 'day') : null;
  let rows = 0;
  let hidden = 0;
  let misfits = 0;
  let empty = 0;
  let unread = 0;
  const totals = { count: 0, id: -1 };

  const add = (group, value, number, id) => {
    group.count++;
    if (wantsDistinct) {
      if (group.values instanceof Set) {
        group.values.add(value);
        if (group.values.size > 200000) {
          const counter = createCounter();
          for (const known of group.values) counter.add(known);
          group.values = counter;
          wholeCounter = counter;
        }
      } else group.values.add(value);
      return;
    }
    if (Number.isNaN(number)) return;
    group.used++;
    group.sum.add(number);
    if (number < group.min) [group.min, group.minId] = [number, id];
    if (number > group.max) [group.max, group.maxId] = [number, id];
    if (wantsValues) group.values.push(number);
  };

  await eachRow(table, { ...run, note: 'Hesaplanıyor' }, (values, id, isHidden, source, projector) => {
    const edit = table.edits.get(id);
    const read = (at) => projector.cell(source, edit, at);
    if (!meets(read)) {
      if (!sums?.has(id) && doubts?.(read, false) !== undefined) unread++;
      return;
    }
    if (sums?.has(id)) {
      if (!totals.count++) totals.id = id;
      return;
    }
    rows++;
    let value = '';
    let number = NaN;
    const shown = (at, own) => (at >= 0 ? { value: values[at], covered: isHidden(at) } : projector.aside(source, edit, own));
    if (wantsDistinct) value = projector.cell(source, edit, column);
    else if (column !== null) {
      const own = shown(place, column);
      value = own.value;
      if (own.covered && op !== 'top' && op !== 'count') {
        if (value) hidden++;
        return;
      }
    }
    if (column !== null) {
      if (!value.trim()) {
        empty++;
        return;
      }
      if (ordered && op !== 'top' && op !== 'count' && !wantsDistinct) {
        number = readOrdered(projector.cell(source, edit, column), type);
        if (Number.isNaN(number)) {
          misfits++;
          return;
        }
      }
    }
    add(whole, value, number, id);
    if (type.kind === 'number' && !Number.isNaN(number)) add(purses.of(projector.cell(source, edit, column)), value, number, id);
    if (by === null) return;
    let key = shown(byPlace, by).value.trim();
    let sort = key;
    const time = byDate && key ? readOrdered(key, byType) : NaN;
    if (!Number.isNaN(time)) sort = key = BUCKETS[bucket](time);
    const slot = byDate ? sort : fold(key);
    let group = groups.get(slot);
    if (!group) {
      if (groups.size >= GROUPS) {
        if (Number.isNaN(time) || !coarser[bucket])
          throw new Error(`“${name(by)}” sütununda 10.000’den fazla farklı değer var. Önce satırları süzün.`);
        regroup();
        add(findGroup(BUCKETS[bucket](time)), value, number, id);
        return;
      }
      group = { ...createGroup(), key };
      if (wantsValues) group.values = [];
      if (wantsDistinct) group.values = new Set();
      groups.set(slot, group);
    }
    add(group, value, number, id);
  });

  function findGroup(key) {
    let group = groups.get(key);
    if (!group) {
      group = { ...createGroup(), key };
      if (wantsValues) group.values = [];
      if (wantsDistinct) group.values = new Set();
      groups.set(key, group);
    }
    return group;
  }
  /** Days become months, months become years. */
  function regroup() {
    bucket = coarser[bucket];
    const old = [...groups.values()];
    groups.clear();
    for (const from of old) {
      const into = findGroup(/^\d{4}-/.test(from.key) ? from.key.slice(0, bucket === 'month' ? 7 : 4) : from.key);
      into.count += from.count;
      into.used += from.used;
      into.sum.add(from.sum.value);
      if (from.min < into.min) [into.min, into.minId] = [from.min, from.minId];
      if (from.max > into.max) [into.max, into.maxId] = [from.max, from.maxId];
      if (wantsValues) for (const value of from.values) into.values.push(value);
      if (wantsDistinct) for (const value of from.values) into.values.add(value);
    }
  }
  if (byDate && !ask.bucket) while (groups.size > 45 && coarser[bucket]) regroup();
  const { mixed } = purses;
  if (mixed && by !== null)
    throw new Error(`“${name(column)}” sütununda farklı para birimleri var, bunlar birbirine eklenemez. Önce satırları tek para birimine göre süzün.`);

  const distinctOf = (group) => group.values.size;
  const result = {
    ask: { ...ask, column, by, limit },
    op,
    column,
    by,
    bucket,
    kind: op === 'count' || op === 'distinct' || op === 'top' ? 'count' : type.kind,
    unit: op === 'count' || op === 'distinct' || op === 'top' ? undefined : type.unit,
    cents: op === 'count' || op === 'distinct' || op === 'top' ? undefined : type.cents,
    // A sum of years is no year, but the largest year is one.
    plain: op === 'min' || op === 'max' || op === 'median' ? type.plain : undefined,
    time: type.time,
    rows,
    hidden,
    misfits,
    empty,
    unread,
    totals,
    approximate: !!wholeCounter,
    value: column === null ? rows : valueOf(op, whole, distinctOf, type),
    id: op === 'min' ? whole.minId : op === 'max' ? whole.maxId : -1,
  };
  if (mixed) {
    result.purses = mixed.map((purse) => ({ sign: purse.sign, count: purse.count, value: valueOf(op, purse, distinctOf, type) }));
    result.value = NaN;
    result.id = -1;
  }
  if (by !== null) {
    const list = [...groups.values()].map((group) => ({
      key: group.key,
      count: group.count,
      value: valueOf(op, group, distinctOf, type),
    }));
    const usable = list.filter((group) => !Number.isNaN(group.value));
    const least = (ask.ranked ?? op) === 'min';
    const inOrder = !ask.ranked && op !== 'top';
    const place = ({ key }) => readPeriod(key) || Infinity;
    if (byDate && inOrder) usable.sort((a, b) => a.key.localeCompare(b.key));
    else if (byType.periods && inOrder) usable.sort((a, b) => place(a) - place(b) || a.key.localeCompare(b.key, 'tr'));
    else usable.sort((a, b) => (least ? a.value - b.value : b.value - a.value) || a.key.localeCompare(b.key, 'tr', { numeric: true }));
    result.total = usable.length;
    result.dated = byDate;
    // A time line loses its meaning when it is cut, so keep the latest part of it.
    result.latest = byDate && inOrder;
    result.groups = result.latest ? usable.slice(-Math.max(limit, 45)) : usable.slice(0, Math.max(limit, 200));
    if (op === 'sum' || op === 'count' || op === 'top') {
      const all = usable.reduce((sum, group) => sum + group.value, 0);
      for (const group of result.groups) group.share = all ? group.value / all : 0;
    }
  }
  return result;
}

/** What was asked, as a heading: "Tutar toplamı", "Şehir sütununa göre en küçük Tutar". */
export function answerTitle(table, { op, column, by }) {
  const name = column === null || column === undefined ? '' : columnName(table, column);
  const dated = name && measured(outputType(table, column)).kind === 'date';
  const own = {
    sum: `${name} toplamı`,
    avg: `${name} ortalaması`,
    median: `${name} ortancası`,
    min: `${dated ? 'en eski' : 'en küçük'} ${name}`,
    max: `${dated ? 'en yeni' : 'en büyük'} ${name}`,
    count: name ? `${name} sütununda dolu hücre sayısı` : 'satır sayısı',
    distinct: `farklı ${name} sayısı`,
    top: `${name} dağılımı`,
  }[op];
  if (by !== null && by !== undefined && op !== 'top') return `${columnName(table, by)} sütununa göre ${own}`;
  return name && own.startsWith(name) ? own : own[0].toLocaleUpperCase('tr') + own.slice(1);
}

/** How the columns of `answerRows` are written, for opening them again. */
export function answerNotation(table, result) {
  const amounts = { style: 'tr' };
  if (result.purses) return [undefined, amounts];
  return result.groups ? [outputType(table, result.by), amounts] : [amounts];
}

/** The answer as rows, ready to be opened as a table of its own. */
export function answerRows(table, result) {
  const { op, column } = result;
  const about = answerTitle(table, op === 'top' ? { op: 'count' } : { op, column });
  const write = (value) => (result.kind === 'date' ? isoDate(value, result.time) : String(value).replace('.', ','));
  if (result.purses) return [['Para birimi', about], ...result.purses.map(({ sign, value }) => [sign || '(yok)', write(value)])];
  if (!result.groups) return [[about], [write(result.value)]];
  return [
    [columnName(table, result.by), about],
    ...result.groups.map((group) => [group.key || '(boş)', write(group.value)]),
  ];
}
