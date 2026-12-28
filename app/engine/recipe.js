// A recipe is a set of rules: column names, masks, conditions and output choices. Saved once, it prepares next month's
// file in one step. It holds no rows, but a condition or a replacement may name a value, so personal ones are left out.
import { DETECTORS, detect, detectHeadings, remains } from './detect.js';
import { OPERATORS, moveCondition } from './filter.js';
import { FORMATS } from './formats/index.js';
import { ALIAS, FULL, PARTIAL, createMasker } from './mask.js';
import { defaultOptions } from './table.js';
import { TRANSFORMS, fold } from './text.js';

const RECIPE_KIND = 'nihandar-tarif';
/** Version 2 can hold conditions that delete rows; a recipe without one still opens in an older Nihandar. */
const VERSION = 2;
const MODES = [FULL, PARTIAL, ALIAS];
const LIMIT = 256 * 1024;

const clean = (label) => String(label ?? '').trim().normalize('NFC');
const same = (label) => fold(clean(label)).replace(/\s+/g, ' ');

const { heading: hide } = createMasker('');
/**
 * A heading may hold an example of what is asked for: "Telefonunuz (örn. 0532 …)". A recipe keeps its words, finds the
 * column by them and leaves the number out. Nothing is left of a heading that is nothing but personal data, or that
 * names somebody: without the name, "Ayşe Yılmaz Giriş" could be anybody's column.
 */
function discreet(labels, people) {
  const found = detectHeadings(labels.map((label) => String(label ?? '')), people);
  return labels.map((label, column) => {
    const { flags } = found[column];
    if (!flags) return label;
    return remains(label, flags).trim() ? hide(label, flags, FULL) : undefined;
  });
}
/** The headings that a recipe cannot name without naming somebody. */
export const unnamed = (original, people) => discreet(original, people).flatMap((label, column) => (label === undefined ? [column] : []));

const keysOf = (flags) => DETECTORS.filter(({ flag }) => flags & flag).map(({ key }) => key);
const flagsOf = (keys) => DETECTORS.reduce((flags, { flag, key }) => (keys.includes(key) ? flags | flag : flags), 0);

/** The conditions and replacements of a table that name a person's data, and all texts that a recipe would keep. */
export function namedIn(table) {
  const { options, context } = table;
  const isPersonal = (value, column) => detect(String(value), column == null ? 0 : (context?.get(column) ?? 0)) !== 0;
  const valuesOf = ({ all, column, value, values, to }) =>
    all ? all.flatMap(valuesOf) : [...(values ?? [value]), to].filter((item) => item != null && item !== '').map((item) => ({ column, value: item }));
  const rules = [
    ...options.filters.map((rule) => ({ rule, values: valuesOf(rule) })),
    ...options.replace.map((rule) => ({ rule, values: valuesOf({ column: rule.column, values: [rule.find, rule.to] }) })),
  ];
  const left = new Set(rules.filter(({ values }) => values.some(({ column, value }) => isPersonal(value, column))).map(({ rule }) => rule));
  return {
    personal: left,
    kept: rules.flatMap(({ rule, values }) => (left.has(rule) ? [] : values.map(({ value }) => String(value)))),
  };
}

