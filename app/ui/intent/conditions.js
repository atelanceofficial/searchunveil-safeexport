// Turns descriptions of rows ("kaynağı boş olanlar", "1000'den fazla tıklama alanlar") into table conditions.
import { moveCondition } from '../../engine/filter.js';
import { fold } from '../../engine/text.js';
import { readBoolean, readDate, readNumber } from '../../engine/values.js';
import { daySpan, resolveTime, shiftDay } from './amounts.js';
import { freeRuns, rawText } from './clause.js';
import { valuesOf } from './edits.js';
import { weightOf } from './lexicon.js';
import { isMoney, isRowNoun, saysPrice } from './names.js';
import { covers, denies } from './suggest.js';
import { columnsWith, describe } from './titles.js';
import {
  ACCUSATIVE,
  DATIVE,
  GENITIVE,
  HAVING,
  INSTRUMENTAL,
  LACKING,
  LOCATIVE,
  NEGATIVE,
  NOMINATIVE,
  PLURAL,
  POSSESSIVE,
  RELATIVE,
  isDenied,
  uncapitalize,
} from './turkish.js';

const LINKS = new Set(['ve', 'veya', ',', 'ya', 'da', 'de', 'yahut', 'ile', '&', '/']);
const isNumber = (type) => type.kind === 'number';
const isDate = (type) => type.kind === 'date';

const ENDING = '(?:[iu]n?|[ae]|d[ae]n?|l[ae]r[a-z]*)?$';
const BELONGING = new RegExp(
  `^(?:ode|oden|yap|yapil|al|alin|ver|veril|kullan|kullanil|otur|yasa|calis|sec|secil|gonder|gonderil|iste|ed|edil|gid|sat|satil|gerceklestir)(?:y?[ae]n|m[iu]s)${ENDING}`,
);
const DEADLINES = [
  ['before', new RegExp(`^(?:gec|dol|gecik)(?:[ae]n|m[iu]s)${ENDING}`)],
  ['since', new RegExp(`^(?:yaklas[ae]n|(?:gel|gec|dol)m[ae](?:y[ae]n|m[iu]s))${ENDING}`)],
  ['upTo', new RegExp(`^gel(?:en|mis)${ENDING}`)],
];
/** "5000’e ulaşanlar", "5000’i bulmayanlar". */
const REACHED = new RegExp(`^(?:ulas|eris|bul)(?:(m[ae])(?:y[ae]n|m[iu]s)|[ae]n|m[iu]s)${ENDING}`);
/** Verbs that say where rows are, and what happens to them on a day. Any other verb speaks of something else. */
const STAYING = /^(?:ol|otur|yasa|calis|bulun|kal|gorev|yer)/;
const EVENT = /^(?:ol|ver|yap|gir|basla|bit|gel|git|al|sat|dog|kayd|olus|kes|duzenle|gonder|cik|ac|kapa|katil|imza|teslim|tamam|yayin)/;
const RUN_OUT = new RegExp(`^(?:(?:bit|tuken)(?:en|mis)|kalm[ae](?:y[ae]n|m[iu]s))${ENDING}`);
const LEFT = new RegExp(`^(?:kalanl[ae]r[a-z]*|(?:bit|tuken)m[ae](?:y[ae]n|m[iu]s)${ENDING})`);
const STOCK = /^(?:stok|stock|envanter|mevcut|kalan)/;
const SUPERLATIVES = ['most', 'fewest', 'highest', 'lowest', 'newest', 'oldest', 'frequent'];

const OPPOSITE = {
  in: 'out',
  out: 'in',
  contains: 'excludes',
  excludes: 'contains',
  empty: 'filled',
  filled: 'empty',
  gt: 'lte',
  gte: 'lt',
  lt: 'gte',
  lte: 'gt',
};
/** Opposites that leave empty and unreadable cells in the table, and that no later condition takes the place of. */
const PLAIN = { in: 'out', contains: 'excludes' };
/** Every row meets one of the two: a cell that is no number is neither "en az 5" nor "5’ten küçük". */
const HALVES = new Set(['in', 'out', 'contains', 'excludes', 'empty', 'filled']);
/** What is left when the rows that meet all of `filters` are taken out. */
export function leaveOut(filters) {
  const [{ op, ...rest }] = filters;
  return filters.length === 1 && PLAIN[op] ? { ...rest, op: PLAIN[op] } : { op: 'not', all: filters };
}

