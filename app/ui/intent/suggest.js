// What the command readers share: weighing a reading, naming columns, and finding what a verb is about.
import { coverage } from './clause.js';
import { startsFiller, weightOf } from './lexicon.js';
import {
  ABLATIVE,
  ACCUSATIVE,
  GENITIVE,
  LOCATIVE,
  NEGATIVE,
  NOMINATIVE,
  POSSESSIVE,
  RELATIVE,
  VERBAL_NOUN,
} from './turkish.js';

const NEEDED = 0.5;

const TURNING = new Set(['except', 'others', 'differs', 'ignore', 'compute']);
/** "ödenmeyen", "gelmemiş", "ulaşmadı": the opposite of something this program was never told about. */
const DENIAL = /^(?:.{2,}m[ae](?:y[ae]n|m[iu]s)(?:[iu]n?|[ae]|d[ae]n?|l[ae]r[a-z]*)?|.{3,}m[ae]d[iu](?:l[ae]r)?)$/;
export const denies = ({ kind, word }) => kind === 'word' && DENIAL.test(word);
const isException = ({ kind, word }) => kind === 'word' && /^(?:haric|istisna)/.test(word);
export const covers = (parts, { from, to }) => parts.some((part) => part.from <= from && part.to >= to);

/** "hariç", "gerisi" or "ödenmeyen" turn a sentence around: a reading that skips over them would do the opposite. */
function skipsTurn(clause, parts) {
  const isTurn = (mark) =>
    !mark.partial &&
    !mark.guessed &&
    (TURNING.has(mark.key) || (mark.bits & NEGATIVE && !(mark.bits & VERBAL_NOUN)));
  if (clause.marks.some((mark) => isTurn(mark) && !covers(parts, mark))) return true;
  for (let at = clause.from; at < clause.to; at++) {
    const turns = denies(clause.tokens[at]) || isException(clause.tokens[at]) || clause.nor.includes(at);
    if (turns && !covers(parts, { from: at, to: at + 1 })) return true;
  }
  return false;
}

/** Words that change nothing when they are passed over: "tamamen", "tablodan". */
const IDLE = ['table', 'full', 'make', 'give', 'as', 'then', 'and', 'all', 'query'];
/** What a reading leaves out although it means something. The word still being typed does not count. */
function passedOver(clause, parts) {
  const idle = clause.all(...IDLE).filter((mark) => !mark.partial);
  const out = [];
  for (let at = clause.from; at < clause.to; at++) {
    const token = clause.tokens[at];
    const own = { from: at, to: at + 1 };
    if (weightOf(token) < 1 || covers(parts, own) || covers(idle, own) || isTyping(clause, at)) continue;
    // Neighbours are one remark: "son 4".
    if (out.at(-1)?.to === at) Object.assign(out.at(-1), { to: at + 1, text: `${out.at(-1).text} ${token.text}` });
    else out.push({ to: at + 1, text: token.text });
  }
  return out;
}
const isTyping = ({ open, tokens, marks }, at) =>
  open &&
  at === tokens.length - 1 &&
  tokens[at].kind === 'word' &&
  !tokens[at].tail &&
  (tokens[at].word.length < 3 || startsFiller(tokens[at].word) || marks.some((mark) => mark.partial && mark.to > at));

/**
 * A suggestion for a clause, or null when too much of the text stays unexplained.
 * `base` says how sure the reading would be if every word was understood; `strict` ones allow no rest at all, and
 * `whole` ones none that means something: "eski siparişleri sil" must not delete more than it says.
 */
export function offer(clause, { base, used, strict = false, whole = false, ...suggestion }) {
  const parts = used.flat().filter(Boolean);
  const share = coverage(clause, parts);
  if ((share <= NEEDED && clause.weight > 0.5) || (strict && share < 0.9) || skipsTurn(clause, parts)) return null;
  const unread = share < 1 ? passedOver(clause, parts) : [];
  if (whole && unread.length) return null;
  let sure = 1;
  for (const part of parts)
    if (part.quality !== undefined) sure = Math.min(sure, part.key ? part.quality : 0.55 + 0.45 * part.quality);
  const score = Math.max(0, Math.min(1, base * (0.2 + 0.8 * share) * sure));
  return { ...suggestion, score, ...(unread.length ? { unread: unread.map(({ text }) => text) } : {}) };
}

/** "mükerrer müşteri var mı", "aynı telefona sahip olanlar": they ask, nothing is to be deleted. */
export function asksAboutRepeats(clause) {
  const mark = clause.get('repeats');
  if (!mark || mark.partial) return null;
  if (clause.get('remove', 'clean', 'hide', 'unwanted', 'restore', 'stay', 'merge', 'unique', 'ignore', 'except'))
    return null;
  return clause.get('howMany', 'which', 'tally', 'query', 'present', 'show', 'be') ? mark : null;
}

const TAILS =
  /^(?:ad|isim|ism|numara|no|yontem|sekl|sekil|tur|tip|bilgi|durum|kism|alan|deger|veri|miktar|sayi|aded|adet|gider|harcama|liste)/;
/** What follows a heading and belongs to it: "müşteri adı", "ödeme yöntemini", "tc numaraları". */
export const tailsOf = (clause, refs) =>
  refs
    .filter(({ to, bits }) => to < clause.to && bits & NOMINATIVE && TAILS.test(clause.tokens[to].word))
    .map(({ to }) => ({ from: to, to: to + 1 }))
    .filter(({ from }) => !clause.columns.some((ref) => ref.from <= from && ref.to > from));

