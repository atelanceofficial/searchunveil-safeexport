// Reads one command: which words mean something, which name columns or values, and what stays unexplained.
import { findAmounts, findRanges, findTimes } from './amounts.js';
import { DETECTORS } from '../../engine/detect.js';
import { GROUPS, TAILS, findMarks, stemsNear, weightOf } from './lexicon.js';
import { findColumns, findValues, guessValues, typoEnding } from './names.js';
import {
  ABLATIVE,
  ACCUSATIVE,
  DATIVE,
  GENITIVE,
  LINK,
  NEGATIVE,
  NOMINATIVE,
  ORDER,
  PARTICIPLE,
  POSSESSIVE,
  VERBAL_NOUN,
  nearEnding,
  saysNo,
  verbEnding,
} from './turkish.js';

const MEASURES = new Set(['total', 'average', 'median', 'highest', 'lowest', 'howMany', 'tally']);
/** Beside these, headings are listed: "sadece ürün adet tutar kalsın". */
const LISTING = new Set(['only', 'stay', 'hide', 'remove', 'unwanted']);
const overlaps = (a, b) => a.from < b.to && b.from < a.to;

/** Meanings of words with one letter wrong. */
function guessMarks(tokens, covered) {
  const marks = [];
  tokens.forEach((token, from) => {
    if (covered.has(from) || token.kind !== 'word' || token.tail || token.word.length < 4 || !weightOf(token)) return;
    for (const { key, pieces } of stemsNear(token.word[0])) {
      const [{ kind, stem }] = pieces;
      const bits = typoEnding(token.word, stem, (rest) =>
        kind === 'verb' ? verbEnding(stem, rest) : !rest ? NOMINATIVE : kind === 'noun' ? nearEnding(stem, rest) : 0,
      );
      if (bits) marks.push({ key, from, to: from + 1, bits, partial: false, quality: 0.8, guessed: true });
    }
  });
  return marks;
}

/** "Olarak" only links words, and "tutar" is an amount, unless somebody asks "açık tutar mısın". */
const isLookalike = ({ key, from }, tokens) =>
  key === 'be'
    ? tokens[from].word === 'olarak'
    : key === 'stay' && tokens[from].word === 'tutar' && !/^mis/.test(tokens[from + 1]?.word ?? '');

function readMarks(tokens, open) {
  const found = findMarks(tokens, open).filter((mark) => !isLookalike(mark, tokens));
  const whole = found.filter((mark) => !mark.partial);
  const covered = new Set();
  for (const { from, to } of whole) for (let at = from; at < to; at++) covered.add(at);
  const marks = found.filter(
    (mark) =>
      !mark.partial ||
      (open && tokens.length === 1) ||
      !whole.some((other) => other.from <= mark.from && other.to >= mark.to),
  );
  for (const { from, to } of marks) for (let at = from; at < to; at++) covered.add(at);
  for (const mark of marks) {
    // "dönüştüren" may be a verb of ours or a word about a column.
    if (mark.to - mark.from === 1 && mark.bits & PARTICIPLE && !(mark.bits & ORDER)) mark.guessable = true;
  }
  return { marks, covered };
}

/** "İletişim bilgileri" stands for every kind of them that the table holds. */
function spellOut(marks, table) {
  const present = table.columns.reduce((flags, column) => flags | column.flags, 0);
  const holds = (key) => present & DETECTORS.find((detector) => detector.key === key).flag;
  return marks.flatMap((mark) => {
    const members = mark.partial ? undefined : GROUPS[mark.key.slice(6)]?.filter(holds);
    return members?.length ? members.map((key) => ({ ...mark, key: `category:${key}`, group: true })) : [mark];
  });
}

