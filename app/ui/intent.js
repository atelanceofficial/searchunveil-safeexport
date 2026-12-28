// Turkish commands: what people type becomes changes, answers and actions that can be shown before they happen.
import { DETECTORS } from '../engine/detect.js';
import { readActions } from './intent/actions.js';
import { readAnswers } from './intent/answers.js';
import { coverage, cut, readText } from './intent/clause.js';
import { readConditions } from './intent/conditions.js';
import { chain, keepsFilters, maskCategories } from './intent/edits.js';
import { proposeExamples } from './intent/examples.js';
import { readLayout } from './intent/layout.js';
import { weightOf } from './intent/lexicon.js';
import { dedicatedColumns, presentFlags, readMasking } from './intent/masking.js';
import { indexTable, isRowNoun } from './intent/names.js';
import { readSorting } from './intent/order.js';
import { readReady, readRows } from './intent/rows.js';
import { readShape } from './intent/shape.js';
import { covers } from './intent/suggest.js';
import { categoryList, joinTitles } from './intent/titles.js';
import { tokenize } from './intent/tokens.js';
import { LINK, NEGATIVE, NOMINATIVE, ORDER, PARTICIPLE, PLURAL, VERBAL_NOUN, saysNo } from './intent/turkish.js';

const MOST = 8;
const LEAST = 0.3;
const LONGEST = 400;
const SPLITS = 14;

function localDay() {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join(
    '-',
  );
}

function rank(suggestions, limit) {
  const best = new Map();
  for (const item of suggestions)
    if (item && item.score >= LEAST && !(best.get(item.id)?.score >= item.score)) best.set(item.id, item);
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}

const ready = (clause, context) => {
  const flags = presentFlags(context) & ~context.options.allowed;
  const open = flags & ~context.options.personal;
  return readReady(clause, context, {
    flags: open,
    list: categoryList(open),
    patch: (state) => (open ? maskCategories(open, null, dedicatedColumns(clause.table, open))(state) : state),
  });
};

function readClause(clause, context, source, today) {
  clause.conditions = readConditions(clause, source, { today });
  return [
    ...readMasking(clause, context),
    ...readLayout(clause, context, source),
    ...readRows(clause, context),
    ...ready(clause, context),
    ...readSorting(clause, context),
    ...readShape(clause, context, source),
    ...readAnswers(clause, context, source, today),
    ...readActions(clause, context, source),
  ];
}

/** Every reading of one command, also with the runner-up where a name fits several columns. */
function readOne(text, from, to, context, source, today, { rivals = true } = {}) {
  const clause = cut(text, from, to);
  const out = readClause(clause, context, source, today);
  // "Siparişler" are the rows, whichever columns have the word in their heading.
  const vague =
    rivals && !clause.conditions.counts && clause.columns.find((ref) => ref.others.length && !(ref.bits & PLURAL && isRowNoun(clause, ref)));
  if (vague)
    for (const other of vague.others.slice(0, 2)) {
      const columns = clause.columns.map((ref) => (ref === vague ? { ...ref, column: other, others: [] } : ref));
      const again = readClause(cut({ ...text, columns }, from, to), context, source, today);
      out.push(...again.map((item) => ({ ...item, score: item.score * 0.93 })));
    }
  return rank(out, MOST * 2);
}

const VERBS = new Set([
  'mask',
  'anonymize',
  'hide',
  'remove',
  'clean',
  'sort',
  'rename',
  'change',
  'export',
  'save',
  'filter',
  'move',
  'swap',
  'make',
  'swapText',
  'allow',
  'unwanted',
  'show',
  'restore',
  'ready',
  'saveRecipe',
  'undo',
  'redo',
  'merge',
  'paste',
  'copy',
  'audit',
  'lock',
  'give',
  'reset',
  'spaces',
  'unique',
  'stay',
  'open',
  'partial',
  'alias',
  'full',
  'goTo',
  'search',
  'title',
  'enlarge',
  'shrink',
  'upper',
  'lower',
  'titleCase',
]);

