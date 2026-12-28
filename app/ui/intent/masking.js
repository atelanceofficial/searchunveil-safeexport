// Hiding values, leaving them open on purpose, and taking masks off again.
import { DETECTORS } from '../../engine/detect.js';
import {
  allowCategories,
  allowColumns,
  chain,
  maskCategories,
  maskColumns,
  remask,
  unmaskAll,
  unmaskCategories,
  unmaskColumns,
  withKey,
} from './edits.js';
import { asksForCodes, columnGroups, covers, idsOf, isPlace, nameFor, offer, ownersIn, tailsOf } from './suggest.js';
import { categoryList, categoryNames, categoryWith, columnsWith, listOf, maskTitle } from './titles.js';
import { LACKING, LINK, ORDER, PARTICIPLE, PLURAL, VERBAL_NOUN, saysNo } from './turkish.js';

const detectorOf = (mark) => DETECTORS.find(({ key }) => key === mark.key.slice(9));
/** Categories with open or masked cells in this table. */
export const presentFlags = ({ categories = {} }) =>
  DETECTORS.reduce(
    (flags, { flag }) => ((categories[flag] ?? categories[String(flag)] ?? 0) > 0 ? flags | flag : flags),
    0,
  );
const single = (flags) => flags && !(flags & (flags - 1));

/** Columns that are there for the given categories and hold nothing else. */
export const dedicatedColumns = (table, flags) =>
  table.columns.filter((column) => single(column.flags) && column.kinds & flags).map(({ id }) => id);

const MODE_NOTES = { alias: 'Bu tabloda aynı değer hep aynı kodu alır.' };

function modeOf(clause) {
  const codes = asksForCodes(clause);
  if (codes) return { mark: codes, mode: 'alias' };
  // "Baş harfleri kalsın", "başı görünsün, gerisi yıldız"
  const letters = clause.get('initials');
  const rest = letters && clause.get('show', 'stay', 'only') && !clause.get('upper', 'enlarge', 'titleCase') ? letters : null;
  const edges = clause.get('edges') ?? rest;
  if (edges && !edges.partial) return { mark: edges, mode: 'partial', edges: true };
  const mark = clause.get('partial') ?? clause.get('alias') ?? clause.get('anonymize') ?? clause.get('full');
  return mark
    ? { mark, mode: { partial: 'partial', alias: 'alias', anonymize: 'alias', full: 'full' }[mark.key] }
    : { mode: null };
}

/** 1 for words that hide values, -1 for words that leave them readable. */
const SAYS = { mask: 1, anonymize: 1, hide: 1, hidden: 1, maskNoun: 1, allow: -1, unmasked: -1, open: -1, show: -1 };
/** "Kalsın", "yap", "istemiyorum" only carry on what the word in front of them says, or turn it around. */
const CARRIES = new Set(['stay', 'make', 'be', 'give', 'restore', 'unwanted']);
const LIFTS = new Set(['remove', 'cancel', 'clean', 'reset', 'open', 'hide', 'restore', 'give']);
const isObject = ({ key, bits }) =>
  key === 'maskNoun' ? !(bits & LACKING) : ['mask', 'anonymize', 'hide'].includes(key) && !!(bits & VERBAL_NOUN);

/**
 * Whether the text wants values hidden or readable: `{ hides, lifts, shows, used }`. Every verb is read together with
 * the word it takes: "maskesini kaldır", "maskeli kalsın", "açık kalmasın". `null` when nothing is said about it,
 * `hides: null` when two verbs disagree.
 */
