// Questions about the table, written the way answer() in engine/profile.js expects them.
import { NAME } from '../../engine/detect.js';
import { readConditions } from './conditions.js';
import { byPrice, findPerson, isMoney, isRowNoun, spends } from './names.js';
import { asksAboutRepeats, columnGroups, idsOf, nameFor, offer, tailsOf, typeFor } from './suggest.js';
import { capitalize, columnsWith, joinAttributes, joinNotes, nameOf } from './titles.js';
import { LOCATIVE, ORDER, PLURAL, POSSESSIVE, VERBAL_NOUN } from './turkish.js';

const BUCKETS = {
  daily: ['day', 'Günlere göre'],
  monthly: ['month', 'Aylara göre'],
  yearly: ['year', 'Yıllara göre'],
};
/** The last word of "en çok satış yapılan ay" */
const SPANS = { gun: 'daily', gunu: 'daily', ay: 'monthly', ayi: 'monthly', yil: 'yearly', yili: 'yearly', sene: 'yearly' };
const PIECES = /^(?:adet|aded|miktar|satilan|quantity|qty)/;
const MEASURED = { sum: 'toplamını', avg: 'ortalamasını', median: 'ortancasını' };

export function readAnswers(clause, context, source, today) {
  const { table } = clause;
  const { options } = context;
  const out = [];
  const push = (ask, base, used, detail, apart) => {
    if (ask.op !== 'count' && ask.column === undefined) return;
    const filters = conditions.flatMap((condition) => condition.filters);
    const full = {
      op: ask.op,
      ...(ask.column === undefined ? {} : { column: ask.column }),
      ...(ask.by === undefined ? {} : { by: ask.by }),
      ...(ask.bucket ? { bucket: ask.bucket } : {}),
      ...(ask.ranked ? { ranked: ask.ranked } : {}),
      ...(filters.length ? { filters } : {}),
      ...(ask.limit ? { limit: ask.limit } : {}),
    };
    const notes = [
      detail,
      filters.length ? capitalize(`Yalnızca ${joinAttributes(conditions.map(({ say }) => say))} satırlar.`) : null,
      ...conditions.map(({ note }) => note),
    ].filter(Boolean);
    const made = offer(clause, {
      id: ['ask', ask.op, ask.column, ask.by, ask.bucket, ask.ranked, ...filters.map((filter) => JSON.stringify(filter))].join(':'),
      kind: 'answer',
      title: titleOf(ask),
      detail: joinNotes(notes),
      icon: 'help',
      ask: full,
      ...(apart ? { apart } : {}),
      base,
      used: [...used, ...conditions.flatMap((condition) => condition.used)],
    });
    if (made) out.push(made);
  };
  const name = (id) => nameOf(nameFor(clause, id));
  const kindOf = (id) => typeFor(clause, id).kind;
  const adds = (id) => table.byId.get(id).adds;
  /** What a number is worth when nobody says how to put it together: rates have an average, but no total. */
  const amountOf = (id) => (table.byId.get(id).rate ? 'avg' : 'sum');

  const at = (...keys) => {
    const mark = clause.get(...keys);
    return mark && (!mark.partial || (mark.from === clause.from && mark.to === clause.to)) ? mark : null;
  };
  const total = at('total');
  const average = at('average');
  const median = at('median');
  // "ilk sipariş ne zaman", "son sipariş ne zaman"
  const when = clause.all('query').find(({ from, to }) => to - from === 2 && clause.tokens[to - 1].word === 'zaman');
  const edge = when && clause.tokens.slice(clause.from, clause.to).find(({ word }) => /^(?:ilk|son)$/.test(word))?.word;
  const highest = at('highest', 'newest') ?? (edge === 'son' ? when : null);
  const lowest = at('lowest', 'oldest') ?? (edge === 'ilk' ? when : null);
  // "hangi kanal daha çok tıklama getirmiş"
  const more = clause.get('which') && !clause.amounts.length ? at('greater') : null;
  const most = at('most') ?? more;
  const fewest = at('fewest');
  const howMany = at('howMany');
  const distinct = at('distinct') ?? (howMany && at('unique'));
  const frequent = at('frequent');
  const spread = at('spread');
  const which = at('which');
  const per = at('per', 'each');
  // "Birden fazla adet alanlar" names a column, it does not ask how many there are.
  const inCondition = (mark) =>
    clause.conditions.some(
      ({ bare, used }) =>
        !bare && used.some((ref) => ref?.column !== undefined && ref.from <= mark.from && ref.to >= mark.to),
    );
  const tally = clause.all('tally').find((mark) => !mark.partial && !inCondition(mark));
  const spending = spends(clause);
  const span = (most || fewest || highest || lowest) && spanAtEnd();
  const bucketKey = span?.key ?? Object.keys(BUCKETS).find((key) => at(key));
  const asking = [
    total,
    average,
    median,
    highest,
    lowest,
    most,
    fewest,
    howMany,
    distinct,
    frequent,
    spread,
    which,
    per,
    tally,
    bucketKey,
  ].some(Boolean);
  let conditions = [];
  if (asksAboutRepeats(clause)) return repeated();
  if (clause.get('sensitive') && !clause.columns.length) return out;
  // "Kaç sütun var" is not about the rows.
  if (howMany && !clause.columns.length && clause.at(howMany.to, 'column')) return out;
  if (clause.conditions.counts && howOften()) return out;
  // "Müdürlerin maaşını gizle" asks for no number.
  if (!asking && clause.each('remove', 'hide', 'clean', 'mask', 'anonymize', 'rename').some((mark) => mark.bits & ORDER && !mark.partial)) return out;
  if (!asking) return clause.conditions.length ? measured() : bareColumn();
  if (clause.get('atTop', 'atBottom') && !clause.get('atTop', 'atBottom').partial && !howMany) return out;
  if (at('sort', 'remove', 'hide', 'mask', 'rename') && !howMany && !which) return out;

  // The thing that is measured or grouped by is never itself a condition.
  const groupsAll = columnGroups(clause);
  const byGroup = findBy();
  // "Tıklama başına maliyet" is a ratio, and one column cannot answer it.
  const [divisor] = byGroup ? idsOf(byGroup) : [];
  if (divisor !== undefined && per && /^bas/.test(clause.tokens[per.from].word) && adds(divisor)) return out;
  const skip = byGroup ? byGroup.refs : [];
  conditions = readConditions(clause, source, { today, skip }).filter(
    ({ weak, bare, time, filters }) => !weak || (bare && (time || filters[0].op === 'in')),
  );
  if (!clause.amounts.length && !clause.times.length && !clause.values.length && !clause.quotes.length)
    conditions = conditions.filter(({ filters: [{ op }] }) => !['filled'].includes(op) || at('filled', 'present'));
  conditions = conditions.filter(({ partial }) => !partial);
  // "Toplam tutarı 1000'den fazla olan müşteriler": the limit is meant for sums, and a condition only knows single rows.
  const limits = byGroup || groupsAll.some(isKindOfThing) ? conditions.filter(isAboutSums) : [];
  conditions = conditions.filter((condition) => !limits.includes(condition));
  // "Toplam tutarı 1000'den fazla olanlar" asks for the rows; without a group there is no sum to compare.
  const forRows = conditions.some(isAboutSums);
  const smallest = limits.some(({ filters: [{ op }] }) => ['lt', 'lte'].includes(op));
  const bound = conditions.flatMap(({ used }) => used);
  const unbound = groupsAll.filter((group) => group !== byGroup && !group.refs.some((ref) => bound.includes(ref)));
  // "Siparişlerin toplam tutarı" is one amount, not one for each number of an order.
  const forAll = (total || average || median) && !per ? unbound.filter(({ refs, noun }) => !noun && refs.every((ref) => isRowNoun(clause, ref))) : [];
  const free = unbound.filter((group) => !forAll.includes(group));
  // "1000'den fazla ziyaretçi alan": a column behind a number may still be measured when it is the only one left.
  const ids = free.flatMap(idsOf);
  const numeric = ids.filter((id) => kindOf(id) === 'number');
  const dates = ids.filter((id) => kindOf(id) === 'date');
  const others = ids.filter((id) => !['number', 'date'].includes(kindOf(id)));
  let by = byGroup ? idsOf(byGroup)[0] : undefined;
  const bucket = bucketKey ? BUCKETS[bucketKey][0] : undefined;
  if (bucket && (by === undefined || kindOf(by) !== 'date'))
    by = dates[0] ?? table.columns.find(({ type }) => type.kind === 'date')?.id ?? by;
  const limit = limitOf();
  const said = [
    span,
    ...limits.flatMap(({ used }) => used),
    ...forAll.flatMap(({ refs }) => refs),
    ...[
      'total',
      'average',
      'median',
      'highest',
      'lowest',
      'most',
      'fewest',
      'howMany',
      'distinct',
      'frequent',
      'spread',
      'which',
      'per',
      'each',
      'tally',
      'newest',
      'oldest',
      'daily',
      'monthly',
      'yearly',
      'query',
      'be',
      'present',
      'show',
      'column',
      'row',
      'all',
      'give',
      'inside',
      'table',
      'contains',
      'unique',
      'greater',
      'only',
      'make',
      'dates',
      'cell',
      'text',
    ]
      .flatMap((key) => clause.all(key))
      .filter((mark) => !(mark.key === 'greater' && !most)),
    ...free.flatMap((group) => [...group.refs, group.noun]),
    ...(byGroup ? [...byGroup.refs, byGroup.noun] : []),
    limit?.item,
    spending,
    ...tailsOf(clause, clause.columns),
    edge && edgeItem(),
    ...clause.categories.filter((mark) => clause.columns.some((ref) => ref.from <= mark.from && ref.to >= mark.to)),
  ];

  const asksWhich = span || which || (bucketKey && clause.tokens[at(bucketKey).from].word === 'hangi');
  if (bucket && asksWhich && (most || fewest || highest || lowest) && bestSpan()) return out;
  if (frequent || (most && which && !numeric.length && others.length === 1 && by === undefined)) {
    for (const id of others.length ? others : ids) push({ op: 'top', column: id, limit: limit?.value }, 0.95, said);
    if (!ids.length && by !== undefined) push({ op: 'top', column: by, limit: limit?.value }, 0.95, said);
    if (out.length) return out;
  }
  /** Two products may share a name, but not a code: things are counted by the column that tells them apart. */
  const keyOf = (id) => {
    const ref = clause.columns.find((own) => own.column === id && own.quality < 0.9);
    const code = ref?.others.find((other) => table.byId.get(other).labels && !table.byId.get(other).named);
    return table.byId.get(id).named && code !== undefined ? code : id;
  };
  if (distinct && !total && !average) {
    const person = others.length ? null : findPerson(clause, NAME);
    if (person) said.push(person);
    const column = person?.column ?? [...others, ...ids, by].find((id) => id !== undefined);
    if (column !== undefined) {
      const listing = !howMany && !tally;
      push({ op: 'distinct', column: keyOf(column) }, listing ? 0.84 : 0.97, said);
      push({ op: 'top', column }, listing ? 0.9 : 0.6, said);
      return out;
    }
  }
  if (average) measure('avg', forRows ? 0.6 : 0.96);
  if (median) measure('median', forRows ? 0.6 : 0.96);
  if (highest || lowest) extremes(highest ? 'max' : 'min');
  if (total && !average) {
    if (measure('sum', forRows ? 0.6 : 0.96)) {
      if (howMany || tally) push({ op: 'count', by, bucket }, 0.5, said);
    } else push({ op: 'count', by, bucket }, howMany || at('row') ? 0.94 : 0.7, said);
  }
  if (out.length) return out;

  const counted = clause.amounts.every((item) => item.from >= limit?.item.from && item.to <= limit?.item.to);
  if ((most || fewest) && (numeric.length || counted)) {
    // "en çok ziyaretçi alan sayfa": add up per page;
    // "en çok satan şehir" counts rows when nothing can be added up.
    const person = others.length ? null : findPerson(clause, NAME);
    if (person) said.push(person);
    // The thing that is asked for comes last, unless the question names it: "en çok sipariş veren müşteri".
    const sure = free.filter(({ refs: [ref] }) => ref.quality >= 0.9 && others.includes(ref.column)).map(({ refs: [ref] }) => ref);
    const asked = which && sure.find((ref) => ref.from >= which.to);
    const group = by ?? asked?.column ?? sure.at(-1)?.column ?? others[0] ?? person?.column ?? (which ? (dates[0] ?? (numeric.length ? whoOrWhat() : undefined)) : undefined);
    // "En çok harcayan müşteri" adds up money, "en çok satan ürün" pieces; without a column for them it counts rows.
    const earned = spending && !/^sat/.test(clause.tokens[spending.from].word) ? moneyFirst().filter(isMoney)[0]?.id : undefined;
    const [column = earned] = numeric;
    if (column !== undefined && group !== undefined && group !== column)
      push(
        { op: amountOf(column), column, by: group, bucket, ranked: most ? (table.byId.get(group).type.periods ? 'max' : undefined) : 'min', limit: limit?.value },
        0.94,
        said,
        most ? undefined : 'En küçüğü en üstte.',
      );
    else if (column !== undefined) push({ op: most ? 'max' : 'min', column }, 0.86, said);
    else if (group !== undefined) {
      const measured = moneyFirst().filter(({ id }) => adds(id));
      const [sold] = spending ? measured.filter(({ words, head }) => PIECES.test(words[head - 1])) : [];
      if (sold)
        push(
          { op: 'sum', column: sold.id, by: group, ranked: most ? undefined : 'min', limit: limit?.value },
          0.92,
          said,
          most ? undefined : 'En küçüğü en üstte.',
        );
      if (!most) return out;
      push({ op: 'top', column: group, limit: limit?.value }, sold ? 0.75 : 0.88, said);
      for (const [i, { id }] of measured.slice(0, 2).entries())
        push({ op: amountOf(id), column: id, by: group, limit: limit?.value }, 0.7 - i * 0.05, said);
    }
    if (!ids.length && group === undefined) extremes(most ? 'max' : 'min');
    if (out.length) return out;
  }
  if (howMany && spending && !numeric.length && measure('sum', 0.95)) return out;
  if (howMany || tally) {
    const [column] = numeric.filter(adds);
    const isCount = at('row') || (tally && !(tally.bits & ORDER && !(tally.bits & VERBAL_NOUN)) && !howMany);
    if (column !== undefined && !at('row')) {
      push({ op: amountOf(column), column, by, bucket }, 0.93, said);
      push({ op: 'count', by, bucket }, 0.6, said);
    } else {
      const group = by ?? (which ? others[0] : undefined);
      const [text] = [...others, ...numeric].filter((id) => id !== group);
      const own = free.find((own_) => idsOf(own_).includes(text));
      push({ op: 'count', by: group, bucket }, isCount || conditions.length ? 0.95 : 0.94, said);
      if (text !== undefined && own)
        push({ op: 'distinct', column: keyOf(text), by: group, bucket }, conditions.length ? 0.9 : 0.955, said);
    }
    return out;
  }
  if (by !== undefined || spread || bucket) {
    const group = by ?? others[0] ?? dates[0] ?? ids[0];
    const [column] = numeric.filter((id) => id !== group && adds(id));
    if (group === undefined) return out;
    if (column !== undefined) {
      if (amountOf(column) === 'sum') push({ op: 'sum', column, by: group, bucket }, 0.9, said);
      push({ op: 'avg', column, by: group, bucket }, out.length ? 0.75 : 0.9, said);
    } else if (kindOf(group) === 'date') {
      push({ op: 'count', by: group, bucket }, 0.88, said);
      for (const { id } of table.columns.filter(({ id, type }) => type.kind === 'number' && isOpen(id) && adds(id)).slice(0, 1))
        push({ op: amountOf(id), column: id, by: group, bucket }, 0.7, said);
    } else push({ op: 'top', column: group }, spread ? 0.94 : 0.7, said);
  }
  return out;

  function isOpen(id) {
    return options.columns.includes(id) && !options.masks.has(id);
  }
  function spanAtEnd() {
    const small = ['which', 'query', 'be', 'show', 'present'].flatMap((key) => clause.all(key));
    let at = clause.to - 1;
    while (at > clause.from && small.some(({ from, to }) => from <= at && at < to)) at--;
    const key = SPANS[clause.tokens[at].word];
    return key && { key, from: at, to: at + 1 };
  }
  /** The best or the worst of all months: "en çok satış yapılan ay", "en düşük cirolu gün". */
  function bestSpan() {
    if (by === undefined || kindOf(by) !== 'date') return false;
    const ranked = most || highest ? 'max' : 'min';
    const [first] = moneyFirst().filter(({ id }) => adds(id));
    const column = numeric[0] ?? (spending || !most ? first?.id : undefined);
    const ask = { by, bucket, ranked, limit: limit?.value };
    const detail = ranked === 'max' ? 'En büyüğü en üstte.' : 'En küçüğü en üstte.';
    if (column !== undefined) push({ op: amountOf(column), column, ...ask }, 0.96, said, detail);
    push({ op: 'count', ...ask }, column === undefined ? 0.96 : 0.8, said, detail);
    return out.length > 0;
  }
  /** Numbers that can be measured when none is named: what is sold or paid matters more than how many pieces. */
  function moneyFirst() {
    const open = table.columns.filter(({ id, type }) => type.kind === 'number' && isOpen(id));
    return open.sort((a, b) => isMoney(b) - isMoney(a));
  }
  /** The values that occur more than once come first in a count. */
  function repeated() {
    conditions = clause.conditions.filter(({ bare, partial }) => !bare && !partial);
    const bound = conditions.flatMap(({ used }) => used);
    const refs = clause.columns.filter((ref) => !bound.includes(ref));
    const person = refs.length ? null : findPerson(clause, NAME);
    const words = ['repeats', 'howMany', 'which', 'tally', 'query', 'present', 'show', 'be', 'row', 'all', 'column', 'cell'];
    for (const [i, ref] of [...refs, person].filter(Boolean).slice(0, 2).entries())
      push(
        { op: 'top', column: ref.column },
        0.92 - i * 0.05,
        [ref, ...clause.categories, ...words.flatMap((key) => clause.all(key))],
        'Birden çok kez geçenler en üstte.',
      );
    return out;
  }

  /** "3'ten fazla sipariş veren müşteriler": how often each of them comes up, because no row knows it. */
  function howOften() {
    const { op, used } = clause.conditions.counts;
    const groups = columnGroups(clause).filter((group) => !group.refs.some((ref) => used.includes(ref)));
    conditions = clause.conditions.filter(
      ({ bare, partial, weak, time, filters, used: own }) =>
        !partial && (!weak || (bare && (time || filters[0].op === 'in'))) && !own.some((ref) => used.includes(ref)),
    );
    const group = groups.find(isKindOfThing);
    if (!group || clause.get('remove', 'hide', 'mask', 'sort')) return false;
    const few = ['lt', 'lte'].includes(op);
    push(
      { op: 'count', by: idsOf(group)[0], ranked: few ? 'min' : undefined },
      0.94,
      [...used, ...group.refs, group.noun, ...clause.all('which', 'query', 'be', 'present', 'show', 'give', 'contains', 'make', 'only')],
      `Sınır uygulanmaz, en ${few ? 'azı' : 'çoğu'} en üstte.`,
    );
    return out.length > 0;
  }
  /** "Müşteriler", but neither an amount nor the rows themselves. */
  function isKindOfThing(group) {
    return kindOf(idsOf(group)[0]) === 'text' && !group.refs.some((ref) => isRowNoun(clause, ref) || conditions.some(({ used }) => used.includes(ref)));
  }
  /** Whether "toplam" or "ortalama" stands right before the limit: "tutar toplamı 500'den az", "toplamı 1000'i geçen". */
  function isAboutSums({ time, value, filters: [{ op }], used: [{ from }] }) {
    if (time || value || ['in', 'out', 'empty', 'filled', 'contains', 'excludes'].includes(op)) return false;
    const known = [...clause.columns, ...clause.marks.filter(({ partial }) => !partial)];
    return clause
      .all('total', 'average', 'median')
      .some((mark) => mark.to <= from && clause.tokens.slice(mark.to, from).every((_, i) => known.some((own) => own.from <= mark.to + i && own.to > mark.to + i)));
  }

  /** The column behind "… göre", "her …", "hangi …". */
  function findBy() {
    for (const group of groupsAll) {
      if (clause.at(group.to, 'per') || clause.endingAt(group.from, 'each')) return group;
      const asked = clause.endingAt(group.from, 'which');
      if (
        asked &&
        (total || average || median || highest || lowest || most || fewest || howMany) &&
        groupsAll.length > 1
      )
        return group;
    }
    // "Kaynakların ortalama ziyaretçisi", "şehirlerdeki toplam tutar"
    const plural =
      groupsAll.length > 1 &&
      groupsAll.find(
        (group) =>
          group.bits & PLURAL &&
          kindOf(idsOf(group)[0]) !== 'number' &&
          !clause.values.length &&
          !group.refs.some((ref) => isRowNoun(clause, ref)),
      );
    return plural && (total || average || median || highest || lowest) ? plural : null;
  }

  function limitOf() {
    const amount = clause.amounts.find(
      (item) =>
        Number.isInteger(item.value) &&
        item.value > 0 &&
        item.value <= 200 &&
        !item.ordinal &&
        !conditionsUse(item) &&
        !item.percent,
    );
    if (!amount || !(most || fewest || highest || lowest || frequent || clause.tokens[amount.from - 1]?.word === 'ilk')) return null;
    const lead = clause.tokens[amount.from - 1]?.word === 'ilk';
    return { value: amount.value, item: lead ? { from: amount.from - 1, to: amount.to } : amount };
  }
  function conditionsUse(item) {
    return conditions.some(({ used }) => used.includes(item));
  }

  /**
   * "Ürün sütununun toplamı", or "toplam" where a column has that name: this column is meant and no other, even when
   * it holds nothing to add up. The reason for that is then the answer, instead of a number from somewhere else.
   */
  function meantOnly() {
    if (numeric.length) return undefined;
    const words = by === undefined ? ['total', 'average', 'median', 'highest', 'lowest'].flatMap((key) => clause.all(key)) : [];
    const isWord = ({ from, to, quality }) => quality >= 0.9 && words.some((mark) => from <= mark.from && to >= mark.to);
    const own = free.find((group) => others.includes(idsOf(group)[0]) && (group.noun || group.refs.some(isWord)));
    return own && idsOf(own)[0];
  }

  /** One suggestion per column that can be measured. */
  function measure(op, base) {
    const own = meantOnly();
    if (own !== undefined) return push({ op, column: own, by, bucket }, base, said), true;
    const open = moneyFirst().filter(({ id }) => id !== by).map(({ id }) => id);
    const fit = (id) => adds(id) && !(op === 'sum' && table.byId.get(id).rate);
    const options_ = numeric.length ? numeric : open.some(fit) ? open.filter(fit) : open;
    const loose = !numeric.length && ids.length > 0 && by === undefined ? others[0] : undefined;
    const group =
      by ??
      (numeric.length
        ? others.find(
            (id) =>
              !free.find(
                (own) => idsOf(own).includes(id) && own.bits & (LOCATIVE | POSSESSIVE) && own.bits & POSSESSIVE,
              ),
          )
        : loose);
    const before = out.length;
    for (const [i, column] of options_.slice(0, 3).entries())
      push(
        { op, column, by: group === column ? undefined : group, bucket, limit: limit?.value, ranked: smallest ? 'min' : undefined },
        (numeric.length || options_.length === 1 ? base : Math.min(base, 0.8)) - i * 0.06,
        said,
        limits.length
          ? `Sınır uygulanmaz, en ${smallest ? 'küçüğü' : 'büyüğü'} en üstte.`
          : numeric.length || options_.length === 1
            ? undefined
            : `Sütun: ${name(column)}`,
        // "Toplam tıklama ve gösterim": one line answers one of them.
        numeric.length > 1 && !i ? numeric.filter((id) => id !== column).map(name) : undefined,
      );
    return out.length > before;
  }

  function extremes(op) {
    const own = meantOnly();
    if (own !== undefined) return push({ op, column: own, by, bucket }, 0.95, said);
    const wantsDate = when ?? at('newest', 'oldest');
    // "en pahalı sipariş" is not about "Sipariş Tarihi".
    const named = dates.filter((id) =>
      clause.columns.some((ref) => ref.column === id && (ref.quality >= 0.9 || clause.at(ref.to - 1, 'dates'))),
    );
    const usable = (wantsDate ? dates : [...numeric, ...named]).filter((id) => id !== by);
    const fallback = byPrice(
      clause,
      table.columns.filter(({ id, type }) => isOpen(id) && id !== by && type.kind === (wantsDate ? 'date' : 'number')),
    ).map(({ id }) => id);
    const list = usable.length ? usable : fallback;
    const mark = op === 'max' ? highest : lowest;
    const best = op === 'max' && mark && clause.tokens[mark.from + 1]?.word.startsWith('iyi');
    const someone = by === undefined && !others.length ? findPerson(clause, NAME) : null;
    // "En eski çalışan" asks for a person, also without "kim".
    const person = limit || which || (wantsDate && someone?.from === wantsDate.to) ? someone : null;
    if (person) said.push(person);
    const group =
      by ??
      (limit || which || person || free.some((own) => idsOf(own).includes(others[0]) && !(own.bits & POSSESSIVE))
        ? (others[0] ?? person?.column ?? whoOrWhat())
        : undefined);
    // "En iyi müşterim" is the one with the highest total, not the one with the highest single amount.
    const [earned] = best && group !== undefined && !usable.length ? moneyFirst().filter(({ id }) => adds(id)) : [];
    if (earned)
      push({ op: amountOf(earned.id), column: earned.id, by: group, limit: limit?.value }, 0.96, said, `Sütun: ${name(earned.id)}`);
    for (const [i, column] of list.slice(0, 3).entries()) {
      push(
        { op, column, by: group, bucket, limit: limit?.value },
        (usable.length || list.length === 1 ? 0.95 : 0.8) - i * 0.06,
        said,
        usable.length || list.length === 1 ? undefined : `Sütun: ${name(column)}`,
      );
    }
  }

  /** "En yüksek 3 maaş": three lines need a name each. */
  function whoOrWhat() {
    const shown = table.columns.filter(({ id, type }) => options.columns.includes(id) && type.kind === 'text');
    const best =
      shown.find(({ flags }) => flags === NAME) ??
      shown.find((column) => column.named) ??
      shown.find(({ labels }) => labels) ??
      // The first column whose cells are all different: "Kampanya".
      shown.find(({ flags, values }) => !flags && context.rows > 1 && values?.length >= Math.min(context.rows, 60));
    return best?.id;
  }

  function titleOf({ op, column, by: group, bucket: size, limit: most_ }) {
    const lead =
      group === undefined
        ? ''
        : size
          ? `${BUCKETS[Object.keys(BUCKETS).find((key) => BUCKETS[key][0] === size)][1]} `
          : `${columnsWith([nameFor(clause, group)], 'dat')} göre `;
    const tail = 'göster';
    const first = most_ && group !== undefined && !size ? `${most_} ` : '';
    if (MEASURED[op]) return `${lead}${first && `en büyük ${first}`}${name(column)} ${MEASURED[op]} ${tail}`;
    if (op === 'max' || op === 'min') {
      const isDate = kindOf(column) === 'date';
      const word = op === 'max' ? (isDate ? 'en yeni' : 'en büyük') : isDate ? 'en eski' : 'en küçük';
      return `${lead}${lead ? word : capitalize(word)} ${first}${name(column)} değerini ${tail}`;
    }
    if (op === 'count') return lead ? `${lead}satır sayısını ${tail}` : 'Satırları say';
    if (op === 'distinct') return `${lead}${columnsWith([nameFor(clause, column)], 'loc')}ki farklı değerleri say`;
    return most_
      ? `${columnsWith([nameFor(clause, column)], 'loc')} en çok geçen ${most_} değeri ${tail}`
      : `${name(column)} dağılımını ${tail}`;
  }

  function edgeItem() {
    const from = clause.tokens.findIndex(({ word }, i) => i >= clause.from && word === edge);
    return { from, to: from + 1 };
  }

  /** "Kasım cirosu", "Google ziyaretçisi": a number of some of the rows. */
  function measured() {
    ({ conditions } = clause);
    const bound = conditions.flatMap(({ used }) => used);
    const [ref] = clause.columns.filter((own) => adds(own.column) && !bound.includes(own));
    const plain = conditions.every(({ value, time, partial }) => (value || time) && !partial);
    if (ref && plain && !clause.get('be', 'only', 'per'))
      push({ op: amountOf(ref.column), column: ref.column }, ref.bits & POSSESSIVE ? 0.95 : 0.8, [ref, clause.get('query')]);
    return out;
  }

  /** A column name on its own: what people usually ask about it. */
  function bareColumn() {
    if (clause.columns.length !== 1 || clause.values.some((ref) => !ref.part && !ref.partial)) return out;
    const [ref] = clause.columns;
    const query = clause.get('query');
    const used = [ref, query, clause.get('column'), ...clause.categories];
    const sure = query && !query.partial ? 0.8 : 0.46;
    if (adds(ref.column)) {
      const isRate = amountOf(ref.column) === 'avg';
      push({ op: isRate ? 'avg' : 'sum', column: ref.column }, sure, used);
      push({ op: isRate ? 'max' : 'avg', column: ref.column }, sure - 0.05, used);
    } else if (!typeFor(clause, ref.column).time && !table.byId.get(ref.column).flags)
      push({ op: 'top', column: ref.column }, sure, used);
    return out;
  }
}