/** "Bitiş tarihi" is the column "Bitiş", although other columns hold dates as well. */
function joinDates(columns, marks, table) {
  for (const ref of columns) {
    const word = ref.quality >= 0.7 && marks.find((mark) => mark.key === 'dates' && mark.from === ref.to && !mark.partial);
    if (!word || table.byId.get(ref.column).type.kind !== 'date' || !(ref.bits & NOMINATIVE)) continue;
    const generic = columns.findIndex((other) => other.from === word.from && other.quality < 0.7);
    if (generic >= 0) columns.splice(generic, 1);
    Object.assign(ref, { to: word.to, bits: word.bits });
  }
}

/** "Yetkili isimleri" are the cells of the column "Yetkili", not every name in the table. */
function joinNames(columns, marks) {
  for (const mark of marks.filter(({ key, partial }) => key === 'category:name' && !partial)) {
    const ref = columns.find(({ to, quality, bits }) => to === mark.from && quality >= 0.9 && bits & NOMINATIVE);
    if (!ref) continue;
    const generic = columns.findIndex((other) => other.from === mark.from && other.quality < 0.7);
    if (generic >= 0) columns.splice(generic, 1);
    Object.assign(ref, { to: mark.to, bits: mark.bits, called: true });
    marks.splice(marks.indexOf(mark), 1);
  }
}

/** Words that say whether a row has the thing named in front of them: "olmayan", "bulunan", "boş". */
const saysWhether = (marks, tokens, at) =>
  marks.some(
    ({ key, from, partial }) =>
      from === at &&
      !partial &&
      (['be', 'present', 'absent', 'blank', 'filled'].includes(key) || (key === 'contains' && tokens[at].word.startsWith('bulun'))),
  );
/**
 * "Telefon numarası olmayanlar" have no phone. Read as a text to look for in the cells, "numarası" would make them
 * the rows that have one.
 */
function joinTails(columns, marks, tokens, table) {
  const kinds = marks.filter(({ key, partial }) => key.startsWith('category:') && !partial);
  const flagOf = ({ key }) => DETECTORS.find((detector) => detector.key === key.slice(9))?.flag ?? 0;
  for (const ref of [...columns].sort((a, b) => b.quality - a.quality)) {
    if (!columns.includes(ref) || ref.quality < 0.6) continue;
    const kind = kinds.find((mark) => mark.from <= ref.from && mark.to > ref.to && flagOf(mark) & table.byId.get(ref.column).flags);
    const hasTail = ref.quality >= 0.9 && ref.bits & NOMINATIVE && TAILS.test(tokens[ref.to]?.word ?? '');
    const { from, to } = kind ?? { from: ref.from, to: ref.to + Number(!!hasTail) };
    if (to === ref.to || !/(?:s|[^aeiou])[iu]$/.test(tokens[to - 1].word) || !saysWhether(marks, tokens, to)) continue;
    for (const other of columns.filter((own) => own !== ref && own.from >= from && own.to <= to)) columns.splice(columns.indexOf(other), 1);
    Object.assign(ref, { from, to, bits: NOMINATIVE | POSSESSIVE });
  }
}

/** "İzni 10 günden fazla": the word behind the number belongs to the heading "İzin Günü", and closes the amount. */
function joinUnits(amounts, columns, table) {
  for (const amount of amounts) {
    const unit = columns.find((ref) => ref.from === amount.to && ref.quality < 0.9 && ref.bits & ABLATIVE);
    if (!unit || amount.ordinal || table.byId.get(unit.column).type.kind !== 'number') continue;
    Object.assign(amount, { to: unit.to, bits: unit.bits });
    if (columns.some((ref) => ref !== unit && ref.column === unit.column)) columns.splice(columns.indexOf(unit), 1);
  }
}

/** "Sil sütununu sil": a heading that is also a command is meant as a heading when "sütunu" or an ending follows. */
const isHeading = ({ from, to, bits }, tokens, marks) =>
  !!tokens[to - 1].tail ||
  !(bits & NOMINATIVE) ||
  marks.some((mark) => mark.key === 'column' && !mark.partial && mark.from === to && to > from);