function wishOf(clause) {
  // "Maskesiz"
  const signOf = ({ key, bits }) => (saysNo(bits) !== (key === 'maskNoun' && !!(bits & LACKING)) ? -1 : 1);
  const marks = clause.marks.filter(({ key, partial, guessed }) => !partial && !guessed && (SAYS[key] || CARRIES.has(key) || LIFTS.has(key)));
  const isVerb = ({ key, bits }) => !!(bits & ORDER) || (!(bits & PARTICIPLE) && ['unwanted', 'allow', 'show'].includes(key));
  const verbs = marks.filter(isVerb);
  const wishes = [];
  const starts = [...new Set(verbs.map(({ from }) => from))].sort((a, b) => a - b);
  let last = -1;
  /** "Müşterileri maskele ama tutar kalsın": the second verb has an object of its own and wants nothing done to it. */
  let spares = false;
  for (const from of starts) {
    const own = verbs.filter((verb) => verb.from === from);
    // "Kaldır telefonun maskesini"
    const to = from === starts.at(-1) ? clause.to : from;
    const taken = marks.filter((mark) => mark.from > last && mark.from < to && mark.from !== from && !isVerb(mark) && SAYS[mark.key]);
    const object = [...clause.columns, ...clause.categories].some((ref) => ref.from > last && ref.to <= from);
    last = from;
    const wish = read(own, taken.sort((a, b) => b.to - a.to));
    const unwanted = own.find(({ key }) => key === 'unwanted');
    if (wish) wishes.push(wish);
    else if (object && own.some(({ key }) => key === 'stay')) spares = true;
    // "Telefon maskelensin istemiyorum"
    else if (wishes.length && unwanted && /^iste/.test(clause.tokens[from].word)) {
      wishes.at(-1).sign *= -1;
      wishes.at(-1).used.push(unwanted);
    }
  }
  if (!starts.length) {
    const said = marks.filter(({ key, bits }) => SAYS[key] && !(bits & PARTICIPLE)).at(-1);
    if (said) wishes.push({ sign: SAYS[said.key] * signOf(said), lifts: said.key === 'unmasked', used: [said] });
  }
  if (!wishes.length) return null;
  const { sign } = wishes[0];
  return {
    hides: wishes.every((wish) => wish.sign === sign) && !(spares && sign > 0) ? sign > 0 : null,
    lifts: sign < 0 && wishes.some(({ lifts }) => lifts),
    shows: wishes.every(({ shows }) => shows),
    used: wishes.flatMap(({ used }) => used.filter(Boolean)),
  };

  function read(own, taken) {
    const as = (...keys) => own.find(({ key }) => keys.includes(key));
    const object = taken.find(isObject);
    const lifting = own.find(
      ({ key, from }) =>
        LIFTS.has(key) &&
        // "Maskeleri geri getir" brings them back, "maskesini geri al" takes them off.
        (!['restore', 'give'].includes(key) || clause.tokens.slice(from, from + 2).some(({ word }) => /^al/.test(word))) &&
        // "Maskelemeyi bırak" ends it, "maskeyi bırak" leaves it where it is.
        (object?.key !== 'maskNoun' || !/^birak/.test(clause.tokens[from].word)),
    );
    if (object && lifting) return { sign: -signOf(lifting), lifts: true, used: [object, lifting] };
    const hiding = as('mask', 'anonymize', 'hide');
    if (hiding) return { sign: signOf(hiding), used: [hiding, ...described(taken)] };
    const showing = as('allow', 'open', 'show');
    const carrying = as(...CARRIES);
    if (!showing && !carrying) return null;
    const { from } = showing ?? carrying;
    // "Maskeli göster" shows a mask, "maskeli telefonları göster" shows what is behind it.
    const said = showing ? taken.find((mark) => mark.to === from || mark.bits & LINK) : taken[0];
    if (!said && !showing) return null;
    const verb = showing ?? carrying;
    const sign = said ? SAYS[said.key] * signOf(said) * signOf(verb) : -signOf(verb);
    return {
      sign: verb.key === 'unwanted' ? -sign : sign,
      lifts: said?.key === 'maskNoun' || said?.key === 'unmasked',
      shows: !said && showing.key !== 'allow',
      used: [said, verb, ...described(taken.filter((mark) => mark !== said))],
    };
  }
  /** "Maskelenmemiş telefonları maskele": which ones are meant is said by the way. */
  function described(taken) {
    return taken.filter(({ bits }) => bits & PARTICIPLE || !saysNo(bits));
  }
}

