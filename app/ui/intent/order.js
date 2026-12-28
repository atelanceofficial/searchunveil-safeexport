// Sorting: which column, and which end comes first.
import { setOptions } from './edits.js';
import { byPrice, isRowNoun } from './names.js';
import { nameFor, offer, tailsOf, typeFor } from './suggest.js';
import { columnsWith } from './titles.js';
import { NEGATIVE, PLURAL, VERBAL_NOUN } from './turkish.js';

const WAYS = {
  number: ['küçükten büyüğe', 'büyükten küçüğe'],
  date: ['eskiden yeniye', 'yeniden eskiye'],
  text: ['A’dan Z’ye', 'Z’den A’ya'],
  periods: ['takvim sırasıyla', 'takvimin tersine'],
};
const wayOf = ({ kind, periods }, descending) => (periods ? WAYS.periods : (WAYS[kind] ?? WAYS.text))[Number(descending)];
const NATURAL = { number: true, date: true };

/** `{ descending, kind, marks, sure }` from the words that speak of a direction. */
function direction(clause) {
  const pairs = [
    ['descending', true],
    ['ascending', false],
    ['newFirst', true, 'date'],
    ['oldFirst', false, 'date'],
    ['aToZ', false, 'text'],
    ['zToA', true, 'text'],
  ];
  const partial = (mark) => mark?.partial;
  for (const [key, descending, kind] of pairs) {
    const mark = clause.get(key);
    if (!mark || partial(mark)) continue;
    const turned = clause.get('reverse');
    return turned && kind === 'text' && !descending
      ? { descending: true, kind, marks: [mark, turned], sure: 1 }
      : { descending, kind, marks: clause.all(key), sure: 1 };
  }
  const place = clause.get('atTop') ?? clause.get('atBottom');
  const extreme = [
    ['most', true],
    ['highest', true],
    ['newest', true, 'date'],
    ['greater', true],
    ['fewest', false],
    ['lowest', false],
    ['oldest', false, 'date'],
    ['less', false],
  ]
    .map(([key, descending, kind]) => ({ mark: clause.get(key), descending, kind }))
    .find(({ mark }) => mark && !mark.partial);
  if (place && !place.partial) {
    const flip = place.key === 'atBottom' && !clause.get('atTop');
    if (!extreme) return null;
    return {
      descending: extreme.descending !== flip,
      kind: extreme.kind,
      marks: [place, extreme.mark, ...clause.all('atTop')],
      sure: 1,
    };
  }
  if (extreme && clause.get('sort')) return { ...extreme, marks: [extreme.mark], sure: 0.9 };
  // "stoku az olanlar", "maaşı yüksek olanlar": no limit is named, so they come first.
  const rough = extreme && /^(?:greater|less)$/.test(extreme.mark.key) && !clause.amounts.length && !clause.times.length;
  if (rough && clause.get('be', 'show') && !clause.get('which', 'per', 'average', 'median', 'total', 'remove', 'hide'))
    return { ...extreme, marks: [extreme.mark, ...clause.all('show')], sure: 0.8, rough: true };
  for (const [key, descending, kind] of pairs)
    if (partial(clause.get(key))) return { descending, kind, marks: [clause.get(key)], sure: 0.9 };
  return null;
}