/** The conditions of a clause, in the order they were typed. */
export function readConditions(clause, source, { today, skip = [] } = {}) {
  const { table, tokens } = clause;
  const out = [];
  /** A limit for the number of rows, which no condition can hold. */
  let counts;
  const bound = new Set(skip);
  const columnOf = (id) => table.byId.get(id);
  const typeOf = (id) => columnOf(id).type;

  /** The column a value at `item` belongs to: the one named before it, after it, or the only one that fits. */
  function pick(item, fits, { exact = false, ranked = byAdding } = {}) {
    const usable = clause.columns.filter(
      (ref) => !skip.includes(ref) && fits(typeOf(ref.column), ref.column) && !isRowNoun(clause, ref),
    );
    const before = usable.filter((ref) => ref.to <= item.from).at(-1);
    // "Tutarı 100'den fazla ve Adedi 5 olan": a name behind the value only counts when none stands in front.
    const ref = before ?? usable.find((other) => other.from >= item.to);
    if (ref) return { id: ref.column, ref, others: ref.others.filter((id) => fits(typeOf(id), id)) };
    if (exact) return null;
    const all = ranked(table.columns.filter(({ id, type }) => fits(type, id)));
    const shown = all.filter(({ hidden }) => !hidden);
    const [first, ...others] = (shown.length ? shown : all).map(({ id }) => id);
    return first === undefined ? null : { id: first, ref: null, others, assumed: true };
  }

  /** "300’den büyük" is rather about an amount than about a year or a code. */
  const byAdding = (columns) => [...columns].sort((a, b) => b.adds - a.adds);
  /** "1000 TL" and "ucuz" speak of money; any other number is about the column whose values it really divides. */
  const dividedBy = (item) => (columns) => {
    const money = item.money || item.high?.money || saysPrice(clause) ? columns.filter(isMoney) : [];
    const limit = item.value ?? item.low.value;
    const divides = (column) => {
      column.numbers ??= (column.values ?? []).map((value) => readNumber(String(value), column.type.style));
      return column.numbers.some((n) => n < limit) && column.numbers.some((n) => n > limit);
    };
    const rank = new Map(columns.map((column) => [column, 4 * money.includes(column) + 2 * divides(column) + column.adds]));
    return [...columns].sort((a, b) => rank.get(b) - rank.get(a));
  };

  function add(place, filters, item, used, extra = {}) {
    for (const part of used) if (part) bound.add(part);
    out.push({
      column: place.id,
      others: place.others ?? [],
      assumed: !!place.assumed && !!place.others?.length,
      filters,
      at: item.from,
      used: [item, place.ref, ...used].filter(Boolean),
      ...extra,
    });
  }

  const holds = (refs, at) => refs.some((ref) => ref.from <= at && ref.to > at);
  /**
   * "=" or "≠" in front of a value. The word "değil" speaks of what stands in front of it, as in "İzmir değil Ankara";
   * only right behind a heading is it a sign: "şehir değil Ankara".
   */
  const signBefore = (from) => {
    const sign = clause.endingAt(from, 'equal', 'differs');
    if (!sign || !/^degil/.test(tokens[sign.from].word)) return sign;
    const heading = clause.columns.some(
      (ref) => ref.to === sign.from && ref.bits & (NOMINATIVE | POSSESSIVE) && !(ref.bits & PLURAL) && !isRowNoun(clause, ref),
    );
    return heading && !bound.has(sign) ? sign : undefined;
  };
  /** What denies the thing in front of it: "olmayan", "değil", "gelmeyenler", "edilmemiş", "ile ödemeyenler". */
  const denied = (at, isAbout = () => true) => {
    const word = clause.at(at, 'be', 'differs', 'contains', 'greater', 'less');
    if (word && (word.key === 'differs' || isDenied(word.bits))) return word;
    const verb = at + Number(at < clause.to && tokens[at].word === 'ile');
    const states = clause.values.filter(({ state }) => state);
    return verb < clause.to && denies(tokens[verb]) && !holds(states, verb) && isAbout(verb) ? { from: at, to: verb + 1 } : null;
  };
  /**
   * What stands behind a description and turns it around: "olmayanlar", "değil", "olanlar hariç", "arasındakiler
   * dışında". Two of them cancel each other out. Overlooked, they would do the opposite of what was asked for.
   */
  function turnedAt(at, { isNot = false, nor, link = clause.at(at, 'be'), isAbout, own } = {}) {
    const said = (link?.to ?? at) <= clause.to ? pastNoun(link?.to ?? at, own) : at;
    // "İptal olanları değil", "Ankara siparişlerini değil"
    const no = denied(at, isAbout) ?? (/^degil/.test(tokens[said]?.word ?? '') ? clause.at(said, 'differs') : undefined);
    const end = (no ?? link)?.to ?? at;
    const except = clause.at(end, 'except') ?? clause.at(pastNoun(end, own), 'except');
    // "Ne telefonu ne e-postası olmayanlar" says the same as "olanlar".
    const inner = nor ? true : isNot !== !!no;
    return { words: [link, no, except].filter(Boolean), inner, excepted: !!except, denied: inner !== !!except };
  }
  /** The word "ne" of "ne … ne de …" in front of the thing at `from`. */
  const norBefore = (from) => {
    const at = /^d[ae]$/.test(tokens[from - 1]?.word) ? from - 2 : from - 1;
    return clause.nor.includes(at) ? { from: at, to: from } : null;
  };
  /** "havale ile ödeyenler", "İzmir’de oturanlar": a verb that only says how the rows belong to the value. */
  function belongs(at) {
    let next = at;
    while (next < clause.to && /^(?:ile|tercih)$/.test(tokens[next].word)) next++;
    const free = next < clause.to && !holds([...clause.values, ...clause.columns], next);
    return free && BELONGING.test(tokens[next].word) ? { from: at, to: next + 1 } : null;
  }
  /** Past the noun behind a value: "Satış departmanı hariç", "İzmir siparişleri dışında". */
  function pastNoun(at, own = []) {
    const noun = clause.columns.find(({ from }) => from === at);
    // "Telefonu" in "ankara müşterileri telefonu olanlar hariç" begins the next condition.
    if (noun) return noun.bits & PLURAL || own.includes(noun.column) || isRowNoun(clause, noun) ? pastNoun(noun.to, own) : at;
    const word = clause.at(at, 'row', 'column');
    if (word) return pastNoun(word.to, own);
    return at < clause.to && tokens[at].kind === 'word' && weightOf(tokens[at]) < 1 ? pastNoun(at + 1, own) : at;
  }
  const nextIndex = (at) => {
    let next = at;
    while (next < clause.to && /^(?:daha|den|dan|tl|lira|adet|tane)$/.test(tokens[next].word)) next++;
    return next;
  };

  function comparison(item) {
    const at = nextIndex(item.to);
    const after = (key, op) => {
      const mark = clause.at(at, key) ?? clause.at(item.to, key);
      return mark && { op, mark };
    };
    const reached = item.bits & (ACCUSATIVE | DATIVE) && at < clause.to && REACHED.exec(tokens[at].word);
    const found =
      after('orMore', 'gte') ??
      after('orLess', 'lte') ??
      after('greater', 'gt') ??
      after('less', 'lt') ??
      after('until', 'lte') ??
      after('since', 'gte') ??
      (item.bits & ACCUSATIVE ? after('contains', 'gt') : null) ??
      (reached ? { op: 'gte', mark: { from: at, to: at + 1, bits: reached[1] ? NEGATIVE : 0 } } : null);
    // "1000’i geçmeyen", "5000’i aşmasın"
    if (found) return { op: found.op, used: [found.mark], to: found.mark.to, isNot: !!(found.mark.bits & NEGATIVE) };
    const lead = (key, op) => {
      const mark = clause.endingAt(item.from, key);
      return mark && { op, used: [mark] };
    };
    return (
      lead('orMore', 'gte') ??
      lead('orLess', 'lte') ??
      lead('atLeast', 'gte') ??
      lead('atMost', 'lte') ??
      lead('greater', 'gt') ??
      lead('less', 'lt') ??
      null
    );
  }

  /** "3'ten fazla sipariş veren müşteriler": how often somebody comes up is in no cell. "1000 altı siparişler" is. */
  function rowsFrom(at) {
    const noun = clause.columns.find((ref) => ref.from === at && isRowNoun(clause, ref));
    const verb = noun && /^(?:ver|yap|al[ai]|ol[am]|gec[ei]|bulun)/.test(tokens[noun.to]?.word ?? '') && noun.to < clause.to;
    const others = verb && clause.columns.some((ref) => ref !== noun && ref.quality >= 0.6 && typeOf(ref.column).kind === 'text' && !isRowNoun(clause, ref));
    return others ? [noun, { from: noun.to, to: noun.to + 1 }] : null;
  }

  function readNumbers() {
    const measured = (item) => (item.percent ? (type) => isNumber(type) && type.unit === '%' : isNumber);
    const place = (item) => {
      const ranked = dividedBy(item);
      return pick(item, measured(item), { ranked }) ?? pick(item, isNumber, { ranked });
    };
    const valueFor = (amount, id) =>
      amount.english !== undefined && typeOf(id).style === 'en' ? amount.english : amount.value;
    const isRowNumber = ({ to }) => clause.at(to, 'row', 'column', 'order');
    for (const range of clause.ranges) {
      if (isRowNumber(range)) continue;
      const where = place(range);
      if (!where) continue;
      const between = [range.to - 1, range.to, range.to + 1].map((at) => clause.at(at, 'between')).find(Boolean);
      const end = Math.max(range.to, between?.to ?? 0);
      const { words, ...turn } = turnedAt(end);
      add(
        where,
        [{ column: where.id, op: 'between', value: valueFor(range.low, where.id), to: valueFor(range.high, where.id) }],
        range,
        [between, ...words],
        turn,
      );
    }
    for (const amount of clause.amounts) {
      if (
        clause.ranges.some((range) => amount.from >= range.from && amount.to <= range.to) ||
        amount.ordinal ||
        isRowNumber(amount)
      )
        continue;
      const compared = comparison(amount);
      if (compared) {
        const where = place(amount);
        const end = nextIndex(compared.to ?? amount.to);
        const rows = where?.ref || amount.money ? null : rowsFrom(end);
        if (rows) counts = { op: compared.op, used: [amount, ...compared.used, ...rows] };
        else if (where) {
          const { words, inner, excepted } = turnedAt(end, { isNot: compared.isNot });
          // "5000’den büyük olmayanlar" is said plainly: at most 5000.
          const op = inner ? OPPOSITE[compared.op] : compared.op;
          const filter = { column: where.id, op, value: valueFor(amount, where.id) };
          add(where, [filter], amount, [...compared.used, ...words], { excepted, denied: excepted });
        }
        continue;
      }
      const equal = signBefore(amount.from);
      const where = pick(amount, isNumber, { exact: true });
      if (!where || where.ref.to > (equal?.from ?? amount.from) || (!equal && where.ref.to !== amount.from)) continue;
      const value = valueFor(amount, where.id);
      const { words, ...turn } = turnedAt(nextIndex(amount.to), { isNot: equal?.key === 'differs' });
      add(where, [{ column: where.id, op: 'between', value, to: value }], amount, [equal, ...words], {
        weak: !equal && !words.length,
        ...turn,
      });
    }
  }

  function yearsFor(id, { month, quarter }) {
    const { values = [], type } = columnOf(id);
    const all = new Set();
    const fitting = new Set();
    for (const value of values) {
      const time = readDate(String(value), type.order);
      if (Number.isNaN(time)) continue;
      const date = new Date(time);
      all.add(date.getUTCFullYear());
      const own = date.getUTCMonth();
      if (quarter ? Math.floor(own / 3) + 1 === quarter : own === month) fitting.add(date.getUTCFullYear());
    }
    const years = [...(fitting.size ? fitting : all)].sort((a, b) => b - a);
    return years.length ? years : [Number(today.slice(0, 4))];
  }

  function timeFilters(id, how, span) {
    const timed = typeOf(id).time;
    const next = shiftDay(span.end, 1);
    if (how === 'before') return [{ column: id, op: 'lt', value: span.start }];
    if (how === 'since') return [{ column: id, op: 'gte', value: span.start }];
    if (how === 'after')
      return [timed ? { column: id, op: 'gte', value: next } : { column: id, op: 'gt', value: span.end }];
    if (how === 'upTo')
      return [timed ? { column: id, op: 'lt', value: next } : { column: id, op: 'lte', value: span.end }];
    return timed
      ? [
          { column: id, op: 'gte', value: span.start },
          { column: id, op: 'lt', value: next },
        ]
      : [{ column: id, op: 'between', value: span.start, to: span.end }];
  }
  const TIME_WORDS = {
    before: 'öncesinde olan',
    since: 've sonrasında olan',
    after: 'sonrasında olan',
    upTo: 've öncesinde olan',
  };
  const timeSaid = (id, how, span) => {
    const label = span.label.replace(/^(?:Son|Bu|Geçen) /, uncapitalize);
    const tail = TIME_WORDS[how] ?? (span.unit === 'day' ? 'olan' : 'içinde olan');
    return `${columnsWith([columnOf(id).name], 'nom')} ${label} ${tail}`;
  };
  function addTime(where, how, span, item, used, extra) {
    add(where, timeFilters(where.id, how, span), item, used, { say: timeSaid(where.id, how, span), time: true, ...extra });
  }

  /** "kasım ayında bitenler" asks for the end date when there are several dates. */
  function ownDate(time) {
    const edge = clause.at(time.to, 'starts', 'ends');
    const names = { starts: /^(?:basla|ilk|acil)/, ends: /^(?:bit|son|kapan)/ }[edge?.key];
    const column =
      names && table.columns.find(({ type, words }) => isDate(type) && words.some((word) => names.test(word)));
    return column ? { id: column.id, ref: null, others: [] } : null;
  }

  /** "kasım ve aralık": neighbours in time make one stretch. */
  function joinedTimes() {
    const joined = [];
    for (let i = 1; i < clause.times.length; i++) {
      const [low, high] = [clause.times[i - 1], clause.times[i]];
      const linked = high.from > low.to && tokens.slice(low.to, high.from).every(({ word }) => LINKS.has(word));
      if (linked && !clause.spans.some((span) => span.from <= low.from && span.to >= high.to))
        joined.push({ from: low.from, to: high.to, low, high, joined: true });
    }
    return joined.length === 1 ? joined : [];
  }

  /** The column of years a year stands right behind: "yılı 2023 olanlar". */
  function yearColumn(item, ...times) {
    const ref = clause.columns.find((own) => own.to === item.from && typeOf(own.column).years && !skip.includes(own));
    return ref && times.every(({ unit }) => unit === 'year') ? { id: ref.column, ref, others: [] } : null;
  }

  function readTimes() {
    const isAbout = (at) => EVENT.test(tokens[at].word);
    for (const span of [...clause.spans, ...joinedTimes()]) {
      const years = yearColumn(span, span.low, span.high);
      const date = clause.at(span.to, 'dates');
      const { words, ...turn } = turnedAt(date?.to ?? span.to, { isAbout });
      const used = [clause.at(span.to - 1, 'between'), date, ...words];
      if (years) {
        bound.add(span.low).add(span.high);
        const filter = { column: years.id, op: 'between', value: span.low.year, to: span.high.year };
        add(years, [filter], span, used, turn);
        continue;
      }
      const where = pick(span, isDate);
      if (!where) continue;
      const year = span.high.start?.slice(0, 4) ?? yearsFor(where.id, span.high)[0];
      const [low, high] = [resolveTime(span.low, span.low.start?.slice(0, 4) ?? year), resolveTime(span.high, year)];
      if (!low || !high) continue;
      if (span.joined) {
        if (shiftDay(low.end, 1) !== high.start) continue;
        bound.add(span.low).add(span.high);
      }
      const label = `${low.label} ile ${high.label} arasında`;
      add(
        where,
        timeFilters(where.id, null, { start: low.start, end: high.end }),
        span,
        used,
        {
          say: `${columnsWith([columnOf(where.id).name], 'nom')} ${label} olan`,
          time: true,
          ...turn,
        },
      );
    }
    for (const time of clause.times) {
      if (bound.has(time) || clause.spans.some((span) => time.from >= span.from && time.to <= span.to)) continue;
      const counted = yearColumn(time, time);
      const where = counted ?? ownDate(time) ?? pick(time, isDate);
      if (!where) continue;
      const mark =
        clause.at(time.to, 'orMore', 'orLess', 'earlier', 'later', 'since', 'until') ??
        clause.endingAt(time.from, 'greater', 'less');
      const years = time.start ? [null] : yearsFor(where.id, time);
      const spans = years.map((year) => resolveTime(time, year)).filter(Boolean);
      if (!spans.length) continue;
      const how = {
        orMore: 'since',
        since: 'since',
        orLess: 'upTo',
        earlier: 'before',
        later: 'after',
        greater: 'after',
        less: 'before',
        until: spans[0].unit === 'day' ? 'upTo' : 'before',
      }[mark?.key];
      const end = Math.max(time.to, mark?.to ?? 0);
      const date = clause.at(end, 'dates');
      const at = date?.to ?? end;
      const verb = clause.at(at, 'starts', 'ends', 'contains');
      const { words, ...turn } = turnedAt(at, { isAbout, link: clause.at(at, 'be') ?? (verb && !isDenied(verb.bits) ? verb : undefined) });
      const used = [mark, date, ...words];
      if (counted) {
        const op = { since: 'gte', after: 'gt', upTo: 'lte', before: 'lt' }[how] ?? 'between';
        const filter = { column: where.id, op, value: time.year, ...(how ? {} : { to: time.year }) };
        add(where, [filter], time, used, turn);
        continue;
      }
      const [span, ...older] = spans;
      const extra = time.start ? {} : { note: `Yıl: ${span.start.slice(0, 4)}` };
      extra.spans = older.map((other) => () => ({
        span: other,
        filters: timeFilters(where.id, how, other),
        say: timeSaid(where.id, how, other),
      }));
      addTime(where, how, span, time, used, { ...extra, ...turn, bare: !!time.bare && !mark });
    }
  }

  /** "vadesi geçenler", "son kullanma tarihi yaklaşanlar": a date is measured against today. */
  function readDeadlines() {
    for (const ref of clause.columns) {
      // "vadesi geçenler", "vadesi bu ay dolanlar"
      const at = clause.times.find(({ from }) => from === ref.to)?.to ?? ref.to;
      if (skip.includes(ref) || !isDate(typeOf(ref.column)) || at >= clause.to) continue;
      const how = DEADLINES.find(([, pattern]) => pattern.test(tokens[at].word))?.[0];
      if (!how) continue;
      const item = { from: at, to: at + 1 };
      const said = out.find(({ time, column }) => time && column === ref.column);
      const verb = clause.at(at, 'contains', 'be', 'less', 'filled');
      const { words, ...turn } = turnedAt(at + 1);
      if (said) {
        said.used.push(item, ...words);
        if (turn.denied) Object.assign(said, turn);
      } else {
        const others = ref.others.filter((id) => isDate(typeOf(id)));
        addTime({ id: ref.column, ref, others }, how, daySpan(today), item, [verb, ...words], turn);
      }
      if (verb) bound.add(verb);
    }
  }

  /** "stokta olmayanlar", "tükenen ürünler", "izni kalmayanlar": nothing is left of it. */
  function readStock() {
    const runsOut = (at) => at < clause.to && RUN_OUT.test(tokens[at].word) && !holds(clause.values, at);
    const put = (id, ref, item, left, used) => {
      const filter = left ? { column: id, op: 'gt', value: 0 } : { column: id, op: 'between', value: 0, to: 0 };
      const { words, ...turn } = turnedAt(item.to);
      add({ id, ref, others: [] }, [filter], item, [...used, ...words], turn);
    };
    const stock = table.columns.find(({ adds, words }) => adds && words.some((word) => STOCK.test(word)));
    for (const ref of clause.columns) {
      if (skip.includes(ref) || !isNumber(typeOf(ref.column))) continue;
      const own = { from: ref.to, to: ref.to + 1 };
      if (runsOut(ref.to)) {
        const verb = clause.at(ref.to, 'ends', 'stay');
        if (verb) bound.add(verb);
        put(ref.column, ref, own, false, [verb]);
      } else if (ref.bits & POSSESSIVE && ref.to < clause.to && LEFT.test(tokens[ref.to].word)) {
        put(ref.column, ref, own, true, clause.each('stay', 'others', 'ends').filter(({ from }) => from === ref.to));
      } else if (ref.column === stock?.id && ref.bits & LOCATIVE) {
        const be = clause.at(ref.to, 'be', 'present', 'absent');
        if (be) put(ref.column, ref, be, be.key !== 'absent' && !isDenied(be.bits), [be]);
      }
    }
    if (!stock || out.some(({ column }) => column === stock.id) || clause.times.length) return;
    for (let at = clause.from; at < clause.to; at++) {
      if (!runsOut(at) || clause.columns.some(({ to }) => to === at)) continue;
      const verb = clause.at(at, 'ends', 'stay');
      if (verb) bound.add(verb);
      put(stock.id, null, { from: at, to: at + 1 }, false, [verb]);
      return;
    }
  }

  const byText = (id) => !isNumber(typeOf(id));
  const isSaid = (text, id) => columnOf(id).folded.some((value) => value.includes(text));
  const isAnywhere = (text) => {
    const wanted = fold(text);
    return table.columns.some(({ id }) => isSaid(wanted, id));
  };

  /** Texts in front of `mark`, several when they are joined by "veya". */
  function operandsBefore(mark) {
    const found = [];
    let at = mark.from;
    const fillers = [];
    const skipFillers = () => {
      while (at > clause.from) {
        const word = clause.endingAt(at, 'text', 'inside');
        if (word) fillers.push(word);
        else if (!/^(?:ile|la|le|gibi|bir)$/.test(tokens[at - 1].word)) return;
        at = word ? word.from : at - 1;
      }
    };
    skipFillers();
    while (at > clause.from) {
      const operand = operandEnding(at, mark);
      if (!operand) break;
      found.unshift(operand);
      at = operand.from;
      if (at - 1 > clause.from && LINKS.has(tokens[at - 1].word)) {
        at--;
        while (at - 1 > clause.from && LINKS.has(tokens[at - 1].word)) at--;
      } else break;
    }
    return { found, fillers };
  }

  const strongColumn = (at) => clause.columns.find((ref) => ref.quality >= 0.6 && ref.from <= at && ref.to > at);
  function operandEnding(at, mark) {
    const quote = clause.quotes.find((item) => item.to === at);
    if (quote) return { from: quote.from, to: quote.to, text: quote.value };
    const value = clause.values.find((item) => item.to === at && !bound.has(item));
    if (value) return { from: value.from, to: at, text: value.value, value };
    let from = at;
    while (from > clause.from) {
      const token = tokens[from - 1];
      // "/ ile başlayan": a sign on its own is looked for like any other text.
      if (token.kind === 'sign' && from === at && !/[,;:]/.test(token.word)) {
        from--;
        while (from > clause.from && tokens[from - 1].end === tokens[from].start) from--;
        break;
      }
      if (
        strongColumn(from - 1) ||
        // "müşteri adı a ile başlayanlar"
        clause.categories.some((mark) => !mark.partial && mark.to === from) ||
        token.kind === 'sign' ||
        clause.endingAt(from, 'inside', 'only', 'and', 'or', 'show', 'row', 'title', ...SUPERLATIVES)
      )
        break;
      if (!weightOf(token) && token.word.length > 1) break;
      from--;
    }
    if (from === at) return null;
    let text = rawText(clause, source, from, at);
    // "kampanyayı içeren", "A'yla başlayan"
    if (!tokens[at - 1].tail && /^icer/.test(tokens[mark.from].word))
      text = text.replace(/(?<=[aeıioöuü])y[ıiuü]$/u, '');
    // "indirimle bitenler"
    const bare = text.replace(/y?l[ae]$/u, '');
    if (/^(?:starts|ends)$/.test(mark.key) && bare && bare !== text && !isAnywhere(text) && isAnywhere(bare))
      text = bare;
    return { from, to: at, text };
  }

  function readTexts() {
    const marks = clause.each('starts', 'ends', 'contains').filter((mark) => !mark.partial && !bound.has(mark));
    for (const mark of marks) {
      if (clause.amounts.some((amount) => amount.to === mark.from && amount.bits & ACCUSATIVE)) continue;
      if (out.some(({ time, used }) => time && used.includes(mark))) continue;
      const { found, fillers } = operandsBefore(mark);
      const operands = found.length ? found : operandsAfter(mark);
      if (!operands.length || isTime(operands[0])) continue;
      addTexts(mark, operands, fillers);
    }
    // "notlarında kampanya olanlar", "içinde kampanya olanlar"
    for (const be of clause.each('be', 'present', 'absent')) {
      if (be.partial || bound.has(be)) continue;
      const { found, fillers } = operandsBefore(be);
      if (
        !found.length ||
        found.some(({ value }) => value && !value.part && !fillers.some(({ key }) => key === 'inside'))
      )
        continue;
      const place = clause.columns.find((ref) => ref.quality >= 0.7 && ref.bits & LOCATIVE && ref.to <= found[0].from);
      if (place || fillers.some(({ key }) => key === 'inside') || clause.endingAt(found[0].from, 'inside'))
        addTexts(be, found, fillers);
    }
    // "gmail kullananlar": a word that only stands inside of cells.
    for (let at = clause.from; at < clause.to; at++) {
      const token = tokens[at];
      const verb = clause.at(at + 1, 'be') ?? belongs(at + 1);
      if (!verb || verb.bits & NEGATIVE || token.kind !== 'word' || token.word.length < 4 || !weightOf(token)) continue;
      const known = [...clause.marks, ...clause.columns, ...clause.values, ...clause.times, ...clause.amounts];
      if (holds(known, at) || !isAnywhere(token.text)) continue;
      addTexts({ key: 'contains', from: at + 1, to: verb.to, bits: 0 }, [{ from: at, to: at + 1, text: token.text }], []);
    }
  }
  const isTime = (operand) => clause.times.some((time) => time.from < operand.to && operand.from < time.to);
  function operandsAfter(mark) {
    const quote = clause.quotes.find((item) => item.from >= mark.to && item.from <= mark.to + 1);
    return quote ? [{ from: quote.from, to: quote.to, text: quote.value }] : [];
  }

  function addTexts(mark, operands, fillers) {
    const item = { from: operands[0].from, to: operands.at(-1).to };
    for (const ref of clause.values) if (ref.from >= item.from && ref.to <= item.to) bound.add(ref);
    const texts = operands.map(({ text }) => text);
    const [value] = operands.map((operand) => operand.value).filter(Boolean);
    const wanted = fold(texts[0]);
    const where =
      pick(item, (_, id) => byText(id), { exact: true }) ??
      placeOf(value?.columns) ??
      placeOf(table.columns.filter(({ id }) => byText(id) && isSaid(wanted, id)).map(({ id }) => id));
    if (!where) return;
    // "Kampanya geçmesin" describes rows, "kampanya bulunmasın" is an order that already says no.
    const isNot = mark.key === 'absent' || !!(mark.bits & NEGATIVE && !clause.at(mark.from, 'unwanted'));
    const { words, ...turn } = turnedAt(mark.to, { isNot });
    let op = mark.key === 'starts' || mark.key === 'ends' ? mark.key : 'contains';
    const isEdge = op !== 'contains';
    if (turn.denied && !isEdge) op = 'excludes';
    const filter =
      texts.length > 1 ? { column: where.id, op, values: texts } : { column: where.id, op, value: texts[0] };
    const inner = clause.all('inside', 'text').filter((other) => other.to <= mark.from || other.from === mark.to);
    const used = [mark, ...words, ...fillers, ...inner, ...operands.map((operand) => operand.value)];
    add(where, [filter], item, used, isEdge ? turn : { excepted: turn.excepted });
  }
  const placeOf = (ids) => (ids?.length ? { id: ids[0], ref: null, others: ids.slice(1), assumed: true } : null);

  /** Values of one column side by side: "Google, Instagram ve Direkt", "ne Google ne Instagram". */
  function groupValues() {
    const isLink = ({ word }) => LINKS.has(word) || (word === 'ne' && !!clause.nor.length);
    const groups = [];
    for (const ref of clause.values) {
      // "kasımda bitenler" asks for a date, not for the state "Bitti".
      if (bound.has(ref) || (ref.state && out.some(({ time, used }) => time && covers(used, ref)))) continue;
      const group = groups.at(-1);
      const alike = group && !!group.denied === !!ref.denied;
      const shared = alike ? group.columns.filter((id) => ref.columns.includes(id)) : [];
      const linked = group && shared.length && tokens.slice(group.to, ref.from).every(isLink);
      if (linked) {
        group.refs.push(ref);
        Object.assign(group, { to: ref.to, columns: shared, bits: ref.bits, part: group.part || !!ref.part });
      } else
        groups.push({
          refs: [ref],
          from: ref.from,
          to: ref.to,
          columns: ref.columns,
          part: !!ref.part,
          bits: ref.bits,
          partial: ref.partial,
          denied: ref.denied,
        });
    }
    return groups;
  }

  /** "ankarada oturmayanlar" is about Ankara. "ankarada ödemeyenler" are people of Ankara who did not pay. */
  const isAboutValue = (at, bits) =>
    /^ode/.test(tokens[at].word)
      ? !!(bits & INSTRUMENTAL) || tokens[at - 1].word === 'ile'
      : !(bits & LOCATIVE) || STAYING.test(tokens[at].word);
  function readValues() {
    for (const group of groupValues()) {
      const named = clause.columns.filter((ref) => !skip.includes(ref));
      const fits = (ref) => group.columns.includes(ref.column) || ref.others.some((id) => group.columns.includes(id));
      const ref =
        named.filter((column) => column.to <= group.from && fits(column)).at(-1) ??
        named.find((column) => column.from === group.to && fits(column));
      const id = ref
        ? group.columns.includes(ref.column)
          ? ref.column
          : ref.others.find((other) => group.columns.includes(other))
        : group.columns[0];
      const where = { id, ref, others: ref ? [] : group.columns.slice(1), assumed: !ref };
      const texts = [...new Set(group.refs.flatMap(({ value, same = [] }) => [value, ...same]))];
      const equal = signBefore(group.from);
      // "satış departmanında olmayanlar": the name stands between the value and what is said about it.
      const name = ref?.from === group.to ? ref : null;
      const end = (name ?? group).to;
      const nor = norBefore(group.from);
      const { words, ...turn } = turnedAt(end, {
        nor,
        isNot: (equal?.key === 'differs') !== !!group.denied,
        link: clause.at(end, 'be') ?? belongs(end),
        isAbout: (at) => isAboutValue(at, (name ?? group).bits),
        own: group.columns,
      });
      const op = [group.part ? 'contains' : 'in', group.part ? 'excludes' : 'out'][Number(turn.denied)];
      add(where, [{ column: id, op, values: texts }], group, [...group.refs, equal, nor, ...words], {
        value: true,
        bare: !words.length && !equal && !nor && !ref && !(group.bits & RELATIVE),
        excepted: turn.excepted,
        part: group.part,
        partial: !!group.partial,
        rivals: group.refs[0].rivals ?? [],
      });
    }
  }

  const isBound = (ref) => out.some((condition) => condition.used.includes(ref));

  function readBlanks() {
    for (const mark of clause.each('blank', 'filled')) {
      if (mark.partial || clause.get('blankRows', 'blankColumns')?.from === mark.from) continue;
      const any = clause.columns.filter((ref) => !skip.includes(ref) && !isBound(ref));
      const ref =
        any.filter((column) => column.to <= mark.from).at(-1) ?? any.find((column) => column.from === mark.to);
      if (!ref) continue;
      const { words, excepted, ...turn } = turnedAt(mark.to);
      const empty = (mark.key === 'blank') !== turn.denied;
      const joined = any.filter(
        (column) => column.to <= ref.from && tokens.slice(column.to, ref.from).every(({ word }) => LINKS.has(word)),
      );
      for (const column of [...joined, ref])
        add(
          { id: column.column, ref: column, others: column.others },
          [{ column: column.column, op: empty ? 'empty' : 'filled' }],
          mark,
          words,
          { excepted },
        );
    }
    for (const ref of clause.columns) {
      if (skip.includes(ref) || isBound(ref) || ref.quality < 0.6) continue;
      // "Telefonu olmasın" wants it gone, it does not describe rows.
      if (clause.at(ref.to, 'unwanted') && !(ref.bits & (HAVING | LACKING))) continue;
      // "satış departmanında olmayanlar" is about "satış", not about an empty cell.
      if (clause.values.some((value) => !value.partial && value.to === ref.from && value.columns.includes(ref.column))) continue;
      const having = havingAt(ref.to);
      const word = clause.at(ref.to, 'absent', 'present', 'be') ?? having;
      const nor = norBefore(ref.from);
      const lacking = !!(ref.bits & LACKING && !(ref.bits & GENITIVE));
      const isNot = lacking || word?.key === 'absent';
      const at = having ? having.at : word && word.key !== 'be' ? word.to : ref.to;
      const { words, excepted, ...turn } = turnedAt(at, { nor, isNot, ...(having ? { link: having.link } : {}) });
      const state = ref.bits & (HAVING | LACKING) && stateOf(ref);
      if (state) {
        // "onaylılar", "onaysızlar" beside cells such as "Onaylandı"
        const filter = { column: ref.column, op: turn.denied ? 'out' : 'in', values: [state] };
        add({ id: ref.column, ref, others: [] }, [filter], ref, [nor, word, ...words], { excepted });
        continue;
      }
      const possessed = ref.bits & POSSESSIVE || isPossessed(ref);
      const owns = word && (possessed || (word.key === 'absent' && ref.bits & NOMINATIVE));
      if (!lacking && !owns && !nor && !(ref.bits & HAVING && ref.quality > 0.85)) continue;
      const filter = { column: ref.column, op: turn.denied ? 'empty' : 'filled' };
      add({ id: ref.column, ref, others: ref.others }, [filter], ref, [nor, word, ...words], { excepted });
    }
  }

  /** "Telefonu bulunanlar" and "telefonu kayıtlı olmayanlar" are asked for the way "olanlar" and "olmayanlar" are. */
  function havingAt(from) {
    const found = clause.at(from, 'contains');
    if (found && /^bulun/.test(tokens[from].word)) return { from, to: found.to, at: from, link: found };
    const isWord = from < clause.to && /^(?:kayitli|yazili|mevcut|belli|tanimli)$/.test(tokens[from].word) && !holds(clause.values, from);
    const link = isWord ? clause.at(from + 1, 'be') : undefined;
    return link && { from, to: link.to, at: from + 1, link };
  }

  /** "Son Kullanma Tarihi" already ends the way "tarihi olmayanlar" needs it. */
  const isPossessed = (ref) => {
    const { words, head } = columnOf(ref.column);
    return head > 1 && ref.quality >= 0.9 && /(?:s|[^aeiou])[iu]$/.test(words[head - 1]);
  };
  const stateOf = (ref) =>
    table.states.find(
      ({ column, words, stem, denied: no }) =>
        column === ref.column && words.length === 1 && !no && stem.startsWith(columnOf(column).words[0]),
    )?.value;

  /** "aktif olanlar", "kaç aktif kampanya var": a yes-or-no column used as an adjective. */
  function readYesNo() {
    for (const ref of clause.columns) {
      if (skip.includes(ref) || isBound(ref) || typeOf(ref.column).kind !== 'boolean') continue;
      const { words, inner, excepted } = turnedAt(ref.to);
      // "aktif kampanyalar"
      const describes =
        ref.quality >= 0.9 &&
        ref.bits & NOMINATIVE &&
        [...clause.columns, ...clause.values].some((other) => other.from === ref.to && other.bits & PLURAL);
      // "aktifler"
      const isGroup = ref.quality >= 0.9 && ref.bits & PLURAL && !clause.get('column', 'sort');
      if (!words.length && !describes && !isGroup && !clause.get('howMany', 'only', 'tally')) continue;
      if (clause.values.some((value) => value.columns.includes(ref.column) && !value.partial)) continue;
      const values = [
        ...new Set(
          (columnOf(ref.column).values ?? [])
            .map((text) => String(text).trim())
            .filter((text) => readBoolean(text) === !inner),
        ),
      ];
      const filter = { column: ref.column, op: excepted ? 'out' : 'in', values };
      if (values.length) add({ id: ref.column, ref }, [filter], ref, words, { excepted });
    }
  }

  /** "kaynağı Yandex olanlar", although Yandex was not seen in the table. */
  function readUnknown() {
    for (const ref of clause.columns) {
      if (skip.includes(ref) || isBound(ref) || !byText(ref.column) || isDate(typeOf(ref.column))) continue;
      const equal = clause.at(ref.to, 'equal', 'differs');
      const colon = tokens[ref.to]?.word === ':';
      const start = equal ? equal.to : ref.to + Number(colon);
      const used = [...bound, ...clause.marks.filter((mark) => mark.to <= ref.to)];
      const run = freeRuns(
        clause,
        [...used, ...clause.each('be', 'differs', 'except', 'only', 'show', 'row', 'filter', 'remove', 'hide', 'sort')],
        { from: start },
      )[0];
      if (!run || run.from !== start) continue;
      const { words, excepted, ...turn } = turnedAt(run.to, { isNot: equal?.key === 'differs' });
      if (!equal && !colon && !words.some(({ key }) => key !== 'except')) continue;
      const text = rawText(clause, source, run.from, run.to);
      const exact = tokens[run.from].kind === 'quote';
      add(
        { id: ref.column, ref, others: ref.others },
        [{ column: ref.column, op: [exact ? 'in' : 'contains', exact ? 'out' : 'excludes'][Number(turn.denied)], value: text }],
        run,
        [equal, ...words],
        { unseen: text, excepted },
      );
    }
  }

  readNumbers();
  readTimes();
  readDeadlines();
  readStock();
  readTexts();
  readYesNo();
  readBlanks();
  readValues();
  readUnknown();
  const found = withoutEmptyClaims(out).sort((a, b) => a.at - b.at);
  const parts = splitUp(clause, found);
  const finish = (list) => list.map((condition) => complete(condition, columnOf));
  const conditions = finish(unite(found));
  // Rows that meet one part or another, where the text names them as separate groups.
  if (parts.length > 1) conditions.parts = parts.map((part) => finish(unite(part)));
  if (counts) conditions.counts = counts;
  return conditions;
}