/** `[{ flags, columns, used, sure }]`: what the text wants to have masked, likeliest first. */
function subjects(clause, context, wish) {
  const present = presentFlags(context);
  const out = [];
  const owners = ownersIn(clause);
  const own = clause.columns.filter((ref) => !owners.includes(ref));
  const groups = columnGroups(clause, own).filter((group) => !isPlace(group) || !clause.categories.length);
  const saysColumn = groups.some(({ noun }) => noun);
  // "Müşteri adı yerine numara ver": the number is what comes instead.
  const codes = asksForCodes(clause);
  const categories = codes ? clause.categories.filter(({ from }) => from < codes.from) : clause.categories;
  let flags = 0;
  for (const mark of categories) flags |= detectorOf(mark)?.flag ?? 0;
  const ids = [...new Set(groups.flatMap(idsOf))];
  const refs = [...groups.flatMap((group) => [...group.refs, group.noun]), ...owners];
  const inside = (ref) => clause.categories.some((mark) => ref.from >= mark.from && ref.to <= mark.to);
  const outside = groups
    .flatMap((group) => group.refs)
    .filter((ref) => !inside(ref) && !clause.categories.some((mark) => mark.from >= ref.from && mark.to <= ref.to));
  if (flags && !saysColumn) {
    const found = flags & present;
    out.push({
      flags,
      columns: outside.map(({ column }) => column),
      used: [...categories, ...outside, ...owners, ...tailsOf(clause, outside)],
      sure: found === flags ? 1 : 0.8,
      absent: flags & ~present,
    });
  }
  if (ids.length) {
    const rival = flags && !saysColumn && !(outside.length && flags & present);
    out.push({
      flags: 0,
      columns: ids,
      used: [
        ...refs,
        ...tailsOf(clause, clause.columns),
        ...clause.categories.filter((mark) => clause.columns.some((ref) => ref.from <= mark.from && ref.to >= mark.to)),
      ],
      sure: rival ? 0.88 : 1,
    });
  }
  const everything =
    clause.get('sensitive') ??
    (!flags && !ids.length && (wish || clause.get('mask', 'anonymize', 'allow', 'hide', 'full', 'partial', 'alias'))
      ? // "Hiçbir şey açık kalmasın"
        (clause.get('all') ?? (wish?.hides ? clause.get('none') : null))
      : null);
  // "Bütün satırları gizle" is not about what the cells hold.
  const rowsLeave = clause.get('row') && clause.get('hide');
  if (everything && !rowsLeave)
    out.push({ flags: present || 0, columns: [], used: clause.all('sensitive', 'all', 'none'), sure: 1, everything: true });
  return out;
}

function subjectName(clause, { flags, columns, everything }, context) {
  if (everything)
    return {
      name: (form) => (form === 'dat' ? 'Kişisel verilere' : 'Kişisel verileri'),
      detail: flags ? `Türler: ${categoryList(flags)}` : undefined,
    };
  const names = columns.map((id) => nameFor(clause, id));
  if (!flags) return { name: (form) => columnsWith(names, form) };
  const missing = flags & ~presentFlags(context);
  const detail = missing ? `Tabloda bulunmayan tür: ${categoryList(missing)}` : undefined;
  if (!columns.length) return { name: (form) => listOf(categoryNames(flags, form)), detail };
  return { name: (form) => listOf([...categoryNames(flags, form), columnsWith(names, form)]), detail };
}

const keyOf = ({ flags, columns, everything }) =>
  everything
    ? 'all'
    : [
        DETECTORS.filter(({ flag }) => flags & flag)
          .map(({ key }) => key)
          .join('+'),
        columns.join('+'),
      ]
        .filter(Boolean)
        .join('/');