/** "Gizle" and "maskele" could be "Gizli" and "Maske" with an ending, but they are orders. */
const isOrder = ({ from, to, bits }, tokens, marks) =>
  !(bits & NOMINATIVE) &&
  !tokens[to - 1].tail &&
  marks.some((mark) => mark.stem && !mark.partial && mark.from === from && mark.to === to) &&
  !marks.some((mark) => mark.key === 'column' && !mark.partial && mark.from === to);

/** A bare word such as "sil" or "toplam" does its usual work, although a column has the same name. */
function isCommandWord(ref, columns, marks) {
  const own = (mark) => !mark.partial && mark.from === ref.from && mark.to === ref.to;
  if (marks.some((mark) => own(mark) && mark.stem))
    return !marks.some((mark) => !mark.partial && mark.bits & ORDER && !own(mark));
  if (marks.some((mark) => LISTING.has(mark.key) && !mark.partial && !own(mark))) return false;
  return marks.some((mark) => own(mark) && MEASURES.has(mark.key)) && columns.some(({ from }) => from === ref.to);
}

/** "Adet toplamı" adds up the column "Adet", although there is a column "Toplam" as well. */
const isSumOf = (ref, columns, marks, table) =>
  !!(ref.bits & POSSESSIVE) &&
  marks.some((mark) => !mark.partial && mark.from === ref.from && mark.to === ref.to && ['total', 'average', 'median'].includes(mark.key)) &&
  columns.some(
    (own) => own.to === ref.from && own.quality >= 0.9 && own.column !== ref.column && table.byId.get(own.column).type.kind === 'number',
  );

/** "Ortalama fiyat" and "fiyat ortalaması" ask for an average, although some cells say "Ortalama". */
const isMeasure = (ref, columns, marks, table) =>
  marks.some((mark) => !mark.partial && MEASURES.has(mark.key) && mark.from === ref.from && mark.to === ref.to) &&
  columns.some(
    (own) =>
      (own.from === ref.to || (own.to === ref.from && ref.bits & POSSESSIVE)) &&
      !ref.columns.includes(own.column) &&
      table.byId.get(own.column).type.kind === 'number',
  );

/** "Tutar sütununun adını Fiyat yap" is about the heading "Tutar", although there is a column "Ad" as well. */
const isNameOf = (ref, columns, marks) =>
  !!(ref.bits & POSSESSIVE) &&
  marks.some((mark) => mark.key === 'title' && !mark.partial && mark.from === ref.from && mark.to === ref.to) &&
  [...columns, ...marks.filter(({ key, partial }) => key === 'column' && !partial)].some((own) => own.to === ref.from && own.bits & GENITIVE) &&
  marks.some((mark) => ['rename', 'make', 'change'].includes(mark.key) && !mark.partial && mark.bits & ORDER && mark.from >= ref.to);

/** "ikinci ad" when several columns are called "Ad"; without a number the others stay possible. */
function chooseTwins(columns, amounts, table) {
  const chosen = new Set();
  for (const ref of columns) {
    const { twins } = table.byId.get(ref.column);
    if (!twins) continue;
    const place = amounts.find((amount) => amount.ordinal && amount.to === ref.from && twins[amount.value - 1]);
    if (place) {
      Object.assign(ref, { from: place.from, column: twins[place.value - 1].id, others: [] });
      amounts.splice(amounts.indexOf(place), 1);
    } else {
      // "Ad ve Ad" names both.
      ref.column = (twins.find(({ id }) => !chosen.has(id)) ?? twins[0]).id;
      ref.others = twins.map(({ id }) => id).filter((id) => id !== ref.column);
    }
    chosen.add(ref.column);
  }
}

