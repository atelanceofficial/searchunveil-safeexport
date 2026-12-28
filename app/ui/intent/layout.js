// Columns: hiding, bringing back, keeping only some, moving and renaming.
import { rawText } from './clause.js';
import { hideColumns, keepColumns, moveColumns, setOptions, showColumns, swapColumns } from './edits.js';
import { isRowNoun } from './names.js';
import { columnGroups, idsOf, isAnchor, isObject, isShown, nameFor, offer, ownersIn, tailsOf } from './suggest.js';
import { columnsWith, nameOf, quote } from './titles.js';
import { DATIVE, NEGATIVE, ORDER, PLURAL } from './turkish.js';

const names = (clause, ids) => ids.map((id) => nameFor(clause, id));
const partsOf = (group) => [...group.refs, group.noun];

export function readLayout(clause, context, source) {
  const { options } = context;
  const { table } = clause;
  const out = [];
  const push = (suggestion) => {
    const made = offer(clause, { kind: 'change', icon: 'columns', ...suggestion });
    if (made) out.push(made);
  };
  const bound = clause.conditions.filter(({ bare }) => !bare).flatMap(({ used }) => used);
  const owners = ownersIn(clause);
  const groups = columnGroups(
    clause,
    // "Siparişleri sil" is about rows, not about the column "Sipariş No".
    clause.columns.filter(
      (ref) => !bound.includes(ref) && !owners.includes(ref) && !(ref.bits & PLURAL && isRowNoun(clause, ref)),
    ),
  );
  // "Maile gerek yok"
  const needless = clause.get('unwanted');
  const objects = groups.filter((group) => isObject(group) || (needless && group.bits & DATIVE));
  const noun = clause.get('column');
  const rowNoun = clause.get('row', 'cell', 'spaces', 'text', 'repeats', 'maskNoun', 'filterNoun');
  const everyOne = clause.get('all');
  const ids = [...new Set(objects.flatMap(idsOf))];
  const refs = [...objects.flatMap(partsOf), ...owners, ...tailsOf(clause, clause.columns)];

  readRename();
  readMove();
  readVisibility();
  return out;

  function readVisibility() {
    const show = clause.any('show');
    const restore = clause.get('restore', 'add');
    const denied = show && !show.partial && show.bits & NEGATIVE ? show : null;
    const hide = clause.get('hide');
    const remove = clause.get('remove', 'unwanted');
    const away = denied ?? (hide && (!remove || remove.partial) ? hide : remove);
    // "Sona at" throws nothing away.
    if (away?.key === 'remove' && clause.get('toStart', 'toEnd') && /^at/.test(clause.tokens[away.from].word)) return;
    const only = clause.get('only');
    const others = clause.get('others', 'except');
    const stay = clause.get('stay');
    const hiddenWord = clause.get('hidden');
    const absent = table.columns.filter(({ id }) => !isShown(options, id)).map(({ id }) => id);

    const blank = clause.get('blankColumns');
    if (blank && !clause.conditions.some(({ bare }) => !bare)) {
      const empty = table.columns
        .filter(({ id, values = [] }) => isShown(options, id) && !values.some((value) => String(value).trim()))
        .map(({ id }) => id);
      if (empty.length && empty.length < options.columns.length)
        push({
          id: 'hide:blank',
          title: `Boş ${empty.length > 1 ? 'sütunları' : 'sütunu'} gizle`,
          detail: names(clause, empty)
            .map((name) => nameOf(name))
            .join(', '),
          icon: 'hide',
          patch: hideColumns(empty),
          base: 0.95,
          used: [blank, away, clause.get('clean')],
        });
      return;
    }
    const risky = clause.get('sensitive');
    if (risky && noun && away) {
      const flagged = table.columns.filter(({ id, flags }) => flags && isShown(options, id)).map(({ id }) => id);
      if (flagged.length && flagged.length < options.columns.length)
        push({
          id: 'hide:sensitive',
          title: 'Kişisel veri olan sütunları gizle',
          detail: names(clause, flagged)
            .map((name) => nameOf(name))
            .join(', '),
          icon: 'hide',
          patch: hideColumns(flagged),
          base: 0.95,
          used: [risky, noun, away],
        });
    }
    if (noun && ((hiddenWord && (show || restore)) || (everyOne && (show || restore)))) {
      const back = absent.length ? absent : table.columns.map(({ id }) => id);
      push({
        id: 'show:all',
        title: 'Bütün sütunları göster',
        icon: 'show',
        patch: showColumns(back),
        base: 0.95,
        used: [noun, hiddenWord, everyOne, show, restore],
      });
    }
    if (!ids.length) {
      if (away?.partial || (away && !rowNoun && clause.weight <= 1)) offerEach(away);
      else if (show && clause.weight <= 1)
        push({
          id: 'show:all',
          title: 'Bütün sütunları göster',
          icon: 'show',
          patch: showColumns(table.columns.map(({ id }) => id)),
          base: 0.55,
          used: [show],
        });
      return;
    }
    if (rowNoun && !noun) return;

    // "Kaynak ve Sayfa dışındaki sütunları gizle", "sadece Kaynak kalsın"
    const keeping = (others && (away || show || stay || noun || others.key === 'except')) || (only && !away);
    if (keeping) {
      if (others?.key === 'except' && !away && !only) {
        const rest = options.columns.filter((id) => !ids.includes(id));
        if (rest.length)
          push({
            id: `hide:${ids}`,
            title: `${columnsWith(names(clause, ids))} gizle`,
            icon: 'hide',
            patch: hideColumns(ids),
            base: 0.84,
            used: [...refs, others, show, everyOne, noun, stay],
          });
        return;
      }
      push({
        id: `only:${ids}`,
        title: `Yalnızca ${columnsWith(names(clause, ids))} göster`,
        icon: 'columns',
        patch: keepColumns(ids),
        base: noun || stay || others ? 0.96 : 0.9,
        whole: true,
        used: [...refs, only, others, away, show, stay, everyOne, noun, clause.get('open')],
      });
      return;
    }
    if (away) {
      if (!denied && away.key !== 'unwanted' && away.bits & NEGATIVE) return;
      if (
        ids.length >= options.columns.filter((id) => isShown(options, id)).length &&
        ids.every((id) => isShown(options, id))
      )
        return;
      const named = objects.some(({ refs: [ref] }) => ref.called && table.byId.get(ref.column).flags);
      const category = (clause.categories.length || named) && !objects.some((group) => group.noun);
      push({
        id: `hide:${ids}`,
        title: `${columnsWith(names(clause, ids))} gizle`,
        icon: 'hide',
        patch: hideColumns(ids),
        detail: away.key === 'remove' ? 'Çıktıya girmez, istediğinizde geri gelir.' : undefined,
        base: category ? (away.key === 'hide' ? 0.8 : 0.93) : 0.95,
        whole: !noun,
        used: [...refs, ...clause.categories, away, noun, everyOne, clause.get('make')],
      });
      return;
    }
    if (show || restore || clause.get('open')) {
      const missing = ids.filter((id) => !isShown(options, id));
      const word = [show, restore, clause.get('open')];
      if (missing.length)
        push({
          id: `show:${missing}`,
          title: `${columnsWith(names(clause, missing))} göster`,
          icon: 'show',
          patch: showColumns(missing),
          base: 0.96,
          used: [...refs, ...word, noun],
        });
      else if (show && !clause.conditions.length)
        push({
          id: `only:${ids}`,
          title: `Yalnızca ${columnsWith(names(clause, ids))} göster`,
          icon: 'columns',
          patch: keepColumns(ids),
          base: 0.66,
          whole: true,
          used: [...refs, show, noun],
        });
    }
  }

  function offerEach(verb) {
    const shown = options.columns.slice(0, 5);
    if (options.columns.length < 2) return;
    const risky = [...shown].sort((a, b) => Number(!!table.byId.get(b)?.flags) - Number(!!table.byId.get(a)?.flags));
    for (const [i, id] of risky.slice(0, 4).entries())
      push({
        id: `hide:${id}`,
        title: `${columnsWith([nameFor(clause, id)])} gizle`,
        icon: 'hide',
        patch: hideColumns([id]),
        base: (verb.key === 'hide' ? 0.6 : 0.5) - i * 0.02,
        used: [verb, noun],
      });
  }

  function readMove() {
    if (clause.get('sort', 'rename')) return;
    const verb = clause.get('move', 'make', 'change');
    const swap = clause.get('swap');
    if (swap && ids.length === 0) {
      const all = groups.flatMap(idsOf);
      if (all.length === 2) pushSwap(all, groups.flatMap(partsOf), swap);
    } else if (swap && groups.flatMap(idsOf).length === 2)
      return pushSwap(groups.flatMap(idsOf), groups.flatMap(partsOf), swap);
    const pair = groups.flatMap(idsOf);
    const tied = clause.tokens.slice(clause.from, clause.to).some(({ word }) => word === 'ile');
    const trade = clause.get('change');
    if (tied && trade && pair.length === 2 && !clause.get('as')) pushSwap(pair, groups.flatMap(partsOf), trade, 0.85);
    if (!groups.length || clause.conditions.some(({ bare }) => !bare)) return;
    const beside = clause.get('beside');
    if (beside && pair.length > 1) {
      const [first, ...next] = pair;
      push({
        id: `beside:${pair}`,
        title: `${columnsWith(names(clause, pair))} yan yana getir`,
        patch: moveColumns(next, (rest) => (rest.includes(first) ? rest.indexOf(first) + 1 : rest.length)),
        base: 0.96,
        used: [...groups.flatMap(partsOf), beside, verb, ...clause.all('make', 'show')],
      });
      return;
    }

    for (const [key, side] of [
      ['after', 1],
      ['before', 0],
      ['later', 1],
      ['earlier', 0],
    ]) {
      const mark = clause.get(key);
      if (!mark || (mark.partial && !clause.open)) continue;
      const anchor =
        groups.filter((group) => group.to <= mark.from && isAnchor(group)).at(-1) ??
        (groups.length > 1 && groups.find((group) => group.to === mark.from));
      const moved = groups.filter((group) => group !== anchor);
      if (!anchor || anchor.refs.length !== 1 || !moved.length) continue;
      const [target] = idsOf(anchor);
      const own = [...new Set(moved.flatMap(idsOf))].filter((id) => id !== target);
      if (!own.length) continue;
      const anchorName = columnsWith([nameFor(clause, target)], 'gen');
      push({
        id: `move:${own}:${side ? 'after' : 'before'}:${target}`,
        title: `${columnsWith(names(clause, own))} ${anchorName} ${side ? 'sağına' : 'soluna'} taşı`,
        patch: moveColumns(own, (rest) => (rest.includes(target) ? rest.indexOf(target) + side : rest.length)),
        base: 0.96,
        used: [...groups.flatMap(partsOf), mark, verb],
      });
      return;
    }
    if (!ids.length) return;
    const title = (where) => `${columnsWith(names(clause, ids))} ${where}`;
    const start = clause.get('toStart');
    const end = clause.get('toEnd');
    if (start || end) {
      const mark = start ?? end;
      // "Gösterim başına harcama" is a ratio, not a place.
      const ratio = clause.get('per')?.from === mark.from && !verb;
      if (ratio && (groups.length > 1 || mark.from < groups[0].from)) return;
      const certain = verb || noun || !clause.get('atTop', 'atBottom');
      push({
        id: `move:${ids}:${start ? 'start' : 'end'}`,
        title: title(start ? 'başa taşı' : 'sona taşı'),
        patch: moveColumns(ids, (rest) => (start ? 0 : rest.length)),
        base: certain || clause.get('remove') ? 0.96 : 0.8,
        used: [
          ...refs,
          mark,
          verb,
          ...clause.all('make', 'move'),
          ...clause.all('remove').filter(({ from }) => /^at/.test(clause.tokens[from].word)),
        ],
      });
      return;
    }
    const step = clause.get('stepLeft') ?? clause.get('stepRight');
    if (step) {
      const by = step.key === 'stepLeft' ? -1 : 1;
      push({
        id: `move:${ids}:${by}`,
        title: title(by < 0 ? 'bir sola taşı' : 'bir sağa taşı'),
        base: 0.94,
        used: [...refs, step, verb],
        patch: moveColumns(ids, (rest, shown) => shown.indexOf(ids[0]) + by),
      });
      return;
    }
    const place = clause.amounts.find((amount) => amount.ordinal && clause.at(amount.to, 'order', 'column'));
    if (place && verb) {
      push({
        id: `move:${ids}:${place.value}`,
        title: title(`${place.value}. sıraya taşı`),
        base: 0.95,
        used: [...refs, place, clause.at(place.to, 'order', 'column'), verb],
        patch: moveColumns(ids, () => place.value - 1),
      });
    }
  }
  function pushSwap([a, b], used, swap, base = 0.96) {
    push({
      id: `swap:${a}:${b}`,
      title: `${columnsWith(names(clause, [a, b]), 'gen')} yerini değiştir`,
      patch: swapColumns(a, b),
      base,
      used: [...used, swap],
    });
  }

  /** "Kaynak adını Kanal yap", "Kaynak sütununu Kanal olarak adlandır" */
  function readRename() {
    if (!options.hasHeaders) return;
    const [group] = groups;
    if (!group || group.refs.length !== 1 || group.from > clause.from + 2) return;
    const [ref] = group.refs;
    // "Kargoda olanların durumunu Yolda yap" speaks of cells.
    if (clause.values.some(({ to, partial }) => to <= group.from && !partial)) return;
    const title = clause.at(group.to, 'title') ?? clause.at(group.to, 'header') ?? clause.at(group.to, 'instead');
    const verb = clause.get('rename');
    const start = title ? title.to : group.to;
    const endings = clause
      .all('rename', 'as', 'make', 'change', 'title', 'instead')
      .filter((mark) => !mark.partial && mark.from > start);
    const stop = endings.length ? endings.reduce((first, mark) => (mark.from < first.from ? mark : first)) : null;
    if (!title && !verb && !stop) return;
    if (!stop && !title) return;
    // "Şehri adın yanına al" moves a column.
    const place = clause.at(start, 'after', 'before', 'per');
    if (place && !place.guessed) return;
    let from = start;
    while (
      from < clause.to &&
      (/^(?:artik|bundan|boyle|soyle|:|=|,)$/.test(clause.tokens[from].word) || clause.at(from, 'as'))
    )
      from++;
    const to = stop && stop.from > from ? stop.from : stop ? 0 : clause.to;
    if (to <= from) return;
    if (clause.endingAt(to, 'only')) return;
    const span = { from, to };
    // "Yetkilinin adını maskele" wants something else.
    if (!stop && clause.marks.some((mark) => !mark.partial && mark.bits & ORDER && mark.from >= from && mark.to === to))
      return;
    const said = clause.quotes.find((item) => item.from >= from && item.to <= to);
    const known = clause.marks.some(
      (mark) =>
        !mark.partial &&
        !mark.guessed &&
        mark.from >= from &&
        mark.to <= to &&
        !['title', 'column', ...(group.noun ? ['total', 'average', 'stay'] : [])].includes(mark.key),
    );
    // "Tutarı dolara çevir" asks for another value, not for another name.
    if (!title && !group.noun && stop?.key === 'change' && clause.tokens[stop.from].word.startsWith('cev')) return;
    const value = said?.value ?? rawText(clause, source, from, to);
    if (!value || value.length > 80 || (known && !title && !verb && !said)) return;
    if (!title && !verb && clause.tokens.slice(from, to).some(({ kind }) => kind === 'number')) return;
    const ending = clause.marks.filter(
      (mark) => mark.from >= to && ['rename', 'as', 'make', 'change', 'title'].includes(mark.key),
    );
    const sure = title || verb ? 0.97 : group.noun ? 0.86 : 0.8;
    push({
      id: `rename:${ref.column}:${value}`,
      title: `${columnsWith([nameFor(clause, ref.column)], 'gen')} adını ${quote(value)} yap`,
      icon: 'edit',
      patch: setOptions({}),
      changes: [{ id: 0, column: ref.column, value }],
      base: sure,
      whole: true,
      used: [ref, group.noun, title, span, ...ending],
    });
  }
}