const OR = /^(?:veya|yahut|veyahut|ya)$/;
/**
 * "İzmir veya iptal", "izmirdekileri ve iptalleri": the parts of a description that each stand for rows of their own.
 * "Şehri İzmir ve durumu iptal olanlar" is one part, because one row has to be both. "Satıştaki müdürler ve muhasebedeki
 * stajyerler" asks for the same columns twice, so these are two parts.
 */
function splitUp({ tokens, marks, columns, values }, conditions) {
  const objects = [
    // "Kredi kartı" ends like an object without being one.
    ...values.filter(({ from, to, value }) => fold(tokens.slice(from, to).map((token) => token.text).join(' ')) !== fold(String(value).trim())),
    ...marks.filter((mark) => !mark.partial && !covers(values, mark)),
    ...columns.filter(({ bits }) => bits & PLURAL),
  ].filter(({ bits }) => bits & ACCUSATIVE);
  const parts = [];
  conditions.forEach((condition, i) => {
    const before = conditions[i - 1];
    const inside = (at) => conditions.some(({ used }) => used.some((part) => part.from <= at && part.to > at));
    const here = new Set(parts.at(-1)?.map(({ column }) => column));
    const again = new Set(conditions.slice(i).map(({ column }) => column).filter((column) => here.has(column)));
    const repeats = again.has(condition.column) && again.size > 1;
    const isApart = tokens.some(({ word }, at) => {
      if (!before || at <= before.at || at >= condition.at || inside(at)) return false;
      return OR.test(word) || (/^(?:ve|,|&|\+|ile)$/.test(word) && (repeats || objects.some(({ to }) => to === at)));
    });
    // Values of one column belong together: "kaynağı Google olan veya kaynağı Bing olan".
    if (!before || (isApart && before.column !== condition.column)) parts.push([]);
    parts.at(-1).push({ ...condition, used: [...condition.used] });
  });
  return parts;
}