/** Wishes that end a command without being verbs of their own: "istemiyorum", "dokunma", "kalsın". */
const FINAL = { unwanted: NOMINATIVE, allow: NOMINATIVE };

const KEEPING = new Set(['only', 'show', 'stay', 'filter', 'filterNoun']);
const TAKING = new Set(['remove', 'unwanted', 'hide', 'clean', 'mask', 'anonymize', 'partial', 'alias', 'full', 'rename', 'change', 'make']);

/** Tokens at which one command may end and the next begin, as `{ end, start }`. */
function joints(text) {
  const { tokens, marks } = text;
  const out = [];
  tokens.forEach((token, at) => {
    if (at === 0) return;
    const linked =
      /^(?:ve|,|;|&|\+|ayrica|ama|fakat|ancak)$/.test(token.word) || (token.word === '.' && token.kind === 'sign');
    const later =
      marks.some((mark) => mark.key === 'then' && mark.from === at && !mark.partial) &&
      !text.times.some((time) => time.to === at) &&
      !text.columns.some((ref) => ref.to === at) &&
      !text.amounts.some((amount) => amount.to === at);
    if (linked || later) {
      let start = at + 1;
      while (
        start < tokens.length &&
        (/^(?:ve|,|;|ayrica|ama|fakat|ancak|da|de|bir)$/.test(tokens[start].word) ||
          marks.some((mark) => mark.key === 'then' && mark.from === start && !mark.partial))
      )
        start++;
      if (start < tokens.length && !out.some((joint) => joint.start === start)) out.push({ end: at, start });
      return;
    }
    const verb = marks.some(
      (mark) =>
        mark.to === at &&
        VERBS.has(mark.key) &&
        !mark.partial &&
        !mark.guessed &&
        !isContent(text, mark) &&
        mark.bits & (LINK | ORDER | NEGATIVE | FINAL[mark.key]),
    );
    // "boş satırları sil tekrarları temizle": an order ends a command, unless only "lütfen" follows.
    if (verb && tokens.slice(at).some(weightOf)) out.push({ end: at, start: at });
  });
  return out;
}

/** "Hazırlanıyor" says how things stand; it is no wish to prepare anything. */
const isContent = ({ tokens, values }, mark) =>
  !mark.stem && (/[iu]yor$/.test(tokens[mark.to - 1].word) || covers(values.filter(({ partial }) => !partial), mark));

const wishes = (text, from, to, ...keys) =>
  text.marks.filter(
    (mark) => mark.from >= from && mark.to <= to && keys.includes(mark.key) && !mark.partial && !mark.guessed && !isContent(text, mark),
  );
/** "Ödenmeyenler kalsın", without "yalnızca" or "gerisi": the wish that some rows stay. */
function sparing(text, from, to) {
  if (wishes(text, from, to, 'only', 'others', 'except', 'filter').length) return null;
  const [wish] = wishes(text, from, to, 'stay', 'show').filter(({ bits }) => !saysNo(bits) && !(bits & PARTICIPLE));
  return wish ?? null;
}
const BUT = /^(?:ama|fakat|ancak)$/;
/** "Ankara kalsın" asks for no other rows to be there; "tutar kalsın" asks for nothing at all. */
const isFilter = (part) => part.id.startsWith('filter:');
const takesRows = ({ id }) => /^(?:drop|blank:drop|repeats:(?!keep)|remove)/.test(id);
const hidesCells = ({ id }) => /^(?:mask|hide|mode)/.test(id);

/** Where orders are given: "sil", "sırala", "olmasın". */
const ordersIn = (text, from, to) =>
  text.marks.filter(
    (mark) =>
      mark.from >= from &&
      mark.to <= to &&
      !mark.partial &&
      ((VERBS.has(mark.key) &&
        mark.bits & (ORDER | LINK) &&
        !(mark.bits & VERBAL_NOUN && !(mark.bits & NEGATIVE)) &&
        !text.tokens[mark.from].word.startsWith('sayi')) ||
        FINAL[mark.key]) &&
      !isContent(text, mark),
  );