export function readMasking(clause, context) {
  const { options } = context;
  const { table } = clause;
  const out = [];
  const push = (suggestion) => {
    const made = offer(clause, { kind: 'change', ...suggestion });
    if (made) out.push(made);
  };

  const { mark: modeMark, edges, ...way } = modeOf(clause);
  let { mode } = way;
  let wish = wishOf(clause);
  // "Telefonu olanlar kalsın" is about rows. A mask can neither stay nor go for some of them alone.
  const aboutRows = clause.categories.some((mark) => clause.conditions.some(({ used, unseen }) => !unseen && covers(used, mark)));
  if (mode && wish?.hides === false) {
    // "Tamamen açık kalsın" hides nothing, "yarısı açık kalsın" does, "kısmen maskeleme" says neither.
    if (mode === 'full') mode = null;
    else if (wish.lifts || wish.used.some(({ key }) => SAYS[key] > 0)) return out;
    else wish = null;
  }
  const verb = clause.get('mask', 'anonymize');
  const hide = clause.get('hide');
  const noun = clause.get('maskNoun');
  const all = subjects(clause, context, wish);

  const except = clause.get('except', 'others');
  // "Telefonu gizli tut", "telefon açık kalmasın", "maskesini kaldırma"
  const kept = wish?.hides && !wish.shows && !verb && !hide ? wish.used[0] : null;
  if (except && !except.partial && !edges && (verb || mode || kept || (hide && !clause.get('column')))) {
    // "Telefon hariç hiçbir şeyi maskeleme" is no wish to mask the others.
    if (wish?.hides === false) return out;
    if (maskRest()) return out;
  }

  const renew = clause.get('newAliases');
  if (renew)
    push({
      id: 'aliases:new',
      title: 'Takma adları yenile',
      detail: 'Bütün kodlar baştan üretilir.',
      icon: 'key',
      patch: withKey(crypto.getRandomValues(new Uint8Array(32))),
      base: 0.95,
      used: [renew],
    });

  const isMasked = ({ flags, columns }) => !!(flags & options.personal) || columns.some((id) => options.masks.has(id));
  // Taking masks off: "maskeleri kaldır", "telefon maskesini kaldır", "maskesiz".
  if (wish?.lifts) {
    if (aboutRows) return out;
    const used = [...wish.used, ...clause.all('all', 'column', 'make')];
    const wanted = all.filter(({ everything }) => !everything);
    for (const [i, subject] of wanted.entries()) pushUnmask(subject, used, 0.96 - i * 0.08);
    if (!wanted.length)
      push({ id: 'unmask:all', title: 'Bütün maskeleri kaldır', icon: 'show', patch: unmaskAll, base: 0.93, whole: true, used });
    return out;
  }

  // Leaving open on purpose.
  const stays =
    !wish &&
    !mode &&
    !aboutRows &&
    clause.categories.length > 0 &&
    !clause.get('only', 'remove', 'hide', 'filled', 'blank', 'repeats', 'unique') &&
    clause.get('stay');
  if ((wish?.hides === false && !wish.shows) || (stays && !stays.partial)) {
    if (aboutRows) return out;
    const used = [...(wish?.used ?? []), stays, ...clause.all('all', 'column', 'stay', 'make')];
    // "Yalnızca telefon açık kalsın" also says that nothing else may stay so.
    const only = clause.get('only');
    if (only && !only.partial) {
      maskRest(only);
      return out;
    }
    for (const [i, subject] of all.entries()) {
      // "Tutar sütununu gizleme" is about the column; there is nothing in it to leave open.
      const isRisky = subject.everything || subject.flags || subject.columns.some((id) => table.byId.get(id).flags);
      if (!isRisky && wish?.used[0].key === 'hide') continue;
      const { name, detail } = subjectName(clause, subject, context);
      push({
        id: `allow:${keyOf(subject)}`,
        title: `${name('acc')} açık bırak`,
        detail,
        icon: 'show',
        base: (subject.everything ? 0.8 : 0.96) * subject.sure - i * 0.03,
        // Whatever is not understood here could mean "only some of them".
        whole: true,
        used: [...used, ...subject.used],
        patch: (state) => {
          const next = subject.flags
            ? allowCategories(subject.flags, dedicatedColumns(table, subject.flags))(state)
            : state;
          return subject.columns.length ? allowColumns(subject.columns)(next) : next;
        },
      });
    }
    return out;
  }
  if (wish?.shows && !wish.hides && all.length && !mode) {
    const [subject] = all;
    if (isMasked(subject) && !subject.everything) pushUnmask(subject, wish.used, 0.86);
  }
  if (wish && !wish.hides) return out;

  const hides = hide;
  // "Telefonları gösterme"
  const remove = clause.get('remove', 'unwanted', 'clean') ?? (wish?.hides && wish.shows ? wish.used[0] : null);
  const word = verb ?? hides ?? (mode ? modeMark : null) ?? noun ?? kept ?? remove;
  const vague = !word;
  if (!all.length) {
    if (verb || (noun && noun.partial)) fragments(clause, context, verb ?? noun, mode, modeMark, push);
    else if (modeMark && !modeMark.partial && (options.personal || options.masks.size)) {
      const title = {
        full: 'Maskelenenleri tam maskele',
        partial: 'Maskelenenleri kısmen göster',
        alias: 'Maskelenenlere takma ad ver',
      }[mode];
      push({
        id: `mode:${mode}`,
        title,
        icon: 'hide',
        patch: remask(mode),
        base: 0.75,
        used: [modeMark, ...clause.all('give', 'make', 'mask')],
      });
    }
    return out;
  }

  for (const [i, subject] of all.entries()) {
    // "Yetkili isimlerini gizle" speaks of people, as "isimleri gizle" does.
    const people = clause.columns.some(
      ({ called, column }) => called && subject.columns.includes(column) && table.byId.get(column).flags,
    );
    if (!subject.flags && hides && !verb && !mode && !subject.everything && !people) {
      // "Notlar'ı gizle" is about the column itself; masking it is the second thought.
      if (clause.get('row')) continue;
      pushMask(subject, null, 0.7, i);
      continue;
    }
    if (word === remove && word && !verb && !mode && word !== kept) {
      if (subject.flags && (!subject.everything || clause.get('sensitive')))
        pushMask(subject, null, subject.everything ? 0.8 : 0.72, i);
      continue;
    }
    // A name on its own rarely means "mask it", unless something in there is worth hiding.
    const flagged = subject.flags || subject.columns.some((id) => table.byId.get(id).flags);
    if (vague && !flagged) continue;
    const base = vague ? 0.56 : subject.everything ? 0.93 : 0.97;
    pushMask(subject, mode, base, i);
    if (!mode && (!vague || i === 0) && !subject.everything) {
      pushMask(subject, 'partial', base * 0.72, i);
      pushMask(subject, 'alias', base * 0.7, i);
    }
    if (vague && subject.flags) {
      const { name } = subjectName(clause, subject, context);
      push({
        id: `allow:${keyOf(subject)}`,
        title: `${name('acc')} açık bırak`,
        icon: 'show',
        base: 0.42,
        strict: true,
        used: subject.used,
        patch: allowCategories(subject.flags, dedicatedColumns(table, subject.flags)),
      });
    }
  }

  function pushUnmask(subject, used, base) {
    const { name } = subjectName(clause, subject, context);
    push({
      id: `unmask:${keyOf(subject)}`,
      title: `${name('gen')} maskesini kaldır`,
      icon: 'show',
      base,
      whole: true,
      used: [...used, ...subject.used],
      patch: (state) =>
        unmaskColumns(subject.columns)(
          subject.flags ? unmaskCategories(subject.flags, dedicatedColumns(table, subject.flags))(state) : state,
        ),
    });
  }

  /** "Telefon hariç hepsini maskele", "yalnızca telefon açık kalsın" */
  function maskRest(only) {
    const before = (ref) => (only ? true : ref.to <= except.from);
    const flagOf = (mark) => detectorOf(mark)?.flag ?? 0;
    const flagsOf = (marks) => marks.reduce((flags, mark) => flags | flagOf(mark), 0);
    const touches = (a, b) => a.from < b.to && b.from < a.to;
    const refs = clause.columns.filter(before);
    const kinds = clause.categories.filter(before);
    // "Müşteri adı hariç" spares that column and no other: the names in "Yetkili" are masked all the same.
    const isColumn = (mark) =>
      refs.some(
        (ref) =>
          ref.quality >= 0.9 &&
          !(ref.bits & PLURAL) &&
          touches(ref, mark) &&
          table.columns.some(({ id, flags }) => id !== ref.column && flags & flagOf(mark)),
      );
    const apart = kinds.filter((mark) => !isColumn(mark));
    const asKept = keepOut(flagsOf(apart), refs.filter((ref) => !apart.some((mark) => touches(ref, mark))), 0.96);
    if (apart.length === kinds.length) return asKept;
    return keepOut(flagsOf(kinds), refs.filter((ref) => !kinds.some((mark) => touches(ref, mark))), 0.86) || asKept;

    /** Masks everything but the categories `spared` and the columns of `named`. */
    function keepOut(spared, named, base) {
      const columns = named.map(({ column }) => column);
      const wanted = (flagsOf(clause.categories.filter((mark) => !before(mark))) || presentFlags(context)) & ~spared;
      // A rule covers a category wherever it stands. What is in these columns as well is masked column by column.
      const own = wanted & columns.reduce((flags, id) => flags | table.byId.get(id).flags, 0);
      const twins = table.columns.filter(({ id, flags }) => flags & own && !columns.includes(id));
      const masked = twins.filter(({ kinds }) => kinds & own).map(({ id }) => id);
      const mixed = twins.filter(({ id }) => !masked.includes(id));
      const left = own & mixed.reduce((flags, column) => flags | column.flags, 0);
      const rest = wanted & ~own;
      if ((!rest && !masked.length) || (!spared && !columns.length)) return false;
      const names = columns.map((id) => nameFor(clause, id));
      const outside = listOf([...categoryNames(spared), ...(names.length ? [columnsWith(names, 'nom')] : [])]);
      push({
        id: `mask:rest:${[spared || '', columns.join()].filter(Boolean).join('/')}:${mode ?? 'default'}`,
        title: maskTitle((form) => `${outside} dışındaki kişisel verile${form === 'dat' ? 're' : 'ri'}`, mode),
        detail: `Türler: ${categoryList(rest | (masked.length ? own : 0))}`,
        ...(left
          ? { caution: `${columnsWith(mixed.map(({ name }) => name), 'loc')}ki ${categoryList(left)} açık kalabilir.` }
          : {}),
        icon: 'hide',
        base,
        whole: true,
        patch: chain([
          ...(rest ? [maskCategories(rest, mode, dedicatedColumns(table, rest))] : []),
          ...(masked.length ? [maskColumns(masked, mode)] : []),
          allowColumns(columns),
        ]),
        used: [
          ...(wish?.used ?? []),
          verb,
          hide,
          except,
          modeMark,
          ...clause.categories,
          ...clause.columns,
          ...clause.all(
            'all',
            'none',
            'sensitive',
            'others',
            'column',
            'cell',
            'make',
            'give',
            'show',
            'only',
            'open',
            'allow',
            'stay',
          ),
        ],
      });
      return true;
    }
  }

  /** "… gerisi yıldız" */
  function restOfValue() {
    const stars = clause.tokens.findIndex(({ word }, at) => at >= clause.from && at < clause.to && /^yildiz/.test(word));
    return [...clause.all('others', 'make'), stars >= 0 && { from: stars, to: stars + 1 }];
  }

  function pushMask(subject, wanted, base, i) {
    if (!subject.flags && !subject.columns.length) return;
    const { name, detail } = subjectName(clause, subject, context);
    const chosen = wanted ?? null;
    push({
      id: `mask:${keyOf(subject)}:${chosen ?? 'default'}`,
      title: maskTitle(name, chosen),
      detail: detail ?? MODE_NOTES[chosen],
      icon: 'hide',
      base: base * subject.sure - i * 0.02,
      strict: vague,
      used: [
        ...(wish?.used ?? []),
        verb,
        hides,
        noun,
        modeMark,
        vague ? null : word,
        ...(edges ? restOfValue() : []),
        // "Silme, gizle"
        ...(verb ?? hides ? clause.each('remove').filter(({ bits }) => saysNo(bits)) : []),
        ...clause.all('all', 'none', 'column', 'cell', 'give', 'make', 'sensitive', 'stay', 'show', 'as', 'change', 'only', 'title'),
        ...subject.used,
      ],
      patch: (state) => {
        const flags = subject.flags
          ? maskCategories(subject.flags, chosen, dedicatedColumns(table, subject.flags))(state)
          : state;
        return subject.columns.length ? maskColumns(subject.columns, chosen)(flags) : flags;
      },
    });
  }
  return out;
}