/** "Şehri boş olan satırlar" are rows without a city, not blank rows. */
const openUp = (marks, columns, tokens) =>
  marks.flatMap((mark) => {
    if (mark.key !== 'blankRows' || mark.partial || !columns.some(({ to, quality }) => to === mark.from && quality >= 0.6)) return [mark];
    const word = (at, key, bits = NOMINATIVE) => ({ ...mark, key, from: at, to: at + 1, bits });
    const parts = [word(mark.to - 1, 'row', mark.bits)];
    for (let at = mark.from; at < mark.to - 1; at++)
      if (/^bos/.test(tokens[at].word)) parts.push(word(at, 'blank'));
      else if (/^ol/.test(tokens[at].word)) parts.push(word(at, 'be', PARTICIPLE));
    return parts;
  });

/** Everything known about the text, before it is cut into commands. */
export function readText(tokens, open, table, today) {
  const { marks: found, covered } = readMarks(tokens, open);
  const marks = spellOut(found, table);
  let columns = findColumns(tokens, table, { marks, open }).filter((ref) => !isOrder(ref, tokens, marks));
  columns = columns.filter((ref) => !isSumOf(ref, columns, marks, table) && !isNameOf(ref, columns, marks));
  const headings = columns.filter((ref) => ref.quality >= 0.9 && isHeading(ref, tokens, marks));
  const spoken = openUp(marks, columns, tokens).filter(
    (mark) => mark.key.startsWith('category:') || !headings.some((ref) => mark.from >= ref.from && mark.to <= ref.to),
  );
  columns = columns.filter(
    (ref) => ref.to - ref.from > 1 || headings.includes(ref) || !isCommandWord(ref, columns, spoken),
  );
  let values = findValues(tokens, table, { marks, open }).filter((ref) => !isMeasure(ref, columns, marks, table));
  const named = columns.filter(({ quality }) => quality >= 0.9);
  // Words inside a heading such as "Toplam Tutar" are not commands, unless a longer phrase swallows them.
  const kept = spoken.filter(
    (mark) =>
      !named.some(
        (ref) =>
          ref.to - ref.from > 1 && mark.from >= ref.from && mark.to <= ref.to && !mark.key.startsWith('category:'),
      ),
  );
  columns = columns.filter(
    (ref) =>
      ref.quality >= 0.7 ||
      !kept.some(
        (mark) =>
          !mark.partial &&
          mark.to - mark.from > 1 &&
          mark.from <= ref.from &&
          mark.to >= ref.to &&
          ref.to - ref.from < mark.to - mark.from,
      ),
  );
  // "Kaynak'ı Kanal yap": the second word is not one more name for the same column.
  columns = columns.filter((ref) => ref.quality > 0.5 || !named.some(({ column }) => column === ref.column));
  joinDates(columns, marks, table);
  joinNames(columns, kept);
  joinTails(columns, kept, tokens, table);
  // "Kapıda ödeme" is a value, although "Ödeme" is a heading as well.
  columns = columns.filter(
    (ref) => !values.some((value) => !value.part && !value.partial && value.to - value.from > ref.to - ref.from && value.from <= ref.from && value.to >= ref.to),
  );
  const strong = columns.filter(({ quality }) => quality >= 0.7);
  values = values.filter(
    (ref) =>
      !strong.some(
        (column) =>
          overlaps(ref, column) &&
          (column.quality >= 0.9 ? column.to - column.from >= ref.to - ref.from : ref.part || ref.partial),
      ),
  );
  columns = columns.filter(
    (ref) => ref.quality >= 0.7 || !values.some((value) => !value.part && !value.partial && overlaps(value, ref)),
  );
  for (const { from, to, quality } of [...columns, ...values])
    if (quality > 0.6) for (let at = from; at < to; at++) covered.add(at);
  const blocked = [...named, ...values.filter((ref) => !ref.part && ref.to - ref.from > 1)];
  const hasDates = table.columns.some(({ type }) => type.kind === 'date');
  const phrases = [...named, ...values.filter((ref) => !ref.part && !ref.partial && ref.to - ref.from > 1)];
  const times = findTimes(tokens, today).filter(
    (time) => !phrases.some((ref) => overlaps(ref, time)) && hasDates && (!time.bare || !isCount(tokens, time)),
  );
  values = values.filter((ref) => !times.some((time) => overlaps(ref, time)));
  const amounts = findAmounts(tokens).filter(
    (amount) =>
      !blocked.some((ref) => overlaps(ref, amount)) &&
      !times.some((time) => overlaps(time, amount)) &&
      !amount.weak &&
      // "Birden fazla boşluk" counts nothing in the cells.
      !(amount.loose && kept.some((mark) => !mark.partial && mark.from === amount.from && mark.to > amount.to)),
  );
  for (const { from, to } of [...times, ...amounts]) for (let at = from; at < to; at++) covered.add(at);
  chooseTwins(columns, amounts, table);
  joinUnits(amounts, columns, table);
  const guesses = guessMarks(tokens, covered);
  for (const { from } of guesses) covered.add(from);
  values.push(...guessValues(tokens, table, covered));
  // "Yörem Gıda’nın" holds no verb, although "gıdanın" looks like one.
  const inPhrase = (mark) =>
    phrases.some((ref) => ref.value && mark.from >= ref.from && mark.to <= ref.to && mark.to - mark.from < ref.to - ref.from);
  const settled = kept.filter(
    (mark) =>
      !inPhrase(mark) &&
      (!mark.partial || !times.some((time) => overlaps(mark, time))) &&
      // "2. sıraya koy" is a place among the columns.
      !(mark.key === 'sort' && amounts.some(({ ordinal, to }) => ordinal && to === mark.from)) &&
      // "3 numaralı" has nothing to do with phone numbers.
      !(
        mark.key.startsWith('category:') &&
        amounts.some(({ ordinal, from, to }) => ordinal && mark.from >= from && mark.to <= to)
      ),
  );
  return {
    tokens,
    open,
    table,
    marks: [...settled, ...guesses].sort((a, b) => a.from - b.from),
    columns,
    values,
    times,
    amounts,
    ranges: findRanges(tokens, amounts),
    spans: findRanges(tokens, times),
  };
}

