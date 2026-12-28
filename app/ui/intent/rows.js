// Rows: conditions, deleting by number, repeats, blanks and stray spaces.
import { NAME } from '../../engine/detect.js';
import { coverage } from './clause.js';
import { elsewhere, leaveOut } from './conditions.js';
import { addFilters, chain, dropFilters, isValid, removeRows, setOptions } from './edits.js';
import { findPerson, isCellNoun, isRowNoun } from './names.js';
import { asksAboutRepeats, columnGroups, covers, idsOf, nameFor, offer, tailsOf, typeFor } from './suggest.js';
import { capitalize, columnsWith, describe, describePresent, joinAttributes, joinNotes, listOf, nameOf, quote } from './titles.js';
import { ACCUSATIVE, NEGATIVE, ORDER, PARTICIPLE, PLURAL, RELATIVE, formatNumber, uncapitalize } from './turkish.js';

const MOST_ROWS = 200000;

export function readRows(clause, context) {
  const { options } = context;
  const { table, conditions } = clause;
  const out = [];
  const isValue = (mark) =>
    conditions.some(({ used }) => used.some((ref) => ref.value && ref.from <= mark.from && ref.to >= mark.to));
  /** "Google kalsın, gerisi gitsin": what leaves is everything else. */
  const others = clause.all('others').find((mark) => !mark.partial && !isValue(mark));
  const push = (suggestion) => {
    const made = offer(clause, { kind: 'change', icon: 'rows', ...suggestion });
    if (made) out.push(made);
    return made;
  };
  const offset = Number(options.hasHeaders);
  /** "Temizlikleri tut" and "gizli olanları göster" hold a value that looks like an order. */
  const order = (...keys) => {
    const mark = clause.get(...keys);
    const free = mark && isValue(mark) && clause.all(...keys).find((own) => !own.partial && !isValue(own));
    return free || (mark && isValue(mark) && !(mark.stem && !mark.partial) ? undefined : mark);
  };
  const remove = order('remove', 'unwanted');
  const away = remove ?? order('hide') ?? order('clean');
  const keep = order('only', 'show', 'stay', 'filter');
  const row = clause.get('row');
  const typeOf = (id) => typeFor(clause, id);
  const untouched =
    !options.filters.length &&
    !options.removed.size &&
    !options.sort &&
    !options.unique &&
    !options.uniqueBy &&
    !options.dropEmpty;

  readNumbers();
  readTotals();
  readBlankRows();
  readRepeats();
  readSpaces();
  readClearing();
  if (conditions.length) readFilters();
  else if (clause.get('filter', 'only') && clause.weight <= 1.4) suggestFilters();
  if (clause.get('remove', 'clean') && clause.weight <= 1) suggestCleaning(clause.get('remove', 'clean'));
  return out;

  /** "toplam satırını sil": the rows that add the others up. */
  function readTotals() {
    const { totals = [] } = context;
    const total = clause.get('total');
    if (!totals.length || !total || !remove || clause.columns.some(({ quality }) => quality > 0.7)) return;
    push({
      id: 'remove:totals',
      title: `Toplam ${totals.length > 1 ? 'satırlarını' : 'satırını'} çıkar`,
      icon: 'trash',
      patch: removeRows(totals),
      base: row ? 0.98 : 0.9,
      whole: true,
      used: [total, row, remove, ...clause.all('all')],
    });
  }

  function readNumbers() {
    if (!row && !clause.amounts.some(({ ordinal }) => ordinal)) return;
    const edge = clause.tokens.findIndex(
      ({ word }, at) => at >= clause.from && at < clause.to && /^(?:ilk|son)$/.test(word),
    );
    const turn = others ?? clause.get('except');
    const verb = remove ?? clause.get('hide') ?? clause.get('stay') ?? keep;
    if (!verb && (edge < 0 || !row)) return;
    if (verb && !turn && verb === keep && edge < 0) return;
    if (verb && verb.bits & NEGATIVE && verb.key !== 'unwanted') return;
    const keeps = !!turn || !verb || (verb !== remove && verb !== clause.get('hide'));
    if (keeps && (!untouched || !(context.rows <= MOST_ROWS))) return;
    // "2. satırdan sonrasını sil" is about more rows than the one it names.
    if (clause.get('later', 'earlier', 'since', 'until')) return;
    const bound = conditions.flatMap(({ used }) => used);
    const free = (item) => !bound.includes(item);
    const numbers = new Set();
    const labels = [];
    const used = [];
    for (const range of clause.ranges.filter(free)) {
      const [low, high] = [range.low.value, range.high.value].sort((a, b) => a - b);
      if (!Number.isInteger(low) || !Number.isInteger(high) || low < 1 || high - low > MOST_ROWS) return;
      for (let n = low; n <= high; n++) numbers.add(n);
      labels.push(`${formatNumber(low)}-${formatNumber(high)}`);
      used.push(range);
    }
    for (const amount of clause.amounts.filter(free)) {
      if (clause.ranges.some((range) => amount.from >= range.from && amount.to <= range.to)) continue;
      const lead = clause.tokens[amount.from - 1]?.word;
      if ((lead === 'ilk' || lead === 'son') && !amount.ordinal) {
        const all = context.rows;
        if (!untouched || !all || amount.value > all) return;
        const first = lead === 'ilk' ? 1 : all - amount.value + 1;
        for (let n = first; n < first + amount.value; n++) numbers.add(n);
        labels.push(lead);
        used.push(amount, { from: amount.from - 1, to: amount.from });
        continue;
      }
      if (!Number.isInteger(amount.value) || amount.value < 1 || amount.percent || amount.money) return;
      numbers.add(amount.value);
      labels.push(formatNumber(amount.value));
      used.push(amount);
    }
    if (!numbers.size) {
      if (edge < 0 || row?.from !== edge + 1 || !untouched || !context.rows) return;
      const n = clause.tokens[edge].word === 'ilk' ? 1 : context.rows;
      numbers.add(n);
      labels.push(clause.tokens[edge].word);
      used.push({ from: edge, to: edge + 1 });
    }
    if (untouched && context.rows && [...numbers].some((n) => n > context.rows)) return;
    const side = { ilk: 'İlk', son: 'Son' }[labels[0]];
    const count = numbers.size;
    const said = side
      ? `${side} ${count > 1 ? `${formatNumber(count)} ` : ''}satırı`
      : `${listOf(labels)}. ${count > 1 ? 'satırları' : 'satırı'}`;
    const wanted = keeps
      ? Array.from({ length: context.rows }, (_, i) => i + 1).filter((n) => !numbers.has(n))
      : [...numbers];
    push({
      id: `${keeps ? 'keep' : 'remove'}:${labels.join('+')}`,
      title: keeps ? `Yalnızca ${side ? uncapitalize(said) : said} bırak` : `${said} çıkar`,
      icon: keeps ? 'filter' : 'trash',
      detail: keeps ? 'Diğer satırlar çıkarılır.' : undefined,
      patch: removeRows(wanted.map((n) => n - 1 + offset)),
      base: !verb ? 0.62 : row ? 0.97 : 0.7,
      whole: true,
      used: [
        ...used,
        row,
        verb,
        turn,
        ...clause.all('all', 'between', 'only', 'show', 'stay', 'remove', 'unwanted', 'hide'),
      ],
    });
  }

  function readBlankRows() {
    const blank = clause.get('blankRows');
    const loose = clause.get('blank');
    const mark =
      blank ?? (loose && !conditions.length && !clause.columns.length && !clause.get('column', 'cell') ? loose : null);
    if (!mark) return;
    const back =
      clause.get('restore') ??
      (clause.get('stay') && !away ? clause.get('stay') : null) ??
      (clause.get('show') && !away ? clause.get('show') : null);
    if (!blank && back) return;
    const used = [mark, row, away, clause.get('clean'), back, ...clause.all('all', 'be')];
    if (back) {
      push({
        id: 'blank:keep',
        title: 'Boş satırları geri getir',
        patch: setOptions({ dropEmpty: false }),
        base: 0.9,
        used,
      });
      return;
    }
    push({
      id: 'blank:drop',
      title: 'Boş satırları çıkar',
      icon: 'trash',
      patch: setOptions({ dropEmpty: true }),
      base: away ? 0.96 : mark.partial ? 0.6 : 0.62,
      whole: true,
      used,
    });
  }

  function readRepeats() {
    const mark = clause.get('repeats') ?? clause.get('unique');
    if (!mark) return;
    const verb = away ?? clause.get('unique', 'merge');
    const back =
      clause.get('restore') ?? (clause.get('stay') && !away && !clause.get('unique') ? clause.get('stay') : null);
    const ignored = clause.get('ignore') ?? clause.get('except');
    const words = [
      ignored,
      ...clause.all('repeats', 'unique', 'per', 'be', 'make', 'all', 'cell', 'stay', 'only', 'column', 'contains'),
      row,
      away,
      clause.get('clean'),
      clause.get('merge'),
    ];
    if (back && !clause.get('unique')) {
      push({
        id: 'repeats:keep',
        title: 'Tekrar eden satırları geri getir',
        patch: setOptions({ unique: false, uniqueBy: null }),
        base: 0.92,
        used: [...words, back],
      });
      return;
    }
    if (clause.get('howMany', 'which', 'tally') || asksAboutRepeats(clause)) return;
    const groups = columnGroups(clause);
    const person = groups.length ? null : findPerson(clause, NAME);
    const said = person ? [person.column] : [...new Set(groups.flatMap(idsOf))];
    const ids = ignored ? options.columns.filter((id) => !said.includes(id)) : said;
    const refs = person ? [person] : groups.flatMap((group) => [...group.refs, group.noun]);
    const sure = verb && !mark.partial ? 0.96 : 0.6;
    const names = said.map((id) => nameFor(clause, id));
    if (ids.length && said.length)
      push({
        id: `repeats:${ids}`,
        title: ignored
          ? `${listOf(names.map((name) => nameOf(name)))} dışında aynı olan satırları çıkar`
          : `${columnsWith(names, 'loc')} tekrar eden satırları çıkar`,
        icon: 'trash',
        base: sure,
        detail: ignored ? 'Aynı olanlardan ilki kalır.' : 'Her değerin ilk geçtiği satır kalır.',
        patch: setOptions({ unique: false, uniqueBy: ids }),
        whole: true,
        used: [...words, ...refs, ...clause.categories],
      });
    else
      push({
        id: 'repeats:drop',
        title: 'Tekrar eden satırları çıkar',
        icon: 'trash',
        detail: 'Bütün hücreleri aynı olanlardan ilki kalır.',
        patch: setOptions({ unique: true, uniqueBy: null }),
        base: sure,
        whole: true,
        used: words,
      });
  }

  function readSpaces() {
    const mark = clause.get('spaces');
    if (
      !mark ||
      (clause.get('innerSpaces') && !clause.get('innerSpaces').partial) ||
      clause.columns.length ||
      clause.get('instead')
    )
      return;
    const back = clause.get('restore');
    const used = [...clause.all('spaces', 'cell', 'all', 'make'), away, clause.get('clean'), back];
    if (back)
      push({
        id: 'trim:off',
        title: 'Kenar boşluklarını geri getir',
        patch: setOptions({ trim: false }),
        base: 0.9,
        used,
      });
    else
      push({
        id: 'trim',
        title: 'Kenar boşluklarını kırp',
        icon: 'check',
        patch: setOptions({ trim: true }),
        base: away || mark.bits & ORDER ? 0.95 : 0.62,
        used,
      });
  }

  function readClearing() {
    const noun = clause.get('filterNoun');
    const off = clause.get('remove', 'cancel', 'clean', 'reset', 'hide', 'unwanted');
    const refs = clause.columns;
    const ids = refs.map(({ column }) => column);
    if (noun && !noun.partial && off) {
      if (ids.length)
        push({
          id: `filters:clear:${ids}`,
          title: `${columnsWith(
            ids.map((id) => nameFor(clause, id)),
            'gen',
          )} ${ids.length > 1 ? 'koşullarını' : 'koşulunu'} kaldır`,
          icon: 'filter',
          patch: dropFilters(ids),
          base: 0.96,
          used: [noun, off, ...refs, clause.get('column')],
        });
      else
        push({
          id: 'filters:clear',
          title: 'Koşulları kaldır',
          icon: 'filter',
          patch: dropFilters(null),
          base: 0.96,
          used: [noun, off, ...clause.all('all')],
        });
    } else if (noun && options.filters.length && !conditions.length && !ids.length)
      push({
        id: 'filters:clear',
        title: 'Koşulları kaldır',
        icon: 'filter',
        patch: dropFilters(null),
        base: 0.6,
        used: [noun],
      });
    const all = clause.get('all');
    const show = clause.get('show', 'restore');
    const deleted = row && clause.get('restore') && !clause.get('blankRows', 'repeats');
    const plain =
      all &&
      show &&
      !clause.get('reset') &&
      !show.partial &&
      !clause.columns.length &&
      coverage(clause, [all, show]) > 0.9;
    if (
      (deleted || (row && all && show) || plain) &&
      !conditions.length &&
      !clause.get('blankRows', 'repeats', 'column')
    ) {
      const erased = clause.tokens
        .slice(clause.from, clause.to)
        .findIndex(({ word }) => /^(?:silin|cikar|cikan|sildig)/.test(word));
      const used = [
        row,
        all,
        show,
        deleted && clause.get('restore'),
        ...clause.all('hidden', 'remove'),
        erased >= 0 && { from: clause.from + erased, to: clause.from + erased + 1 },
      ];
      if (deleted && erased >= 0)
        push({
          id: 'removed:restore',
          title: 'Çıkarılan satırları geri getir',
          patch: setOptions({ removed: new Set() }),
          base: 0.95,
          used,
        });
      else
        push({
          id: 'rows:all',
          title: 'Bütün satırları göster',
          detail: 'Koşullar kalkar, çıkarılan satırlar geri gelir.',
          icon: 'show',
          base: 0.93,
          used,
          patch: setOptions({ filters: [], removed: new Set(), dropEmpty: false, unique: false, uniqueBy: null }),
        });
    }
  }

  function readFilters() {
    const leaving =
      remove && !(remove.bits & NEGATIVE && remove.key !== 'unwanted' && !(remove.bits & PARTICIPLE))
        ? remove
        : (order('hide', 'clean') ??
          clause.each('show', 'stay').find((mark) => mark.bits & NEGATIVE && !(mark.bits & PARTICIPLE)));
    const no = others ? null : leaving;
    // "İzmirdekilerin telefonu kalsın" wants nothing to go.
    const verb = no ?? clause.get('stay');
    if (hidesCells() || (verb && namesCells(verb)) || (no && sparesSome())) return;
    const either = !!conditions.parts;
    const words = [
      ...clause.all(
        'be',
        'row',
        'show',
        'only',
        'stay',
        'filter',
        'filterNoun',
        'all',
        'cell',
        'dates',
        'column',
        'inside',
        'contains',
        'present',
        'table',
        'which',
        'query',
      ),
      ...(others ? [others, ...clause.all('remove', 'unwanted', 'hide')] : []),
      // "Google sayfaları", "aktif kampanyalar"
      ...clause.columns.filter(
        (ref) =>
          ref.bits & PLURAL &&
          (ref.quality < 0.9 ||
            clause.endingAt(ref.from, 'be') ||
            conditions.some(({ used }) => used.some((part) => part.to === ref.from))),
      ),
      ...tailsOf(clause, clause.columns),
      // "2020 sonrası işe başlayanlar"
      ...(conditions.some(({ time }) => time) ? clause.all('starts', 'ends') : []),
      ...clause.categories.filter(
        (mark) =>
          !isValue(mark) &&
          conditions.some(({ used }) => used.some((ref) => ref.from <= mark.to && mark.from < ref.to)),
      ),
    ];
    // "Yörem Gıda’nın ürünleri": the rows are named right behind the value.
    const things = clause.columns.filter((ref) => ref.bits & PLURAL && isRowNoun(clause, ref));
    const followed = conditions.some(({ used }) => used.some((ref) => ref?.value && things.some(({ from }) => from === ref.to)));
    const certain = keep || row || followed || clause.get('be') || conditions.some(({ bare }) => !bare);
    const assumed = conditions.find((condition) => condition.assumed || condition.others.length);
    const versions = [conditions];
    if (assumed)
      for (const other of assumed.others.slice(0, 3))
        versions.push(
          conditions.map((condition) => (condition === assumed ? elsewhere(condition, other, table) : condition)),
        );
    const older = conditions.find(({ spans }) => spans?.length);
    if (older)
      for (const make of older.spans.slice(0, 3)) {
        const next = make();
        versions.push(
          conditions.map((condition) =>
            condition === older ? { ...older, ...next, note: undefined } : condition,
          ),
        );
      }
    const typed = conditions.length === 1 && conditions[0].partial;
    if (typed)
      for (const rival of conditions[0].rivals.slice(0, 3)) {
        const [column] = rival.columns;
        const filters = [{ column, op: 'in', values: [rival.value] }];
        versions.push([
          {
            ...conditions[0],
            column,
            filters,
            say: describe(filters[0], nameFor(clause, column), typeOf(column)),
          },
        ]);
      }

    if (readExcepted(words, no)) return;
    if (no && either) {
      const used = [...conditions.parts.flat().flatMap((condition) => condition.used), ...words, ...clause.all('or')];
      removeMatching(conditions.parts, used, no, notesOf(conditions.parts.flat()), 0);
      return;
    }
    for (const [i, version] of versions.entries()) {
      const notes = notesOf(version);
      if (assumed && i <= assumed.others.length && !typed) {
        const own = version[conditions.indexOf(assumed)];
        const said =
          own.value && !own.part
            ? listOf((own.filters[0].values ?? [own.filters[0].value]).map((value) => quote(value)))
            : null;
        if (own.others.length || i)
          notes.push(
            said ? `${nameOf(nameFor(clause, own.column))}: ${said}` : `Sütun: ${nameOf(nameFor(clause, own.column))}`,
          );
      }
      const used = [...version.flatMap((condition) => condition.used), ...words];
      const step = i * 0.05;
      if (no) removeMatching([version], used, no, notes, step);
      else keepMatching(version, used, notes, either ? step + 0.35 : step, certain, either && 'Koşulların hepsi birden aranır.');
    }
  }

  /** "Müdürler hariç maaşları maskele": this is about cells, and no row may go in their place. */
  function hidesCells() {
    return clause
      .each('mask', 'anonymize', 'alias', 'partial', 'full')
      .some((mark) => mark.bits & ORDER && !mark.partial && !mark.guessed && !isValue(mark));
  }
  /** "İzmir telefonlarını sil", "müdürler hariç maaşları gizle": cells of some rows, not the rows. */
  function namesCells(verb) {
    const bound = conditions.flatMap(({ used }) => used);
    const asked = conditions.map(({ column }) => column);
    return [...clause.columns, ...clause.categories].some(
      (ref) =>
        (ref.bits & ACCUSATIVE || ref.to === verb.from) &&
        !asked.includes(ref.column) &&
        !covers(bound, ref) &&
        isCellNoun(clause, ref),
    );
  }
  /** "Ankara siparişlerini sil ama ödenmeyenler kalsın": one condition out of both wishes would turn one around. */
  function sparesSome() {
    return (
      conditions.length > 1 &&
      clause.all('stay', 'show').some((mark) => !mark.partial && !mark.guessed && !(mark.bits & PARTICIPLE) && !isValue(mark))
    );
  }

  function keepMatching(version, used, notes, step, certain, caution) {
    const filters = version.flatMap((condition) => condition.filters);
    if (!isValid(filters, typeOf)) return;
    // "Durumu kargoda olanları Yolda yap" wants cells to change, not rows to go.
    if (!keep && clause.all('make', 'change').some((mark) => !mark.partial && !mark.guessed && /^(?:yap|yaz|degis|cev)/.test(clause.tokens[mark.from].word))) return;
    const weak = version.some((condition) => condition.weak);
    const typed = version.some((condition) => condition.partial);
    push({
      id: `filter:${filters.map(keyOf).join('&')}`,
      title: `Yalnızca ${joinAttributes(version.map(({ say }) => say))} satırları göster`,
      detail: joinNotes(notes),
      ...(caution ? { caution } : {}),
      icon: 'filter',
      patch: addFilters(filters),
      base: (typed ? 0.55 : certain ? 0.95 : 0.6) - step - (weak ? 0.25 : 0),
      used,
    });
  }

  /**
   * "İptaller dışındakileri sil" keeps those alone. Behind several conditions the word may turn around all of them, as in
   * "izmirdeki iptaller hariç", or the last one, as in "kasım, izmir hariç": the likelier reading comes first.
   */
  function readExcepted(words, no) {
    const last = conditions.at(-1);
    const rest = conditions.slice(0, -1);
    if (!last.excepted || rest.some(({ excepted }) => excepted)) return false;
    const straight = [...rest, { ...last, ...last.straight }];
    const used = [...conditions.flatMap((condition) => condition.used), ...words, no];
    const notes = () => notesOf(conditions);
    if (conditions.parts) {
      used.push(...clause.all('or'));
      const parts = conditions.parts.map((part) => part.map((condition) => (condition.excepted ? { ...condition, ...condition.straight } : condition)));
      if (!no) removeMatching(parts, used, null, notes(), 0);
      // What is neither one nor the other; groups of several conditions have no plain words for it.
      else if (parts.every(([own, more]) => !more && (own.excepted || own.turned)))
        removeMatching([conditions.parts.map(([own]) => (own.excepted ? own : { ...own, ...own.turned }))], used, no, notes(), 0);
      return true;
    }
    const keepAll = (step) => keepMatching(straight, used, notes(), step, true, no && 'Hücresi boş olanlar da çıkar.');
    if (!rest.length) {
      if (no) keepAll(0);
      return !!no;
    }
    const [{ from }] = last.used;
    const mark = clause.all('except').find((own) => own.from >= from);
    // "İzmir ve iptal dışındakiler" is neither of them.
    const listed = conditions.every(({ bare, value, used: [item] }, i) => {
      const next = conditions[i + 1]?.used[0];
      return !next || (bare && value && clause.tokens.slice(item.to, next.from).every(({ word }) => /^(?:ve|,)$/.test(word)) && item.to < next.from);
    });
    if (listed) {
      const neither = [...rest.map((condition) => ({ ...condition, ...condition.turned })), last];
      if (no) removeMatching([neither], used, no, notes(), 0);
      else keepMatching(neither, used, notes(), 0, true);
      return true;
    }
    const whole =
      clause.endingAt(mark.from, 'be') ||
      rest.every(({ value, time, used: [item] }) => (value || time) && item.bits & RELATIVE && item.to <= from);
    if (no) {
      keepAll(whole ? 0 : 0.3);
      removeMatching([conditions], used, no, notes(), whole ? 0.3 : 0);
    } else {
      if (whole) removeMatching([straight], used, null, notes(), 0);
      keepMatching(conditions, used, notes(), whole ? 0.3 : 0, true);
    }
    return true;
  }

  /** Takes out the rows that meet every condition of one of the `parts`, and says exactly that. */
  function removeMatching(parts, used, verb, notes, step) {
    const filters = parts.map((part) => leaveOut(part.flatMap((condition) => condition.filters)));
    if (!isValid(filters, typeOf)) return;
    const say = ({ say, filters: [filter], column }) => describePresent(say, filter, nameFor(clause, column), typeOf(column));
    const said = parts.map((part) => `${joinAttributes(part.map(say))} satırları`);
    push({
      id: `drop:${filters.map(keyOf).join('&')}`,
      title: capitalize(`${said.length > 1 && parts.some((part) => part.length > 1) ? said.join(', ayrıca ') : listOf(said)} çıkar`),
      detail: joinNotes(notes),
      icon: 'filter',
      patch: addFilters(filters),
      base: 0.95 - step,
      whole: true,
      used: [...used, verb, ...clause.all('make')],
    });
  }

  /** "sil" or "temizle" alone: only what does no harm, and never first with certainty. */
  function suggestCleaning(verb) {
    const spaces = {
      id: 'trim',
      title: 'Kenar boşluklarını kırp',
      icon: 'check',
      patch: setOptions({ trim: true }),
    };
    const blank = {
      id: 'blank:drop',
      title: 'Boş satırları çıkar',
      icon: 'trash',
      patch: setOptions({ dropEmpty: true }),
    };
    const repeats = {
      id: 'repeats:drop',
      title: 'Tekrar eden satırları çıkar',
      icon: 'trash',
      patch: setOptions({ unique: true, uniqueBy: null }),
    };
    const list = verb.key === 'clean' ? [spaces, blank, repeats] : [blank, repeats];
    for (const [i, item] of list.entries()) push({ ...item, base: 0.58 - i * 0.03, used: [verb] });
  }

  function suggestFilters() {
    const verb = clause.get('filter', 'only');
    const picks = table.columns.filter(
      ({ hidden, type, flags, values = [] }) =>
        !hidden && !flags && type.kind === 'text' && values.length > 1 && values.length < 40,
    );
    for (const [i, column] of picks.slice(0, 2).entries())
      for (const [j, value] of column.values
        .filter((text) => String(text).trim())
        .slice(0, 2)
        .entries()) {
        const filter = { column: column.id, op: 'in', values: [String(value).trim()] };
        push({
          id: `filter:${column.id}:in:${value}`,
          title: `Yalnızca ${describe(filter, column.name, column.type)} satırları göster`,
          icon: 'filter',
          patch: addFilters([filter]),
          base: (verb.partial ? 0.5 : 0.6) - i * 0.04 - j * 0.02,
          used: [verb],
        });
      }
  }
}