/** In "adı Ayşe olanlar" the column is not asked to be filled in as well. */
function withoutEmptyClaims(conditions) {
  const rest = conditions.filter(
    ({ column, filters: [{ op }] }) =>
      op !== 'filled' || !conditions.some((other) => other.column === column && other.filters[0].op !== 'filled'),
  );
  for (const condition of conditions)
    if (!rest.includes(condition)) rest.find(({ column }) => column === condition.column).used.push(...condition.used);
  return rest;
}

/** "kaynağı Google olan veya kaynağı Bing olanlar" asks for one of two values. */
function unite(conditions) {
  const out = [];
  for (const condition of conditions) {
    const [filter] = condition.filters;
    const same = out.find(
      ({ filters: [other], column }) =>
        column === condition.column &&
        other.op === filter.op &&
        ['in', 'out', 'contains', 'excludes'].includes(filter.op),
    );
    if (!same) {
      out.push(condition);
      continue;
    }
    same.filters = [
      {
        column: filter.column,
        op: filter.op,
        values: [...new Set([...valuesOf(same.filters[0]), ...valuesOf(filter)])],
      },
    ];
    same.used.push(...condition.used);
    same.bare &&= condition.bare;
  }
  // "İzmir değil Ankara": what is in Ankara is not in İzmir anyway.
  for (const no of out.filter(({ filters: [{ op }], excepted }) => op === 'out' && !excepted)) {
    const yes = out.find(({ column, filters: [{ op }], excepted }) => column === no.column && op === 'in' && !excepted);
    const left = yes && valuesOf(yes.filters[0]).filter((value) => !valuesOf(no.filters[0]).includes(value));
    if (!left?.length) continue;
    yes.filters = [{ column: yes.column, op: 'in', values: left }];
    yes.used.push(...no.used);
    out.splice(out.indexOf(no), 1);
  }
  return out;
}