/** "500 ile 2000 arası" is a range of numbers, unless it starts with a year. */
const endsRange = (tokens, from) =>
  /^(?:ile|ve|-)$/.test(tokens[from - 1]?.word ?? '') &&
  /^\d+$/.test(tokens[from - 2]?.word ?? '') &&
  !/^(?:19|20)\d\d$/.test(tokens[from - 2].word);

/** "2000'den fazla" counts something; "2000'den sonra" is a year. */
const isCount = (tokens, { from, to }) =>
  endsRange(tokens, from) ||
  /^(?:fazla|az|buyuk|kucuk|cok|yuksek|dusuk|ustu|uzeri|alti|tl|lira|satir|kayit|asan)/.test(tokens[to]?.word ?? '');

/** The part of a text that holds one command. */
export function cut(text, from, to) {
  const within = (item) => item.from >= from && item.to <= to;
  const clause = {
    tokens: text.tokens,
    table: text.table,
    from,
    to,
    open: text.open && to === text.tokens.length,
    marks: text.marks.filter(within),
    columns: text.columns.filter(within),
    values: text.values.filter(within),
    times: text.times.filter(within),
    amounts: text.amounts.filter(within),
    ranges: text.ranges.filter(within),
    spans: text.spans.filter(within),
  };
  return finish(clause);
}

/** Verbs that take "maskeleme" as a noun: "maskeleme yap", "maskeleme istemiyorum". */
const TAKING = new Set(['make', 'unwanted', 'remove', 'cancel', 'be', 'give']);
/** Nobody types these as nouns: "gösterme", "açık bırakma", "yapma" say no. */
const PLAIN_ORDERS = new Set(['show', 'open', 'stay', 'make', 'allow', 'give']);
const COMPOUNDS = new Set(['mask', 'anonymize', 'hide']);
const ADVERBS = new Set(['partial', 'full', 'alias', 'only', 'then', 'initials', 'edges', 'toStart', 'toEnd']);