/** The best way to cut a text into several commands, or null. */
function readSeveral(text, context, source, today) {
  const cuts = joints(text);
  if (!cuts.length || cuts.length > SPLITS) return null;
  const memo = new Map();
  const bestOf = (from, to) => {
    const key = `${from}/${to}`;
    if (!memo.has(key)) {
      const inner = cuts.filter(({ end, start }) => start > from && end < to);
      const pair = inner.map(({ end, start }) => spared(from, end, start, to) ?? spared(start, to, from, end)).find(Boolean);
      if (pair || inner.some(({ end, start }) => ordersIn(text, from, end).length && ordersIn(text, start, to).length)) {
        memo.set(key, pair ?? null);
        return memo.get(key);
      }
      if (staysAsIs(from, to)) {
        memo.set(key, { id: 'as-is', kind: 'change', score: 0.95, patch: (options) => options });
        return memo.get(key);
      }
      const [first] = readOne(text, from, to, context, source, today, { rivals: false }).filter(
        ({ kind, score }) => kind !== 'answer' && score >= 0.62,
      );
      memo.set(key, first?.id.startsWith('filter:') && belongsToNext(from, to) ? null : (first ?? borrowed(from, to)));
    }
    return memo.get(key);
  };
  const { length } = text.tokens;
  /**
   * "Ankara siparişlerini sil ama ödenmeyenler kalsın": what stays is an exception to what leaves, no order to keep
   * nothing else. It is read as "ödenmeyenler hariç Ankara siparişlerini sil", where one condition says what stays.
   */
  function spared(from, to, takesFrom, takesTo) {
    const wish = sparing(text, from, to);
    if (!wish || !wishes(text, takesFrom, takesTo, 'remove', 'unwanted', 'hide', 'clean').length) return null;
    if (readConditions(cut(text, from, to), source, { today }).length !== 1 || !takesRows(bestOf(takesFrom, takesTo) ?? { id: '' })) return null;
    const own = text.tokens.filter((_, at) => at >= from && at < to && !(at >= wish.from && at < wish.to));
    const tokens = [...own, ...tokenize('hariç'), ...text.tokens.slice(takesFrom, takesTo)];
    const part = readText(tokens, false, text.table, today);
    if (readConditions(cut(part, 0, tokens.length), source, { today }).parts) return null;
    const [first] = readOne(part, 0, tokens.length, context, source, today, { rivals: false });
    return first?.id.startsWith('drop:') && first.score >= 0.75 ? first : null;
  }
  /** "Tutar kalsın" beside another order: nothing happens to that column. */
  function staysAsIs(from, to) {
    const wish = sparing(text, from, to);
    if (wish?.key !== 'stay' || (from === 0 && to === length)) return false;
    const { columns, categories, values, amounts, times, table } = cut(text, from, to);
    const named = columns.filter(({ quality }) => quality >= 0.7);
    return (
      named.length > 0 &&
      !categories.length &&
      !values.length &&
      !amounts.length &&
      !times.length &&
      named.every(({ column }) => !table.byId.get(column).flags) &&
      coverage(cut(text, from, to), [...columns, wish]) > 0.99
    );
  }
  /** Whether "… kalsın" would undo what another part of the sentence says, or take away what was only to be spared. */
  const clashes = (part, others, joint) => {
    if (!isFilter(part) || !sparing(text, part.from, part.to)) return false;
    const but = BUT.test(text.tokens[joint.end]?.word ?? '');
    const isKept = but || sparing(text, part.from, part.to).key === 'stay';
    return others.some((other) => (takesRows(other) && isKept) || (but && hidesCells(other)));
  };
  /** "Şehri İzmir ve durumu iptal olanları sil": rows named in front of a later order are not a wish to keep only them. */
  const belongsToNext = (from, to) => {
    if (ordersIn(text, from, to).length) return false;
    if (text.marks.some((mark) => KEEPING.has(mark.key) && !mark.partial && mark.from >= from && mark.to <= to)) return false;
    return TAKING.has(ordersIn(text, to, length)[0]?.key);
  };
  /** "boş satırları ve tekrar edenleri sil": the verb at the end also belongs to the first part. */
  const borrowed = (from, to) => {
    if (to === length || ordersIn(text, from, to).length) return null;
    const verb = ordersIn(text, to, length)[0];
    // "İsim ve telefon hariç hepsini maskele" spares them both.
    if (!verb || wishes(text, to, verb.from, 'except').length) return null;
    const tail = text.tokens.slice(verb.from, verb.to);
    const tokens = [...text.tokens.slice(from, to), ...tail];
    const part = readText(tokens, false, text.table, today);
    const [first] = readOne(part, 0, tokens.length, context, source, today, { rivals: false }).filter(
      ({ kind, score }) => kind === 'change' && score >= 0.75,
    );
    if (!first) return null;
    // "Ürünü telefon ve şehri dolu olanları sil" describes rows; it names no column to take away.
    const named = [...text.columns, ...text.marks.filter(({ key }) => key === 'column')].some((ref) => ref.to === to);
    if (first.id.startsWith('hide:') && !named) return null;
    // Which rows two descriptions name together is decided in one place, where both are read at once.
    if (first.id.startsWith('drop:')) {
      const next = cuts.find(({ start }) => start >= to);
      const [rest] = next ? readOne(text, next.start, verb.to, context, source, today, { rivals: false }) : [];
      if (rest?.id.startsWith('drop:')) return null;
    }
    return { ...first, score: first.score * 0.88 };
  };
  let best = null;
  const starts = [{ at: 0 }, ...cuts.map(({ start }) => ({ at: start }))];
  const ends = [...cuts.map(({ end }) => end), length];
  const plans = new Map([[0, { parts: [], sum: 0 }]]);
  for (let s = 0; s < starts.length; s++) {
    const plan = plans.get(s);
    if (!plan) continue;
    for (let e = s; e < ends.length; e++) {
      const isAll = s === 0 && e === ends.length - 1;
      if (ends[e] <= starts[s].at) continue;
      const found = bestOf(starts[s].at, ends[e]);
      if (!found || (isAll && !found.id.startsWith('drop:'))) continue;
      const part = { ...found, from: starts[s].at, to: ends[e] };
      const joint = s > 0 ? cuts[s - 1] : null;
      if (joint && (clashes(part, plan.parts, joint) || plan.parts.some((other) => clashes(other, [part], joint)))) continue;
      const next = { parts: [...plan.parts, part], sum: plan.sum + part.score };
      const isLast = e === ends.length - 1;
      const known = isLast ? best : plans.get(e + 1);
      const worth = ({ parts, sum }) => sum / parts.length - 0.02 * parts.length;
      if (known && worth(known) >= worth(next)) continue;
      if (isLast) best = next;
      else plans.set(e + 1, next);
    }
  }
  const patches = best?.parts.flatMap(({ patch }) => patch ?? []);
  return patches && keepsFilters(context.options, patches) ? best : null;
}