/** "mas": everything open first, then one kind at a time. */
function fragments(clause, context, verb, mode, modeMark, push) {
  const present = presentFlags(context);
  const open = present & ~(context.options.allowed | context.options.personal);
  const used = [verb, modeMark, ...clause.all('make')];
  const patchFor = (flags) => maskCategories(flags, mode, dedicatedColumns(clause.table, flags));
  const flags = open || present;
  if (flags && !single(flags))
    push({
      id: `mask:all:${mode ?? 'default'}`,
      title: maskTitle(() => (mode === 'alias' ? 'Kişisel verilere' : 'Kişisel verileri'), mode),
      detail: subjectName(clause, { everything: true, flags }, context).detail,
      icon: 'hide',
      patch: patchFor(flags),
      base: 0.8,
      used,
    });
  const ranked = DETECTORS.filter(({ flag }) => flags & flag).sort(
    (a, b) => context.categories[b.flag] - context.categories[a.flag],
  );
  for (const [i, detector] of ranked.slice(0, 4).entries())
    push({
      id: `mask:${detector.key}:${mode ?? 'default'}`,
      title: maskTitle((form) => categoryWith(detector, form), mode),
      icon: 'hide',
      patch: patchFor(detector.flag),
      base: 0.72 - i * 0.03,
      used,
    });
  if (flags) return;
  for (const [i, { id, name }] of clause.table.columns
    .filter(({ hidden }) => !hidden)
    .slice(0, 4)
    .entries())
    push({
      id: `mask:${id}:${mode ?? 'default'}`,
      title: maskTitle((form) => columnsWith([name], form), mode),
      icon: 'hide',
      patch: maskColumns([id], mode),
      base: 0.6 - i * 0.03,
      used,
    });
}
