// Everything that is not a change of the table: files, export, search, navigation, appearance.
import { NAME } from '../../engine/detect.js';
import { fold } from '../../engine/text.js';
import { rawText } from './clause.js';
import { addFilters } from './edits.js';
import { weightOf } from './lexicon.js';
import { findPerson } from './names.js';
import { asksAboutRepeats, columnGroups, idsOf, isObject, isShown, nameFor, offer } from './suggest.js';
import { formatNumber } from './turkish.js';
import { capitalize, columnsWith, describe, quote } from './titles.js';

const SIMPLE = [
  { key: 'undo', title: 'Son işlemi geri al', icon: 'undo' },
  { key: 'redo', title: 'Geri alınanı yinele', icon: 'redo' },
  { key: 'openFile', name: 'open', title: 'Dosya aç', icon: 'file', base: 0.86, also: ['open', 'table'] },
  { key: 'merge', title: 'Dosyaları birleştir', icon: 'merge', also: ['table', 'add'] },
  { key: 'paste', title: 'Panodaki tabloyu yapıştır', icon: 'paste', also: ['table'] },
  { key: 'copy', title: 'Tabloyu kopyala', icon: 'copy', also: ['table', 'all', 'export'] },
  {
    key: 'audit',
    title: 'Veri kontrolünü aç',
    icon: 'audit',
    also: ['table', 'show', 'sensitive', 'open', 'all', 'dates', 'which'],
  },
  { key: 'layout', name: 'columns', title: 'Sütunları düzenle', icon: 'columns', also: ['column', 'open', 'show'] },
  { key: 'help', title: 'Kılavuzu aç', icon: 'help', also: ['open', 'show'] },
  {
    key: 'reset',
    title: 'Tabloyu ilk hâline döndür',
    detail: 'Bütün değişiklikler geri alınır.',
    icon: 'undo',
    also: ['all', 'table', 'restore', 'change'],
    base: 0.9,
  },
  {
    key: 'fingerprint',
    title: 'Mühür belgesini oluştur',
    icon: 'seal',
    base: 0.8,
    also: ['give', 'show', 'export', 'open'],
  },
  { key: 'history', title: 'Geçmişi aç', icon: 'rows', also: ['open', 'show'] },
];

/** Formats people ask for by a name the table cannot be saved in, and what serves them instead. */
const STAND_INS = {
  pdf: ['html', 'PDF için bu dosyayı tarayıcıdan yazdırın.'],
  ods: ['xlsx', 'LibreOffice bu dosyayı doğrudan açar.'],
  tsv: ['csv', undefined, '\t'],
  txt: ['csv', 'Sütunlar sekmeyle ayrılır.', '\t'],
};
const DELIMITERS = { semicolon: [';', 'Noktalı virgüllü'], tab: ['\t', 'Sekmeyle ayrılmış'], comma: [',', 'Virgüllü'] };