function compose(parts, text) {
  parts = parts.filter(({ id }, i) => id !== 'as-is' && parts.findIndex((other) => other.id === id) === i);
  const changes = parts.filter(({ kind }) => kind === 'change');
  const actions = parts.filter(({ kind }) => kind === 'action');
  // What is asked for after the changes follows them: "e-postaları maskele ve excel olarak indir".
  const ends = actions.length > 0 && parts.slice(-actions.length).every(({ kind }) => kind === 'action');
  const score = parts.reduce((sum, part) => sum + part.score, 0) / parts.length;
  const unread = parts.flatMap((part) => part.unread ?? []);
  const out = [];
  if (changes.length) {
    const renames = changes.flatMap((change) => change.changes ?? []);
    const notes = changes.length === 1 ? [changes[0].detail] : [];
    if (actions.length && !ends)
      notes.push(
        `Ayrı adım: ${joinTitles(
          actions.map(({ title }) => title),
          [],
        )}.`,
      );
    out.push({
      ...changes[0],
      id: changes.map(({ id }) => id).join(' + '),
      title: joinTitles(
        [...changes, ...(ends ? actions : [])].map(({ title }) => title),
        text.table.columns.map(({ name }) => name),
      ),
      detail: notes.filter(Boolean).join(' ') || undefined,
      patch: chain(changes.map(({ patch }) => patch)),
      score,
      ...(unread.length ? { unread: [...new Set(unread)] } : {}),
      ...(renames.length ? { changes: renames } : {}),
      ...(ends ? { then: actions.map(({ action }) => action) } : {}),
    });
  }
  return [...out, ...actions.map((action, i) => ({ ...action, score: score * (changes.length ? 0.8 : 1) - i * 0.03 }))];
}