const notesOf = (conditions) => conditions.map(({ note }) => note).filter(Boolean);
const keyOf = ({ column, op, value, values, to, all }) =>
  all ? `not(${all.map(keyOf).join('&')})` : [column, op, values?.join('|') ?? value ?? '', ...(to === undefined ? [] : [to])].join(':');

/** "Paylaşıma hazırla": every open category masked, spaces trimmed, blank rows gone. */
export function readReady(clause, context, { flags, patch, list }) {
  const mark = clause.get('ready');
  if (!mark) return [];
  const repeats = clause.get('repeats');
  const steps = [
    flags ? `${list} maskelenir` : null,
    'kenar boşlukları kırpılır',
    repeats ? 'boş ve tekrar eden satırlar çıkarılır' : 'boş satırlar çıkarılır',
  ].filter(Boolean);
  const made = offer(clause, {
    id: repeats ? 'ready:unique' : 'ready',
    kind: 'change',
    title: 'Tabloyu paylaşıma hazırla',
    detail: capitalize(`${listOf(steps)}.`),
    icon: 'check',
    patch: chain([patch, setOptions({ trim: true, dropEmpty: true, ...(repeats ? { unique: true } : {}) })]),
    base: 0.97,
    used: [mark, repeats, clause.get('remove', 'clean'), ...clause.all('table', 'all', 'make', 'row', 'sensitive')],
  });
  return made ? [made] : [];
}