/** Columns are written down by their original header, so a renamed column is still found next time. */
export function createRecipe({ table, original, name, output = {}, keepPersonal = false }) {
  const { options, edits } = table;
  if (!options.hasHeaders) throw new Error('Tarif için tablonun başlık satırı olmalı.');
  const left = keepPersonal ? new Set() : namedIn(table).personal;
  // A column that cannot be named is one the recipe has never seen: next time it stays out of the output, and is reported.
  const quiet = keepPersonal ? original : discreet(original, table.people);
  const names = quiet.map((own) => (own === undefined ? undefined : clean(own)));
  const label = (column) => names[column];
  const named = (columns) => columns.map(label).filter((own) => own !== undefined);
  const renames = {};
  const written = original.map((own, column) => edits.get(0)?.get(column) ?? own);
  const renamed = keepPersonal ? written : discreet(written, table.people);
  for (const column of edits.get(0)?.keys() ?? []) {
    const own = clean(renamed[column]);
    if (names[column] !== undefined && own && own !== names[column]) renames[names[column]] = own;
  }
  const transforms = {};
  for (const [column, steps] of options.transforms) if (steps.length && names[column] !== undefined) transforms[label(column)] = [...steps];
  const masks = {};
  for (const [column, mode] of options.masks) if (names[column] !== undefined) masks[label(column)] = mode;
  const uniqueBy = options.uniqueBy && named(options.uniqueBy);
  const filters = options.filters.filter((rule) => !left.has(rule)).map((filter) => moveCondition(filter, label)).filter(Boolean);
  return {
    kind: RECIPE_KIND,
    version: filters.some(({ op }) => op === 'not') ? VERSION : 1,
    name: clean(name).slice(0, 80) || 'Adsız tarif',
    known: names.filter((own) => own !== undefined),
    columns: named(options.columns),
    renames,
    masks,
    personal: keysOf(options.personal),
    mode: options.mode,
    allowed: keysOf(options.allowed),
    allowedColumns: named([...options.allowedColumns]),
    trim: options.trim,
    dropEmpty: options.dropEmpty,
    unique: options.unique,
    uniqueBy: uniqueBy?.length === options.uniqueBy?.length ? (uniqueBy ?? null) : null,
    filters,
    replace: options.replace
      .filter((rule) => !left.has(rule) && (rule.column == null || names[rule.column] !== undefined))
      .map((rule) => ({ ...rule, column: rule.column == null ? null : label(rule.column) })),
    transforms,
    sort: options.sort && names[options.sort.column] !== undefined ? { column: label(options.sort.column), descending: !!options.sort.descending } : null,
    output: { format: output.format ?? 'csv', delimiter: output.delimiter ?? ',', byteOrderMark: output.byteOrderMark !== false },
  };
}

function fail() {
  throw new Error('Bu dosya bir Nihandar tarifi değil ya da bozulmuş.');
}
const text = (value, max = 2000) => (typeof value === 'string' && value.length <= max ? value : fail());
const list = (value, read, max = 20000) => (Array.isArray(value) && value.length <= max ? value.map((item) => read(item)) : fail());
const entries = (value, read) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail();
  return Object.entries(value).map(([key, item]) => [text(key), read(item)]);
};
const one = (value, allowed) => (allowed.includes(value) ? value : fail());
const DETECTOR_KEYS = DETECTORS.map(({ key }) => key);

/**
 * Reads a recipe somebody else may have written; anything unexpected is refused. With `foreign`, what its author chose
 * to leave open is asked again: `reopened` tells that there was such a choice.
 */
export function readRecipe(input, { foreign = false } = {}) {
  let raw = input;
  if (typeof raw === 'string') {
    if (raw.length > LIMIT) fail();
    try {
      raw = JSON.parse(raw);
    } catch {
      fail();
    }
  }
  if (!raw || raw.kind !== RECIPE_KIND) fail();
  if (raw.version > VERSION) throw new Error('Bu tarif Nihandar’ın daha yeni bir sürümüyle hazırlanmış.');
  const operand = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : text(value));
  const condition = (item, depth = 0) => {
    if (item?.op === 'not') {
      const all = depth < 2 ? list(item.all, (own) => condition(own, depth + 1), 200) : fail();
      return all.length ? { op: 'not', all } : fail();
    }
    const filter = { column: text(item?.column), op: one(item?.op, Object.keys(OPERATORS)) };
    if (item.value !== undefined) filter.value = operand(item.value);
    if (item.values !== undefined) filter.values = list(item.values, operand);
    if (item.to !== undefined) filter.to = operand(item.to);
    return filter;
  };
  const known = list(raw.known, (item) => text(item));
  const recipe = {
    kind: RECIPE_KIND,
    version: raw.version === VERSION ? VERSION : 1,
    name: text(raw.name, 200).slice(0, 80),
    known,
    columns: list(raw.columns, (item) => text(item)),
    renames: Object.fromEntries(entries(raw.renames ?? {}, (item) => text(item))),
    masks: Object.fromEntries(entries(raw.masks ?? {}, (item) => one(item, MODES))),
    personal: list(raw.personal ?? [], (item) => one(item, DETECTOR_KEYS)),
    mode: one(raw.mode ?? FULL, MODES),
    allowed: list(raw.allowed ?? [], (item) => one(item, DETECTOR_KEYS)),
    allowedColumns: list(raw.allowedColumns ?? [], (item) => text(item)),
    trim: raw.trim === true,
    dropEmpty: raw.dropEmpty === true,
    unique: raw.unique === true,
    uniqueBy: raw.uniqueBy ? list(raw.uniqueBy, (item) => text(item)) : null,
    filters: list(raw.filters ?? [], (item) => condition(item), 200),
    replace: list(raw.replace ?? [], (item) => ({
      find: text(item?.find) || fail(),
      to: text(item?.to),
      column: item.column == null ? null : text(item.column),
      whole: item.whole === true,
      exactCase: item.exactCase === true,
    }), 200),
    transforms: Object.fromEntries(
      entries(raw.transforms ?? {}, (item) => list(item, (step) => one(step, Object.keys(TRANSFORMS)), 20)),
    ),
    sort: raw.sort ? { column: text(raw.sort.column), descending: raw.sort.descending === true } : null,
    output: {
      format: FORMATS.some(({ key }) => key === raw.output?.format) ? raw.output.format : 'csv',
      delimiter: one(raw.output?.delimiter ?? ',', [',', ';', '\t']),
      byteOrderMark: raw.output?.byteOrderMark !== false,
    },
  };
  if (!recipe.columns.length) fail();
  if (foreign && (recipe.allowed.length || recipe.allowedColumns.length))
    Object.assign(recipe, { allowed: [], allowedColumns: [], reopened: true });
  return recipe;
}