/** Suggestions for what was typed, best first; none when it makes no sense. */
export function understand(text, context) {
  const source = String(text ?? '');
  // The end of a sentence may turn it around, so a text is read as a whole or not at all.
  if (source.length > LONGEST) return [];
  const tokens = tokenize(source);
  if (!tokens.some(weightOf) || !context.columns?.length) return [];
  const today = context.today ?? localDay();
  const open = !/[\s.?;,]$/.test(source);
  const table = indexTable(context);
  const known = readText(tokens, open, table, today);
  const whole = readOne(known, 0, tokens.length, context, source, today);
  const plan = readSeveral(known, context, source, today);
  if (!plan) return whole.slice(0, MOST).map(tidy);
  const several = compose(plan.parts, known);
  // One sentence is the simpler reading, unless it holds two orders.
  const orders = new Set(ordersIn(known, 0, tokens.length).map(({ from }) => from)).size;
  const [first] = whole;
  const ahead = !first || several[0].score > first.score - (orders > 1 ? 0.12 : -0.03);
  if (!ahead && orders < 2) return whole.slice(0, MOST).map(tidy);
  const lead = ahead ? Math.max(several[0].score, (first?.score ?? 0) + 0.01) : several[0].score;
  return rank(
    [
      ...several.map((item, i) => ({ ...item, score: Math.min(1, i ? item.score : lead) })),
      ...whole.map((item) => ({ ...item, score: ahead ? item.score * 0.9 : item.score })),
    ],
    MOST,
  ).map(tidy);
}

function tidy(item) {
  const out = { ...item, score: Math.round(Math.min(1, item.score) * 1000) / 1000 };
  if (out.detail === undefined) delete out.detail;
  return out;
}

/** Words that nothing in this table or in the vocabulary explains: they tell why there is no suggestion. */
export function unknownWords(text, context) {
  const source = String(text ?? '');
  if (source.length > LONGEST || !context.columns?.length) return [];
  const tokens = tokenize(source);
  const { marks, columns, values, times, amounts } = readText(tokens, false, indexTable(context), context.today ?? localDay());
  const known = [marks, columns, values, times, amounts].flat().filter((part) => !part.partial);
  const unknown = tokens.filter(
    (token, at) => token.kind === 'word' && weightOf(token) === 1 && !covers(known, { from: at, to: at + 1 }),
  );
  // The last word may still be on its way.
  return unknown.filter((token) => token !== tokens.at(-1) || /[\s.?;,]$/.test(source)).map(({ text: word }) => word);
}

/** Short commands that fit this table; each one is understood as intended. */
export function examples(context) {
  return proposeExamples(context, {
    open: presentFlags(context) & ~(context.options.allowed | context.options.personal),
    detectors: DETECTORS,
  })
    .filter(({ text, id }) => understand(text, context)[0]?.id.startsWith(id))
    .slice(0, 7)
    .map(({ text }) => text);
}
