// How values are written: find and replace, letter case, number and date formats, the header row.
import { TRANSFORMS, fold } from '../../engine/text.js';
import { rawText } from './clause.js';
import { addReplacement, dropTransforms, setOptions, transformColumns } from './edits.js';
import { asksForCodes, columnGroups, idsOf, isPlace, nameFor, offer, typeFor } from './suggest.js';
import { capitalize, columnsWith } from './titles.js';
import { ABLATIVE, ACCUSATIVE, NEGATIVE, PLURAL, formatNumber, saysNo } from './turkish.js';

const MARKS = { virgul: ',', nokta: '.', tire: '-', bosluk: ' ', 'alt tire': '_', yildiz: '*' };

export function readShape(clause, context, source) {
  const { options } = context;
  const { table } = clause;
  const out = [];
  const push = (suggestion) => {
    const made = offer(clause, { kind: 'change', icon: 'edit', ...suggestion });
    if (made) out.push(made);
    return made;
  };
  // "Tarihleri" speaks of all date columns when no single one is named.
  const every = clause.columns.find((ref) => ref.bits & PLURAL && ref.others.length && clause.at(ref.from, 'dates'));
  const groups = every && clause.columns.length === 1 ? [] : columnGroups(clause);
  const ids = [...new Set(groups.flatMap(idsOf))];
  const refs = groups.flatMap((group) => [...group.refs, group.noun]);
  const names = (list) => list.map((id) => nameFor(clause, id));

  readTransforms();
  readReplacement();
  readHeader();
  return out;

  function readTransforms() {
    const words = [
      'make',
      'change',
      'as',
      'format',
      'give',
      'all',
      'cell',
      'column',
      'table',
      'text',
      'only',
      'stay',
      'show',
      'be',
      'instead',
    ];
    const dates = clause.get('dates');
    const numbers = clause.get('numbers');
    const verb = clause.get('make', 'change', 'format', 'as', 'show', 'give');
    const off = clause.get('format') && clause.get('remove', 'reset', 'restore', 'cancel');
    if (off && ids.length) {
      push({
        id: `shape:off:${ids}`,
        title: `${columnsWith(names(ids), 'gen')} biçimini dosyadaki hâline döndür`,
        icon: 'undo',
        patch: dropTransforms(ids),
        base: 0.92,
        used: [...refs, ...clause.all('format'), off, dates, numbers],
      });
      return;
    }
    if (off && options.transforms.size)
      push({
        id: 'shape:off',
        title: 'Biçim değişikliklerini kaldır',
        icon: 'undo',
        patch: dropTransforms(null),
        base: 0.85,
        used: [...clause.all('format'), off, clause.get('all')],
      });

    const caseMark =
      clause.get('titleCase') ??
      clause.get('upper') ??
      clause.get('lower') ??
      clause.get('enlarge') ??
      clause.get('shrink');
    if (caseMark) {
      const header = clause.get('header');
      const step = { titleCase: 'title', upper: 'upper', enlarge: 'upper', lower: 'lower', shrink: 'lower' }[
        caseMark.key
      ];
      const said = { title: 'baş harflerini büyük yap', upper: 'büyük harfe çevir', lower: 'küçük harfe çevir' }[step];
      if (header && !header.partial && !ids.length) {
        if (!options.hasHeaders) return;
        push({
          id: `header:${step}`,
          title: `Sütun ${step === 'title' ? 'adlarının' : 'adlarını'} ${said}`,
          patch: setOptions({}),
          changes: context.columns
            .map(({ column, name }) => ({ id: 0, column, value: TRANSFORMS[step].apply(name) }))
            .filter(({ column, value }) => value !== context.columns[column]?.name),
          base: 0.95,
          used: [header, caseMark, ...clause.all(...words)],
        });
        return;
      }
      apply(
        step,
        (form) => `${columnsWith(form, step === 'title' ? 'gen' : 'acc')} ${said}`,
        ({ kind }) => kind === 'text',
        caseMark,
        {
          all: `Bütün metin sütunlarını ${said}`.replace('sütunlarını baş', 'sütunlarının baş'),
          base: caseMark.partial ? 0.6 : 0.96,
        },
      );
    }
    const digits = clause.get('digits');
    if (digits)
      apply('digits', (form) => `${columnsWith(form, 'loc')} yalnızca rakamları bırak`, null, digits, {
        base: digits.partial ? 0.6 : 0.95,
      });
    const inner = clause.get('innerSpaces') ?? (ids.length && !clause.get('instead') ? clause.get('spaces') : null);
    if (inner)
      apply(
        'spaces',
        (form) => `${columnsWith(form, 'loc')}ki fazla boşlukları temizle`,
        ({ kind }) => kind === 'text',
        inner,
        {
          all: 'Metin sütunlarındaki fazla boşlukları temizle',
          base: clause.get('remove') && !clause.get('innerSpaces') ? 0.85 : 0.95,
          icon: 'check',
          also: clause.all('clean', 'remove', 'spaces'),
        },
      );

    const sample =
      clause.quotes[0]?.value ??
      clause.tokens.slice(clause.from, clause.to).find(({ kind }) => kind === 'number' || kind === 'date')?.text ??
      '';
    const isDates = dates || ids.some((id) => typeFor(clause, id).kind === 'date');
    const isNumbers = numbers || ids.some((id) => typeFor(clause, id).kind === 'number');
    const like = sample && { from: clause.tokens.findIndex(({ text }, at) => at >= clause.from && text === sample) };
    if (like) like.to = like.from + 1;
    const year = clause.get('yearFirst') ?? (isDates && /^\d{4}-\d{1,2}-\d{1,2}$/.test(sample) ? like : null);
    const day =
      clause.get('dayFirst') ??
      (isDates && !year
        ? (clause.get('turkishWay') ?? (/^\d{1,2}\.\d{1,2}\.\d{4}$/.test(sample) ? like : null))
        : null);
    const wantsDate =
      (year || (day && (isDates || !numbers))) &&
      (verb || clause.get('yearFirst', 'dayFirst')) &&
      !clause.get('greater', 'less', 'earlier', 'later');
    if (wantsDate) {
      const example = year ? '2025-11-03' : '03.11.2025';
      apply(
        year ? 'date-iso' : 'date-tr',
        (form) => `${columnsWith(form)} ${example} biçimine çevir`,
        ({ kind }) => kind === 'date',
        year ?? day,
        { all: `Tarihleri ${example} biçimine çevir`, base: 0.95, also: [dates, clause.get('turkishWay')] },
      );
      return;
    }
    const plain =
      clause.get('decimalPoint') ??
      clause.get('plainWay') ??
      (isNumbers && /^\d+\.\d{1,2}$/.test(sample) ? like : null);
    const turkish =
      clause.get('thousands') ??
      clause.get('decimalComma') ??
      (isNumbers
        ? (clause.get('turkishWay') ??
          (numbers && clause.get('dayFirst')) ??
          (/^(?:\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+,\d+)$/.test(sample) ? like : null))
        : null);
    const removed = clause.get('thousands') && clause.get('remove', 'unwanted');
    if (
      (plain || turkish) &&
      (verb || numbers || removed || clause.get('thousands', 'decimalPoint', 'decimalComma', 'add'))
    ) {
      const flat = removed || (plain && !clause.get('thousands'));
      const example = flat ? '1234.56' : '1.234,56';
      apply(
        flat ? 'number-plain' : 'number-tr',
        (form) => `${columnsWith(form)} ${example} biçiminde yaz`,
        ({ kind }) => kind === 'number',
        plain ?? turkish,
        {
          all: `Sayıları ${example} biçiminde yaz`,
          base: 0.95,
          also: [numbers, plain, turkish, removed, clause.get('add')],
        },
      );
    }

    function apply(step, title, fits, mark, { all, base, icon = 'edit', also = [] }) {
      const used = [mark, ...also, ...clause.all(...words), ...clause.categories];
      if (ids.length) {
        push({
          id: `shape:${step}:${ids}`,
          title: title(names(ids)),
          icon,
          patch: transformColumns(ids, step),
          base,
          whole: true,
          used: [...used, ...refs],
        });
        return;
      }
      const targets = table.columns.filter(({ hidden, type }) => !hidden && (!fits || fits(type)));
      if (!targets.length) return;
      if (all && targets.length > 1)
        push({
          id: `shape:${step}:all`,
          title: all,
          detail: targets.length < 5 ? `Sütunlar: ${targets.map(({ name }) => name).join(', ')}` : undefined,
          icon,
          patch: transformColumns(
            targets.map(({ id }) => id),
            step,
          ),
          base: base - 0.08,
          whole: true,
          used,
        });
      for (const [i, { id, name }] of targets.slice(0, 3).entries())
        push({
          id: `shape:${step}:${id}`,
          title: title([name]),
          icon,
          patch: transformColumns([id], step),
          base: base - (all && targets.length > 1 ? 0.25 : 0.12) - i * 0.04,
          whole: true,
          used,
        });
    }
  }

  function readReplacement() {
    const { tokens } = clause;
    const instead = clause.get('instead');
    const verbs = clause.all('make', 'change', 'swapText').filter((mark) => !mark.partial);
    const text = clause.get('text');
    const removal = clause.get('remove');
    // "sipariş nodaki S- ifadesini", "sipariş nodan S- kısmını"
    const place = groups.find((group) => isPlace(group)) ?? (removal && groups.find(({ bits }) => bits & ABLATIVE));
    // "“Satış Fiyatı” sütununu ..." names a column, the text to replace comes later.
    const quote = clause.quotes.find(({ from, to }) => !(isHeading(from, to) && clause.at(to, 'column')));
    if (
      options.replace.length &&
      clause.get('swapText', 'change') &&
      clause.get('remove', 'cancel', 'restore') &&
      clause.weight <= 3
    )
      push({
        id: 'replace:off',
        title: 'Metin değişikliklerini kaldır',
        icon: 'undo',
        patch: setOptions({ replace: [] }),
        base: 0.8,
        used: clause.all('swapText', 'change', 'remove', 'cancel', 'restore', 'text', 'all'),
      });

    if (asksForCodes(clause)) return;
    // "Ankara yerine Başkent yazma": the denied verb must not become a part of the new text.
    if (clause.each('make', 'change', 'swapText').some(({ bits }) => saysNo(bits))) return;
    if (readNewState()) return;
    if (instead) {
      const from = place && place.to <= instead.from ? place.to : clause.from;
      const verb = verbs.filter((mark) => mark.from > instead.to).at(-1);
      const to = verb ? verb.from : clause.to;
      let end = instead.from;
      if (clause.endingAt(end, 'text') && end - 1 > from) end = clause.endingAt(end, 'text').from;
      if (end > from && to > instead.to)
        replacing(
          partText(from, end),
          partText(instead.to, to),
          [{ from, to: end }, instead, { from: instead.to, to }, verb, clause.get('text')],
          isHeading(from, end) ? 0.7 : 0.96,
        );
      return;
    }
    // "'Google' geçenleri 'GOOGLE' yap", "Google'ı Bing yap", "Google'ları Bing ile değiştir"
    const verb = verbs.filter((mark) => mark.from > clause.from + 1).at(-1);
    const named =
      quote ??
      clause.values.find((ref) => !ref.partial && (ref.bits & ACCUSATIVE || clause.at(ref.to, 'contains', 'text')));
    if (verb && named && named.to < verb.from && !(verb.bits & NEGATIVE)) {
      let next = named.to;
      const used = [named];
      for (;;) {
        const word = clause.at(next, 'contains', 'text', 'be', 'row', 'cell');
        const place = !word && /^yer(?:i|ler[iea]?)$/.test(clause.tokens[next].word) && { from: next, to: next + 1 };
        const filler = word ?? (place || null);
        if (!filler || filler.to >= verb.from) break;
        used.push(filler);
        next = filler.to;
      }
      let end = verb.from;
      if (clause.tokens[end - 1].word === 'ile' || clause.endingAt(end, 'as')) end--;
      const known = clause.marks.some(
        (mark) =>
          !mark.partial &&
          mark.from >= next &&
          mark.to <= end &&
          clause.tokens[next].kind !== 'quote' &&
          ['upper', 'lower', 'titleCase', 'maskNoun', 'alias', 'digits', 'toStart', 'toEnd', 'unmasked'].includes(
            mark.key,
          ),
      );
      if (end > next && !known)
        replacing(
          named.value,
          partText(next, end),
          [
            ...used,
            { from: next, to: end },
            verb,
            clause.tokens[end].word === 'ile' ? { from: end, to: end + 1 } : null,
            clause.at(end, 'as'),
          ],
          isHeading(named.from, named.to) ? 0.7 : 0.95,
        );
      return;
    }
    if (removal && !(removal.bits & NEGATIVE) && (text || quote || (place && sign(place.to)))) {
      const start = place && place.to <= removal.from ? place.to : clause.from;
      const stop = text && text.from > start ? text.from : removal.from;
      if (quote || stop > start) {
        const found = quote?.value ?? partText(start, stop);
        const items = quote ? [quote] : [{ from: start, to: stop }];
        if (clause.get('contains') || clause.get('row') || (!place && /d[ae]ki /.test(found))) return;
        replacing(found, '', [...items, text, removal], 0.9);
      }
    }

    /** "Kargoda olanların durumunu Yolda yap": other text for the rows that hold a value of the same column. */
    function readNewState() {
      const verb = verbs.at(-1);
      const group = verb && groups.filter(({ to, refs }) => to < verb.from && refs.length === 1).at(-1);
      if (!group || verb.key === 'swapText' || verb.bits & NEGATIVE) return false;
      const ahead = clause.values.filter(({ to, partial }) => to <= group.from && !partial);
      const [{ value, part, columns } = {}] = ahead;
      const [column] = idsOf(group);
      if (ahead.length !== 1 || part || !columns.includes(column)) return false;
      const typed = rawText(clause, source, group.to, verb.from);
      const known = clause.table.byId.get(column).values?.find((own) => fold(String(own)) === fold(typed));
      push({
        id: `replace:${column}:${value}:${typed}:whole`,
        title: `${columnsWith(names([column]), 'loc')} “${value}” yerine “${known ?? typed}” yaz`,
        detail: `Yalnızca tamamı “${value}” olan hücrelerde.`,
        patch: addReplacement({ find: value, to: String(known ?? typed), column, whole: true }),
        base: 0.95,
        whole: true,
        used: [...ahead, ...group.refs, group.noun, { from: group.to, to: verb.from }, verb, ...clause.all('be', 'row')],
      });
      return true;
    }
    /** "Kaynak yerine Kanal yaz" rather renames the column. */
    function isHeading(from, to) {
      return clause.columns.some((ref) => ref.from === from && ref.to === to && ref.quality >= 0.9);
    }
    function sign(at) {
      return MARKS[tokens[at]?.word.replace(/l[ae]r[iu]?$|[iu]$/, '').replace(/bosluk?g?$/, 'bosluk')] !== undefined;
    }
    function partText(from, to) {
      if (from === to - 1 && tokens[from].kind === 'word') {
        const word = tokens[from].word.replace(/l[ae]r[iu]?$|[iu]$/, '').replace(/^boslug$/, 'bosluk');
        if (MARKS[word]) return MARKS[word];
      }
      const value = clause.values.find((ref) => ref.from === from && ref.to === to && !ref.partial && !ref.part);
      return value &&
        !(value.bits & ABLATIVE && tokens[to - 1].tail) &&
        tokens[from].text !== value.value &&
        value.bits & ACCUSATIVE
        ? value.value
        : rawText(clause, source, from, to);
    }
    function replacing(find, to, used, base) {
      if (!find || find.length > 200 || to.length > 200) return;
      const column = place ? idsOf(place)[0] : null;
      const where = place ? `${columnsWith(names([column]), 'loc')} ` : '';
      const show = (value) => (value === ' ' ? 'boşluk' : `“${value.length > 40 ? value.slice(0, 39) + '…' : value}”`);
      const start = place ? `${columnsWith(names([column]), 'loc')}ki ` : '';
      const gone = find === ' ' ? `${place ? 'b' : 'B'}oşlukları sil` : `${show(find)} metnini sil`;
      const title = to === '' ? start + gone : capitalize(`${where}${show(find)} yerine ${show(to)} yaz`);
      const own = [
        ...used,
        ...(place ? [...place.refs, place.noun] : []),
        ...clause.all('make', 'all', 'cell', 'swapText', 'text'),
      ];
      push({
        id: `replace:${column ?? 'all'}:${find}:${to}`,
        title,
        patch: addReplacement({ find, to, column }),
        base,
        used: own,
      });
      const wider = clause.table.columns.some(
        ({ id, values = [] }) =>
          (column === null || id === column) && values.some((value) => value !== find && String(value).includes(find)),
      );
      const whole = clause.table.columns.some(({ values = [] }) => values.includes(find));
      if (wider && whole)
        push({
          id: `replace:${column ?? 'all'}:${find}:${to}:whole`,
          title,
          detail: `Yalnızca tamamı ${show(find)} olan hücrelerde.`,
          patch: addReplacement({ find, to, column, whole: true }),
          base: base * 0.8,
          used: own,
        });
    }
  }

  function readHeader() {
    const mark = clause.get('header');
    const first = clause.tokens.findIndex(({ word }, at) => at >= clause.from && at < clause.to && word === 'ilk');
    const edge = first >= 0 && clause.at(first + 1, 'row');
    if (!mark || clause.columns.some(({ quality }) => quality > 0.7) || clause.get('titleCase')) return;
    const no = clause.get('differs', 'absent', 'remove', 'unwanted');
    const isRow = ({ value, percent, money }) => Number.isInteger(value) && value > 0 && !percent && !money;
    const number = clause.get('row') && clause.amounts.find(isRow);
    if (!no && (number || (edge && options.hasHeaders)) ) return void readHeadingRow(mark, number, edge && { from: first, to: first + 1 });
    if (!edge && !no && !clause.get('present', 'make')) return;
    const used = [
      mark,
      no,
      edge,
      edge && { from: first, to: first + 1 },
      ...clause.all('make', 'be', 'row', 'as', 'change', 'present'),
    ];
    if (no)
      push({
        id: 'header:off',
        title: 'İlk satırı veri say',
        detail: 'Tablonun başlık satırı yok kabul edilir.',
        icon: 'rows',
        patch: setOptions({ hasHeaders: false }),
        base: 0.88,
        used,
      });
    else
      push({
        id: 'header:on',
        title: 'İlk satırı başlık yap',
        icon: 'rows',
        patch: setOptions({ hasHeaders: true }),
        base: 0.9,
        used,
      });
  }
  /** "3. satırı başlık yap": the headings stand further down, and the file is read again from there on. */
  function readHeadingRow(mark, number, first) {
    const above = number ? number.value - 1 + Number(options.hasHeaders) : 1;
    push({
      kind: 'action',
      id: `header:at:${number?.value ?? 'first'}`,
      title: `${number ? `${formatNumber(number.value)}.` : 'İlk'} satırı başlık yap`,
      detail: `Üstündeki ${above > 1 ? `${formatNumber(above)} satır` : 'satır'} tabloya alınmaz.`,
      icon: 'head',
      action: { name: 'heading', row: number?.value },
      base: 0.95,
      used: [mark, number, first, clause.get('row'), ...clause.all('make', 'be', 'row', 'as', 'change', 'present')],
    });
  }
}