/**
 * "Silme" is both "do not delete" and "the deleting"; the words around it decide. "Telefonu maskeleme" says no,
 * "telefon maskeleme" is the masking of phone numbers. What stays open keeps both meanings.
 */
function settle(clause, mark) {
  const { tokens } = clause;
  const next = tokens[mark.to]?.word ?? '';
  // "Silmeden önce" and "maskelemeden sonra" only say when.
  if (mark.bits & NEGATIVE && mark.bits & LINK && /^(?:once|sonra)/.test(next)) return { ...mark, bits: VERBAL_NOUN | ABLATIVE };
  if (!(mark.bits & NEGATIVE && mark.bits & VERBAL_NOUN) || mark.partial) return mark;
  const noun = { ...mark, bits: mark.bits & ~NEGATIVE };
  const no = { ...mark, bits: (mark.bits & ~(VERBAL_NOUN | NOMINATIVE)) | ORDER };
  if (clause.marks.some((other) => other.from === mark.to && !other.partial && TAKING.has(other.key))) return noun;
  if (/^(?:islem|mod|ayar)/.test(next)) return noun;
  if (tokens.slice(clause.from, mark.from).some(({ word }) => /^(?:hicbir|sakin$|asla$)/.test(word))) return no;
  if (PLAIN_ORDERS.has(mark.key)) return no;
  const objects = [...clause.columns, ...clause.values, ...clause.marks]
    .filter((item) => item.to <= mark.from && !item.partial && !(item.bits & (ORDER | LINK)) && !ADVERBS.has(item.key))
    .sort((a, b) => b.to - a.to);
  // "Müşteri adı maskeleme" is a compound, "adı" is no object in it.
  const nouns = [...clause.columns, ...clause.values, ...clause.categories];
  const isNoun = (at) => {
    if (at < clause.from || tokens[at].kind !== 'word' || !weightOf(tokens[at])) return false;
    const own = nouns.find(({ to }) => to === at + 1);
    return own ? !!(own.bits & NOMINATIVE) : !clause.marks.some(({ from, to }) => from <= at && to > at);
  };
  // "Telefon numaraları", but not "e postaları" or "kişisel verileri"
  const isCompound = (item) =>
    COMPOUNDS.has(mark.key) &&
    item.bits & NOMINATIVE &&
    (isNoun(item.from - 1) || (item.to - item.from > 1 && nouns.includes(item) && tokens[item.from].word.length > 2));
  // "Tutarı sona taşıma", "telefona maske koyma"
  if (objects.some((item) => item.bits & ACCUSATIVE && !isCompound(item)) || (objects.length && objects[0].bits & DATIVE)) return no;
  // "Dosyayı kapatma" is known as a whole, and "faturayı" in front of the verb may be a word of its own.
  const [from, to] = mark.to - mark.from > 1 ? [mark.from, mark.to - 1] : [Math.max(mark.from - 1, clause.from), mark.from];
  const takes = tokens
    .slice(from, to)
    .some(({ word, kind }, i) => kind === 'word' && word !== 'geri' && !explained(from + i) && /(?:[^aeiou][iu]|[aeiou][yn][iu])$/.test(word));
  if (takes) return no;
  return objects.length && COMPOUNDS.has(mark.key) ? noun : mark;

  function explained(at) {
    return mark.to - mark.from === 1 && [...clause.columns, ...clause.values, ...clause.marks].some((item) => item.from <= at && item.to > at);
  }
}