export function readSorting(clause, context) {
  const { options } = context;
  const { table } = clause;
  const out = [];
  const push = (suggestion) => {
    const made = offer(clause, { kind: 'change', ...suggestion });
    if (made) out.push(made);
  };
  const reverse = clause.get('reverse');
  // "Ters sırala" is one phrase that holds the verb as well.
  const sort =
    clause.get('sort') ??
    (reverse && !reverse.partial && reverse.to - reverse.from > 1
      ? reverse
      : clause.weight <= 1
        ? clause.get('order')
        : undefined);
  const noun = clause.all('sort', 'order').find((mark) => mark.key === 'order' || mark.bits & VERBAL_NOUN);
  const off = clause.get('remove', 'cancel', 'restore', 'reset', 'clean', 'unwanted');
  if (noun && off && !off.partial && !clause.columns.length && !clause.amounts.length) {
    push({
      id: 'sort:off',
      title: 'Sıralamayı kaldır',
      detail: 'Satırlar dosyadaki sırasına döner.',
      icon: 'close',
      patch: setOptions({ sort: null }),
      base: 0.95,
      used: [noun, sort, off, clause.get('row')],
    });
    return out;
  }
  if (reverse && !reverse.partial && options.sort && !clause.columns.length) {
    const { column } = options.sort;
    const descending = !options.sort.descending;
    push({
      id: 'sort:reverse',
      title: `${columnsWith([nameFor(clause, column)])} ${wayOf(typeFor(clause, column), descending)} sırala`,
      icon: descending ? 'descending' : 'ascending',
      patch: (state) => ({ ...state, sort: state.sort && { ...state.sort, descending: !state.sort.descending } }),
      base: 0.9,
      used: [reverse, sort, noun],
    });
  }
  const way = direction(clause);
  if (!sort && !way) return bareColumn();
  if (sort && sort.bits & NEGATIVE && !(sort.bits & VERBAL_NOUN)) return out;
  if (clause.get('upper', 'lower', 'titleCase') && !clause.get('upper', 'lower', 'titleCase').partial && !sort)
    return out;

  // "Satırları ters çevir" turns the present order round. Without one there is nothing to turn.
  const turns = reverse && !reverse.partial && !clause.tokens.slice(reverse.from, reverse.to).some(({ word }) => /^sira/.test(word));
  if (turns && !way && !clause.columns.length && !clause.get('sort')) return out;

  const words = [
    sort,
    noun,
    ...clause.all('per', 'row', 'order', 'column', 'make', 'be', 'all', 'table', 'reverse', 'as'),
    ...(way?.marks ?? []),
  ];
  const bound = clause.conditions.filter(({ bare, weak }) => !bare && !weak).flatMap(({ used }) => used);
  const free = clause.columns.filter((ref) => !bound.includes(ref));
  // "Faturaları tarihe göre sırala": the rows are sorted, by the date.
  const things = free.filter((ref) => ref.bits & PLURAL && isRowNoun(clause, ref));
  const refs = things.length < free.length ? free.filter((ref) => !things.includes(ref)) : free;
  words.push(...tailsOf(clause, clause.columns), ...(refs !== free ? things : []));
  if (way?.rough && (refs.length !== 1 || refs[0].to !== way.mark.from || !table.byId.get(refs[0].column).adds))
    return out;
  const names = (ref) => Number(!!clause.at(clause.at(ref.to, 'column')?.to ?? ref.to, 'per'));
  function choose(id, base, used, strict = false) {
    const type = typeFor(clause, id);
    const natural = !!NATURAL[type.kind];
    const turned = !way && reverse;
    const descending = way ? way.descending : turned ? !natural : natural;
    const said = (down) => ({
      id: `sort:${id}:${down ? 'desc' : 'asc'}`,
      title: `${columnsWith([nameFor(clause, id)])} ${wayOf(type, down)} sırala`,
      icon: down ? 'descending' : 'ascending',
      patch: setOptions({ sort: { column: id, descending: down } }),
      used,
    });
    push({ ...said(descending), base, strict });
    if (!way && !turned) push({ ...said(!descending), base: base * 0.85, strict });
  }
  /** A column name alone: ordering by it is the most common wish. */
  function bareColumn() {
    if (
      clause.columns.length !== 1 ||
      clause.values.some((ref) => !ref.part && !ref.partial) ||
      clause.get('hide', 'remove', 'mask')
    )
      return out;
    const [ref] = clause.columns;
    const { flags } = table.byId.get(ref.column);
    choose(ref.column, flags ? 0.4 : 0.52, [ref, clause.get('per'), clause.get('column'), ...clause.categories], true);
    return out;
  }
  if (refs.length) {
    const [ref] = [...refs].sort((a, b) => names(b) - names(a) || b.quality - a.quality || a.from - b.from);
    const several = refs.length > 1 && clause.conditions.length === 0;
    for (const [i, { column }] of (several ? refs : [ref]).entries())
      if (i < 3)
        choose(column, (sort || way?.sure === 1 ? 0.96 : 0.7) - i * 0.12, [
          ...words,
          several ? refs[i] : ref,
          ...clause.categories,
        ]);
    return out;
  }
  // No column was named: the kind of order tells which ones can be meant.
  const asked =
    way?.kind ??
    (way && clause.get('descending', 'ascending', 'most', 'fewest', 'highest', 'lowest') ? 'number' : null);
  // Without a date the other columns are offered, and the remark says why.
  const noDates = (asked === 'date' || !!clause.get('dates')) && !table.columns.some(({ type }) => type.kind === 'date');
  const kind = noDates ? null : asked;
  const fits = (column) =>
    !column.hidden &&
    (kind === null
      ? true
      : kind === 'text'
        ? column.type.kind === 'text' || column.type.kind === 'boolean'
        : column.type.kind === kind);
  const rank = { number: 0, date: 1, text: 2, boolean: 3 };
  const picks = byPrice(clause, table.columns.filter(fits)).sort((a, b) =>
    kind ? 0 : rank[a.type.kind] - rank[b.type.kind] || b.adds - a.adds,
  );
  const only = picks.length === 1;
  for (const [i, { id, name }] of picks.slice(0, 4).entries()) {
    const before = out.length;
    choose(id, (way ? 0.88 : 0.6) - i * 0.05, words);
    if (!way) out.splice(before + 1);
    // The remark is worth more than the outcome that would take its place.
    if (noDates && out[before]) Object.assign(out[before], { detail: 'Tabloda tarih sütunu yok.', stays: true });
    else if (!only && way && out[before]) out[before].detail = `Sütun: ${name}`;
  }
  return out;
}