const OWNERS =
  /^(?:musteri|kisi|uye|calisan|personel|hasta|ogrenci|veli|kullanici|abone|yetkili|firma|sirket|tedarikci|bayi|sube|magaza|okul|urun|siparis|fatura|kampanya)$/;
/** "Müşteri telefonları" are phones: the word in front only says whose they are. */
export const ownersIn = (clause) =>
  clause.columns.filter(
    ({ from, to, column }) =>
      to === from + 1 &&
      OWNERS.test(clause.tokens[from].word) &&
      clause.columns.some((next) => next.from === to && next.column !== column && next.bits & POSSESSIVE),
  );

const CODES = /^(?:kod|numara|rumuz|sayi|takma|no)/;
/** "isimler yerine kod yaz": stand-in names, not the word "kod" in every cell. */
export function asksForCodes(clause) {
  const mark = clause.get('instead');
  if (!mark || !CODES.test(clause.tokens[mark.to]?.word ?? '')) return null;
  const flagged = clause.columns.some(
    (ref) => ref.to === mark.from && clause.table.byId.get(ref.column).flags && ref.quality >= 0.7,
  );
  if (!flagged && !clause.categories.some(({ to }) => to === mark.from)) return null;
  const next = clause.tokens[mark.to + 1]?.word ?? '';
  return { from: mark.from, to: mark.to + (/^(?:ad|isim)/.test(next) ? 2 : 1) };
}

export const nameFor = (clause, id) => clause.table.byId.get(id).name;
export const typeFor = (clause, id) => clause.table.byId.get(id).type;
export const isShown = (options, id) => options.columns.includes(id);

const LINKS = new Set(['ve', 'veya', ',', 'ile', '&', '+', 'ya', 'da', 'de', 'hem']);
/** Columns named side by side, with the ending that counts: "Kaynak ve Sayfa sütunlarını" is one object. */
export function columnGroups(clause, refs = clause.columns) {
  const groups = [];
  for (const ref of refs) {
    const group = groups.at(-1);
    const noun = clause.at(ref.to, 'column');
    const linked =
      group &&
      !group.noun &&
      clause.tokens.slice(group.to, ref.from).every(({ word }) => LINKS.has(word)) &&
      (group.to < ref.from || (group.bits & NOMINATIVE && !(group.bits & ACCUSATIVE)));
    const own = { refs: [ref], from: ref.from, to: noun ? noun.to : ref.to, noun, bits: noun ? noun.bits : ref.bits };
    if (linked) Object.assign(group, own, { refs: [...group.refs, ref], from: group.from });
    else groups.push(own);
  }
  const isPlaceNumber = (amount) => amount.ordinal || !amount.words;
  /** The noun behind a number: "2. ve 3. sütunu" shares one. */
  const nounOf = (amount) => {
    const noun = clause.at(amount.to, 'column');
    if (noun || !isPlaceNumber(amount)) return noun;
    const next = clause.amounts.find(({ from }) => from > amount.to);
    const linked = next && clause.tokens.slice(amount.to, next.from).every(({ word }) => LINKS.has(word));
    return linked ? nounOf(next) : null;
  };
  for (const amount of clause.amounts.filter(isPlaceNumber)) {
    const column = clause.table.columns[amount.value - 1];
    const noun = nounOf(amount);
    if (!noun || /^(?:ilk|son)$/.test(clause.tokens[amount.from - 1]?.word)) continue;
    if (column)
      groups.push({
        refs: [{ from: amount.from, to: amount.to, column: column.id, others: [], bits: noun.bits, quality: 1 }],
        from: amount.from,
        to: noun.to,
        noun,
        bits: noun.bits,
      });
  }
  // "ilk sütunu", "son iki sütunu"
  for (const noun of clause.all('column')) {
    const count = clause.amounts.find((amount) => amount.to === noun.from && !amount.ordinal);
    const at = (count ?? noun).from - 1;
    const edge = at >= clause.from && noun.bits & ACCUSATIVE ? clause.tokens[at].word : '';
    if (!/^(?:ilk|son)$/.test(edge)) continue;
    const many = count?.value ?? 1;
    const own = edge === 'ilk' ? clause.table.columns.slice(0, many) : clause.table.columns.slice(-many);
    const edges = own.map(({ id }) => ({ from: at, to: noun.to, column: id, others: [], bits: noun.bits, quality: 1 }));
    groups.push({ refs: edges, from: at, to: noun.to, noun, bits: noun.bits });
  }
  return groups.sort((a, b) => a.from - b.from);
}

export const idsOf = (group) => [...new Set(group.refs.map(({ column }) => column))];
/** An object of a verb: "Notlar", "Notlar'ı", "Notlar sütununu", but not "Notlar'daki" or "Notlar'ın". */
export const isObject = (group) =>
  !group.bits || (!!(group.bits & (NOMINATIVE | ACCUSATIVE | POSSESSIVE)) && !isPlace(group));
export const isPlace = ({ bits }) => !!(bits & (LOCATIVE | RELATIVE)) && !(bits & ACCUSATIVE);
export const isAnchor = ({ bits }) => !!(bits & (GENITIVE | ABLATIVE));