export function readActions(clause, context, source) {
  const { options } = context;
  const out = [];
  const push = (suggestion) => {
    const made = offer(clause, { kind: 'action', ...suggestion });
    if (made) out.push(made);
    return made;
  };
  const partialFit = (mark) => (mark.partial ? 0.85 : 1);
  const refused = (mark) =>
    clause.columns.some((ref) => ref.quality >= 0.7 && !(ref.from >= mark.from && ref.to <= mark.to));

  for (const { key, name = key, title, detail, icon, also = [], base = 0.93 } of SIMPLE) {
    const mark = clause.get(key);
    // "Hepsi" alone is not yet "hepsini geri al".
    if (key === 'reset' && mark?.partial && clause.get('all')) continue;
    // "Kaç kişi iptal etmiş" asks about the rows.
    if (key === 'undo' && clause.get('howMany')) continue;
    // "Aynı kişileri birleştir" is about the rows of this table.
    if (key === 'merge' && clause.get('repeats')) continue;
    if (!mark || (refused(mark) && key !== 'merge') || clause.conditions.some(({ bare }) => !bare)) continue;
    const idle = (key === 'undo' && !context.canUndo) || (key === 'redo' && !context.canRedo);
    push({
      id: key,
      title,
      detail: idle
        ? key === 'undo'
          ? 'Şu an geri alınacak bir işlem yok.'
          : 'Şu an yinelenecek bir işlem yok.'
        : detail,
      icon,
      action: { name },
      base: base * partialFit(mark) - (idle ? (mark.partial ? 0.2 : 0.05) : 0),
      used: [mark, ...also.flatMap((other) => clause.all(other))],
    });
  }
  readWipe();
  readRisk();
  readRepeats();
  readPrint();
  readExport();
  readTheme();
  readRecipes();
  if (!readGoToColumn()) readGoTo();
  readSearch();
  return out;

  /** "Hassas veri var mı", or a wish to hide what is not there. */
  function readRisk() {
    const mark = clause.get('sensitive');
    if (!mark || mark.partial) return;
    const none = !Object.values(context.categories ?? {}).some((count) => count > 0);
    const asks = clause.get('present', 'absent', 'howMany', 'which', 'query', 'show');
    if (!none && !asks) return;
    push({
      id: 'audit',
      title: 'Veri kontrolünü aç',
      detail: none ? 'Tabloda kişisel veri bulunmadı.' : undefined,
      icon: 'audit',
      action: { name: 'audit' },
      base: 0.85,
      used: [mark, asks, ...clause.all('mask', 'hide', 'remove', 'anonymize', 'all', 'query', 'cell', 'contains')],
    });
  }

  /** "Çift kayıt var mı": the check counts them, and offers to take them out. */
  function readRepeats() {
    const mark = asksAboutRepeats(clause);
    if (!mark || clause.columns.length || clause.conditions.length || findPerson(clause, NAME)) return;
    push({
      id: 'audit',
      title: 'Veri kontrolünü aç',
      detail: 'Tekrar eden satırların sayısı orada yazar.',
      icon: 'audit',
      action: { name: 'audit' },
      base: 0.88,
      used: ['repeats', 'howMany', 'which', 'tally', 'query', 'present', 'show', 'be', 'row', 'all'].flatMap((key) =>
        clause.all(key),
      ),
    });
  }

  function readPrint() {
    const mark = clause.get('print');
    if (!mark || mark.partial || !(context.formats ?? []).some(({ key }) => key === 'html')) return;
    exportAs('html', undefined, 'İnen dosyayı tarayıcıda açıp yazdırın.', 0.9, [
      mark,
      ...clause.all('table', 'all', 'give', 'make', 'export'),
    ]);
  }

  function readWipe() {
    const mark = clause.get('wipe');
    if (
      !mark ||
      mark.partial ||
      clause.columns.some(({ quality }) => quality > 0.7) ||
      clause.values.some((ref) => !ref.part)
    )
      return;
    const clear = clause
      .all('wipe')
      .some(({ from, to }) => /^(?:bellek|oturum|unut|iz|tablo|dosya)/.test(clause.tokens[from].word) && to > from);
    push({
      id: 'wipe',
      title: 'Tabloyu bellekten sil',
      detail: 'Kaydetmediğiniz değişiklikler kaybolur. Dosyanız yerinde kalır.',
      icon: 'trash',
      action: { name: 'wipe' },
      base: clear ? 0.8 : 0.62,
      used: clause.all('wipe', 'all', 'table', 'clean', 'remove'),
    });
  }

  function readExport() {
    const formats = context.formats ?? [];
    const has = (key) => formats.some((format) => format.key === key);
    const words = ['export', 'save', 'give', 'table', 'make', 'as', 'format', 'change', 'copy', 'openFile', 'all'];
    const verb = clause.get('export') ?? clause.get('save', 'give');
    const used = words.flatMap((key) => clause.all(key));
    const lock = clause.get('lock') ?? clause.get('password');
    const isLock = lock && !clause.get('theme') && !clause.columns.some(({ quality }) => quality > 0.7);
    if (isLock)
      push({
        id: 'vault',
        title: 'Parolayla kilitle',
        detail: 'Tablo yalnızca parolayı bilenlerin açabileceği tek bir dosya olur.',
        icon: 'lock',
        action: { name: 'vault' },
        base: (lock.key === 'lock' || verb || clause.get('make') ? 0.95 : 0.75) * partialFit(lock),
        used: [...clause.all('lock', 'password'), ...used],
      });

    const separator = ['semicolon', 'tab', 'comma'].map((key) => clause.get(key)).find((mark) => mark && !mark.partial);
    const marks = clause.marks.filter(({ key }) => key.startsWith('format:'));
    const seen = new Set();
    for (const mark of marks) {
      let format = mark.key.slice(7);
      let detail;
      let delimiter = separator && format === 'csv' ? DELIMITERS[separator.key][0] : undefined;
      if (!has(format)) [format, detail, delimiter] = STAND_INS[format] ?? [];
      if (!format || !has(format) || seen.has(format + delimiter)) continue;
      seen.add(format + delimiter);
      exportAs(format, delimiter, detail, verb && !verb.partial ? 0.96 : 0.86, [mark, separator, ...used]);
    }
    if (!marks.length && separator && verb)
      exportAs('csv', DELIMITERS[separator.key][0], undefined, 0.85, [separator, ...used]);
    const wants =
      clause.get('export') ?? (clause.get('save') && !clause.get('saveRecipe', 'recipe') ? clause.get('save') : null);
    if (!marks.length && !separator && wants && !clause.columns.length) {
      // Without a word about the format, the one that is chosen already comes first.
      const order = [...new Set([context.format, 'xlsx', 'csv', 'json'])].filter(has).slice(0, 3);
      for (const [i, key] of order.entries()) exportAs(key, undefined, undefined, 0.84 - i * 0.05, [wants, ...used]);
    }
  }
  function exportAs(format, delimiter, detail, base, used) {
    const { title } = context.formats.find(({ key }) => key === format);
    const lead = delimiter && Object.values(DELIMITERS).find(([sign]) => sign === delimiter)?.[1];
    push({
      id: `export:${format}${delimiter ? ':' + delimiter : ''}`,
      title: capitalize(`${lead ? `${lead} ` : ''}${title} olarak indir`),
      detail,
      icon: 'download',
      action: { name: 'export', format, ...(delimiter ? { delimiter } : {}) },
      base,
      used,
    });
  }

  function readTheme() {
    const noun = clause.get('theme');
    const tone = clause.get('dark', 'light');
    if (!noun && !(tone && clause.weight <= 1)) return;
    const used = clause.all('theme', 'dark', 'light', 'make', 'change', 'open', 'give', 'swap');
    const to = tone && !(tone.partial && noun) ? (tone.key === 'dark' ? 'dark' : 'light') : null;
    const base = noun && !noun.partial ? 0.95 : 0.6;
    if (to)
      push({
        id: `theme:${to}`,
        title: to === 'dark' ? 'Koyu görünüme geç' : 'Açık görünüme geç',
        icon: 'theme',
        action: { name: 'theme', to },
        base,
        used,
      });
    else {
      const next = context.theme === 'dark' ? 'light' : 'dark';
      push({
        id: 'theme',
        title: next === 'dark' ? 'Koyu görünüme geç' : 'Açık görünüme geç',
        icon: 'theme',
        action: { name: 'theme', to: next },
        base: base - 0.02,
        used,
      });
    }
  }

  function readRecipes() {
    const save = clause.get('saveRecipe');
    const noun = clause.get('recipe');
    const recipes = context.recipes ?? [];
    if (save && !save.partial) {
      const stop = clause.all('saveRecipe').reduce((to, mark) => Math.max(to, mark.to), 0);
      const start = clause.all('saveRecipe').reduce((from, mark) => Math.min(from, mark.from), clause.to);
      const said = clause.quotes[0];
      const skip = (at) => /^[:,-]$/.test(clause.tokens[at]?.word ?? '');
      const span =
        said ??
        (stop < clause.to
          ? { from: stop + Number(skip(stop)), to: clause.to }
          : start > clause.from
            ? { from: clause.from, to: start }
            : null);
      const name =
        !span || span.to <= span.from
          ? ''
          : said
            ? said.value
            : !clause.tokens.slice(span.from, span.to).some(weightOf)
              ? ''
              : rawText(clause, source, span.from, span.to).replace(/\s+(?:adıyla|adlı|ismiyle|diye|olarak)$/u, '');
      push({
        id: 'recipe:save',
        title: name ? `Adımları ${quote(name)} adıyla kaydet` : 'Adımları tarif olarak kaydet',
        icon: 'recipe',
        action: { name: 'saveRecipe', title: name },
        base: 0.95,
        used: [...clause.all('saveRecipe', 'recipe', 'save', 'as'), span],
      });
      return;
    }
    const typed = fold(source.slice(clause.tokens[clause.from].start, clause.tokens[clause.to - 1].end)).trim();
    for (const { id, name } of recipes) {
      const at = typed.indexOf(fold(name));
      if (at >= 0) {
        const begin = clause.tokens[clause.from].start + at;
        const covered = clause.tokens.flatMap((token, i) =>
          i >= clause.from && i < clause.to && token.start < begin + name.length && token.end > begin
            ? [{ from: i, to: i + 1 }]
            : [],
        );
        push(recipeItem(id, name, 0.95, [...covered, noun, ...clause.all('make', 'open', 'give'), applyWord()]));
      } else if (noun && clause.weight <= 2) push(recipeItem(id, name, 0.62, [noun, applyWord(), clause.get('show')]));
    }
  }
  function applyWord() {
    const at = clause.tokens.findIndex(
      ({ word }, i) => i >= clause.from && i < clause.to && /^(?:uygula|calistir)/.test(word),
    );
    return at < 0 ? null : { from: at, to: at + 1 };
  }
  function recipeItem(id, name, base, used) {
    return {
      id: `recipe:${id}`,
      title: `${quote(name)} tarifini uygula`,
      icon: 'recipe',
      action: { name: 'recipe', id },
      base,
      used,
    };
  }

  function readGoToColumn() {
    const go = clause.get('goTo');
    const [place, more] = go && !go.partial && !clause.get('row') ? columnGroups(clause) : [];
    if (!place || more || place.refs.length > 1) return null;
    const [column] = idsOf(place);
    if (!isShown(options, column)) return null;
    return push({
      id: `goto:column:${column}`,
      title: `${columnsWith([nameFor(clause, column)], 'dat')} git`,
      icon: 'right',
      action: { name: 'goto', column },
      base: 0.95,
      used: [...place.refs, place.noun, go],
    });
  }
  function readGoTo() {
    const verb = clause.get('goTo', 'show', 'search');
    const row = clause.get('row');
    const amount = clause.amounts.find((item) => Number.isInteger(item.value) && item.value > 0 && !item.percent);
    if (!amount || clause.amounts.length > 1 || clause.get('remove', 'hide', 'which', 'most', 'highest')) return;
    const go = clause.get('goTo');
    if (!row && !(go && !go.partial) && clause.weight > 1) return;
    if (/^(?:ilk|son)$/.test(clause.tokens[amount.from - 1]?.word)) return;
    const known = !context.rows || amount.value <= context.rows || options.filters.length || options.removed.size;
    if (!known && !row && !go) return;
    const target = known ? amount.value : context.rows;
    push({
      id: `goto:${target}`,
      title: `${formatNumber(target)}. satıra git`,
      detail: known ? undefined : `Tabloda ${formatNumber(target)} satır var.`,
      icon: 'down',
      action: { name: 'goto', row: target },
      base: row && (go || amount.ordinal) ? 0.95 : row || go ? 0.85 : 0.6,
      used: [amount, row, verb],
    });
  }

  function readSearch() {
    const verb = clause.get('search');
    const groups = columnGroups(clause).filter((group) => !isObject(group) || group.noun);
    const query = (span) => {
      const value = clause.values.find((ref) => ref.from === span.from && ref.to === span.to && !ref.partial);
      const quoted = clause.quotes.find((item) => item.from === span.from && item.to === span.to);
      return quoted?.value ?? value?.value ?? rawText(clause, source, span.from, span.to);
    };
    if (verb && !verb.partial && !clause.get('swapText')) {
      const place = groups.find((group) => group.to <= verb.from && group.from === clause.from);
      const from = place ? place.to : clause.from;
      const span =
        verb.from > from ? { from, to: verb.from } : verb.to < clause.to ? { from: verb.to, to: clause.to } : null;
      const inner = span && clause.at(span.from, 'inside');
      if (inner && inner.to < span.to) span.from = inner.to;
      if (span) {
        const text = query(span);
        const column = place ? idsOf(place)[0] : undefined;
        push({
          id: `search:${column ?? ''}:${text}`,
          title: `${place ? `${columnsWith([nameFor(clause, column)], 'loc')} ` : ''}${quote(text)} ara`,
          icon: 'search',
          action: { name: 'search', query: text, ...(column === undefined ? {} : { column }) },
          base: 0.93,
          used: [span, verb, inner, ...(place ? [...place.refs, place.noun] : [])],
        });
      } else
        push({
          id: 'search:',
          title: 'Tabloda ara',
          icon: 'search',
          action: { name: 'search', query: '' },
          base: 0.7,
          used: [verb],
        });
      return;
    }
    readCode();
    const whole = clause.values.filter((ref) => !ref.partial);
    if (whole.length === 1 && !clause.columns.some((ref) => ref.quality >= 0.7 && ref.to <= whole[0].from)) {
      const [ref] = whole;
      push({
        id: `search::${ref.value}`,
        title: `Tabloda ${quote(ref.value)} ara`,
        icon: 'search',
        action: { name: 'search', query: ref.value },
        base: 0.52,
        used: [ref, clause.get('show')],
      });
    }
  }

  /** Numbers, addresses and codes are not words to look up, but a cell may hold them. */
  function readCode() {
    const typed = source.trim();
    const isCode = typed.length > 2 && typed.length < 80 && /[\d@]|[^\p{L}\s]\p{L}/u.test(typed);
    if (!isCode || clause.from > 0 || clause.to < clause.tokens.length) return;
    const wanted = fold(typed);
    const digits = /^[\d\s()+-]{7,}$/.test(typed) && typed.replace(/\D/g, '');
    const fits = (value) => value.includes(wanted) || (digits && value.replace(/\D/g, '').includes(digits));
    const column = clause.table.columns.find(({ folded }) => folded.some(fits));
    if (!column) return;
    const cell = String(column.values[column.folded.findIndex(fits)]).trim();
    const query = fold(cell).includes(wanted) ? typed : cell;
    const op = fold(cell) === fold(query) ? 'in' : 'contains';
    push({
      id: `search::${query}`,
      title: `Tabloda ${quote(query)} ara`,
      icon: 'search',
      action: { name: 'search', query },
      base: 0.62,
      used: [clause],
    });
    push({
      id: `filter:${column.id}:${op}:${query}`,
      kind: 'change',
      title: `Yalnızca ${describe({ op, value: query }, column.name, column.type)} satırları göster`,
      icon: 'filter',
      patch: addFilters([{ column: column.id, op, values: [query] }]),
      base: 0.58,
      used: [clause],
    });
  }
}