/**
 * Fits a recipe to a table. Columns the recipe has never seen stay out of the output
 * and are reported in `extra`, because nobody has decided yet whether they may be shared.
 * Rules about the rows that lost a column are left out as a whole and reported in `skipped`, with column names in them.
 * A column whose heading was changed by hand is found by its new name as well.
 */
export function applyRecipe(table, recipe, original) {
  if (!table.options.hasHeaders) throw new Error('Tarif için tablonun başlık satırı olmalı.');
  const places = new Map();
  const written = original.map((label, column) => table.edits.get(0)?.get(column) ?? label);
  const quiet = discreet(original, table.people).map((label) => label ?? '');
  for (const names of [original, written, quiet])
    names.forEach((label, column) => {
      const key = same(label);
      if (key && !places.has(key)) places.set(key, column);
    });
  const skipped = [];
  const missing = new Set();
  const find = (label) => {
    const column = places.get(same(label));
    if (column === undefined) missing.add(label);
    return column;
  };
  const all = (labels) => labels.map(find).filter((column) => column !== undefined);
  // Rows that somebody has taken out belong to this file and to no recipe: they stay out.
  const { key, readings, removed } = table.options;
  const options = { ...defaultOptions(table.width, true), key, readings, removed };
  options.columns = [...new Set(all(recipe.columns))];
  if (!options.columns.length) throw new Error('Bu tarifteki sütunların hiçbiri açık dosyada yok.');
  for (const [label, mode] of Object.entries(recipe.masks)) {
    const column = find(label);
    if (column !== undefined) options.masks.set(column, mode);
  }
  for (const [label, steps] of Object.entries(recipe.transforms)) {
    const column = find(label);
    if (column !== undefined) options.transforms.set(column, steps);
  }
  options.personal = flagsOf(recipe.personal);
  options.mode = recipe.mode;
  options.allowed = flagsOf(recipe.allowed) & ~options.personal;
  options.allowedColumns = new Set(all(recipe.allowedColumns));
  Object.assign(options, { trim: recipe.trim, dropEmpty: recipe.dropEmpty, unique: recipe.unique });
  if (recipe.uniqueBy) {
    const columns = all(recipe.uniqueBy);
    if (columns.length === recipe.uniqueBy.length) options.uniqueBy = columns;
    else skipped.push({ uniqueBy: recipe.uniqueBy });
  }
  for (const filter of recipe.filters) {
    const moved = moveCondition(filter, find);
    if (moved) options.filters.push(moved);
    else skipped.push({ filter });
  }
  for (const rule of recipe.replace) {
    const column = rule.column === null ? null : find(rule.column);
    if (column !== undefined) options.replace.push({ ...rule, column });
    else skipped.push({ replace: rule });
  }
  if (recipe.sort) {
    const column = find(recipe.sort.column);
    if (column !== undefined) options.sort = { column, descending: recipe.sort.descending };
    else skipped.push({ sort: recipe.sort });
  }
  const known = new Set(recipe.known.map(same));
  const isKnown = (label, column) => known.has(same(label)) || (quiet[column] && known.has(same(quiet[column]))) || (known.has(same(written[column])) && places.get(same(written[column])) === column);
  const extra = original.flatMap((label, column) => (isKnown(label, column) ? [] : [column]));
  const changes = Object.entries(recipe.renames).flatMap(([from, to]) => {
    const column = find(from);
    return column === undefined ? [] : [{ id: 0, column, value: to }];
  });
  return { options, changes, missing: [...missing], skipped, extra, output: recipe.output };
}