function finish(clause) {
  // "Ne uzman ne müdür" is neither of them, whatever the verb says.
  clause.nor = [];
  for (let at = clause.from; at < clause.to; at++)
    if (clause.tokens[at].word === 'ne' && !/^(?:kadar|zaman|var|oldu|ise)/.test(clause.tokens[at + 1]?.word ?? '')) clause.nor.push(at);
  if (clause.nor.length < 2) clause.nor = [];
  clause.marks = clause.marks.filter(({ from, to }) => to - from > 1 || !clause.nor.includes(from));
  clause.categories = clause.marks.filter(({ key }) => key.startsWith('category:'));
  clause.marks = clause.marks.map((mark) => settle(clause, mark));
  const byKey = new Map();
  for (const mark of clause.marks) {
    if (!byKey.has(mark.key)) byKey.set(mark.key, []);
    byKey.get(mark.key).push(mark);
  }
  const bestOf = (marks) => {
    let best;
    for (const mark of marks) {
      if (!mark.partial && !mark.guessed) return mark;
      if (!best || (best.partial && !mark.partial)) best = mark;
    }
    return best;
  };
  /** Every word of these kinds, and the best one of them, whether it says yes or no. */
  clause.each = (...keys) => keys.flatMap((key) => byKey.get(key) ?? []);
  clause.any = (...keys) => bestOf(clause.each(...keys));
  /** The same without "olmayan" or "silmeyin": whoever reads on over a word that says no would do the opposite. */
  clause.all = (...keys) => clause.each(...keys).filter(({ bits }) => !saysNo(bits));
  clause.get = (...keys) => bestOf(clause.all(...keys));
  const longest = (edge, at, keys) => {
    let best;
    for (const key of keys)
      for (const mark of byKey.get(key) ?? [])
        if (mark[edge] === at && !mark.partial && !(best && best.to - best.from >= mark.to - mark.from)) best = mark;
    return best;
  };
  /** The mark of these kinds that begins, or ends, at token `at`. */
  clause.at = (at, ...keys) => longest('from', at, keys);
  clause.endingAt = (at, ...keys) => longest('to', at, keys);
  clause.quotes = [];
  clause.weight = 0;
  for (let at = clause.from; at < clause.to; at++) {
    if (clause.tokens[at].kind === 'quote') clause.quotes.push({ from: at, to: at + 1, value: clause.tokens[at].text });
    clause.weight += weightOf(clause.tokens[at]);
  }
  return clause;
}

/** Share of the meaning that the given parts of the text account for. */
export function coverage(clause, used) {
  const seen = new Set();
  let sum = 0;
  for (const item of used) {
    if (!item) continue;
    for (let at = item.from; at < item.to; at++) {
      if (seen.has(at)) continue;
      seen.add(at);
      sum += weightOf(clause.tokens[at]);
    }
  }
  return clause.weight ? sum / clause.weight : 1;
}

/** Runs of words that nothing explains, such as a new name or a text to look for. */
export function freeRuns(clause, used, { from = clause.from, to = clause.to, keep = () => false } = {}) {
  const taken = new Set();
  for (const item of used) if (item) for (let at = item.from; at < item.to; at++) taken.add(at);
  const runs = [];
  let run = null;
  for (let at = from; at < to; at++) {
    const token = clause.tokens[at];
    if (taken.has(at) || (token.kind === 'sign' && !run) || (!weightOf(token) && !run && !keep(token))) {
      run = null;
      continue;
    }
    if (!run) runs.push((run = { from: at, to: at }));
    run.to = at + 1;
  }
  for (const item of runs)
    while (
      item.to > item.from &&
      (clause.tokens[item.to - 1].kind === 'sign' ||
        (!weightOf(clause.tokens[item.to - 1]) && !keep(clause.tokens[item.to - 1])))
    )
      item.to--;
  return runs.filter((item) => item.to > item.from);
}

/** The text of tokens `from` to `to` as it was typed; an ending after an apostrophe or quote is left out. */
export function rawText(clause, source, from, to) {
  const [first, last] = [clause.tokens[from], clause.tokens[to - 1]];
  if (from === to - 1 && first.kind === 'quote') return first.text;
  return source
    .slice(first.start, last.coreEnd)
    .trim()
    .replace(/^["“'‘]|["”'’]$/g, '');
}