/** Adds the sentence of a condition, and turns it around where the text does. */
function complete(condition, columnOf) {
  const { name, type } = columnOf(condition.column);
  const [filter] = condition.filters;
  condition.say ??= describe(filter, name, type);
  if (condition.filters.length === 1 && HALVES.has(filter.op)) {
    const turned = { ...filter, op: OPPOSITE[filter.op] };
    condition.turned = { filters: [turned], say: describe(turned, name, type) };
  }
  const { filters, say } = condition;
  const others = {
    filters: [leaveOut(filters)],
    say: say.replace(/olan$/, 'olmayan').replace(/başlayan$/, 'başlamayan').replace(/biten$/, 'bitmeyen'),
  };
  // What stands in front of "hariç".
  if (condition.excepted) condition.straight = condition.turned ?? (condition.denied ? { filters, say } : others);
  if (condition.denied) {
    Object.assign(condition, others);
    delete condition.spans;
  }
  return condition;
}

/** The same condition asked of another column. */
export function elsewhere(condition, column, table) {
  const said = (id) => columnsWith([table.byId.get(id).name], 'nom');
  const next = {
    ...condition,
    column,
    others: [],
    assumed: false,
    filters: condition.filters.map((filter) => moveCondition(filter, () => column)),
  };
  next.say = condition.time
    ? condition.say.replace(said(condition.column), () => said(column))
    : describe(next.filters[0], table.byId.get(column).name, table.byId.get(column).type);
  return next;
}
