// Pure steps from one set of table options to the next. Nothing here changes what it is given.
import { columnsOf, compileFilters } from '../../engine/filter.js';

export const chain = (patches) => (options) => patches.reduce((state, patch) => patch(state), options);
const without = (map, keys) => new Map([...map].filter(([key]) => !keys.includes(key)));
const withAll = (map, keys, value) => {
  const next = new Map(map);
  for (const key of keys) next.set(key, value);
  return next;
};
const fewer = (set, items) => new Set([...set].filter((item) => !items.includes(item)));

/** Rules cover a category everywhere; columns that hold nothing else also get their own mask in the wanted mode. */
export const maskCategories = (flags, mode, dedicated) => (options) => {
  const alone = !(options.personal & ~flags);
  const wanted = mode ?? options.mode;
  const mixed = !alone && wanted !== options.mode;
  return {
    ...options,
    personal: options.personal | flags,
    mode: alone ? wanted : options.mode,
    allowed: options.allowed & ~flags,
    allowedColumns: fewer(options.allowedColumns, dedicated),
    masks: mixed ? withAll(options.masks, dedicated, wanted) : withoutOther(options.masks, dedicated, wanted),
  };
};
const withoutOther = (masks, columns, mode) =>
  new Map([...masks].map(([column, own]) => [column, columns.includes(column) ? mode : own]));

export const unmaskCategories = (flags, dedicated) => (options) => ({
  ...options,
  personal: options.personal & ~flags,
  masks: without(options.masks, dedicated),
});
export const allowCategories = (flags, dedicated) => (options) => ({
  ...options,
  personal: options.personal & ~flags,
  allowed: options.allowed | flags,
  masks: without(options.masks, dedicated),
});
export const maskColumns = (columns, mode) => (options) => ({
  ...options,
  masks: withAll(options.masks, columns, mode ?? options.mode),
  allowedColumns: fewer(options.allowedColumns, columns),
});
export const unmaskColumns = (columns) => (options) => ({ ...options, masks: without(options.masks, columns) });
export const allowColumns = (columns) => (options) => ({
  ...options,
  masks: without(options.masks, columns),
  allowedColumns: new Set([...options.allowedColumns, ...columns]),
});
export const unmaskAll = (options) => ({ ...options, masks: new Map(), personal: 0 });
/** One mode for everything that is masked already. */
export const remask = (mode) => (options) => ({
  ...options,
  mode,
  masks: withAll(options.masks, [...options.masks.keys()], mode),
});
export const withKey = (key) => (options) => ({ ...options, key });

export const hideColumns = (columns) => (options) => {
  const left = options.columns.filter((column) => !columns.includes(column));
  return left.length ? { ...options, columns: left } : options;
};
export const keepColumns = (columns) => (options) => {
  const shown = options.columns.filter((column) => columns.includes(column));
  return { ...options, columns: [...shown, ...columns.filter((column) => !shown.includes(column))] };
};
/** Columns come back next to the neighbour they had in the file. */
export const showColumns = (columns) => (options) => {
  const next = [...options.columns];
  for (const column of [...columns].sort((a, b) => a - b)) {
    if (next.includes(column)) continue;
    const before = next.filter((other) => other < column);
    const place = before.length ? next.indexOf(Math.max(...before)) + 1 : 0;
    next.splice(place, 0, column);
  }
  return { ...options, columns: next };
};
/** Moves columns as a block. `place` returns an index into the remaining columns. */
export const moveColumns = (columns, place) => (options) => {
  const shown = showColumns(columns)(options).columns;
  const rest = shown.filter((column) => !columns.includes(column));
  const at = Math.max(0, Math.min(rest.length, place(rest, shown)));
  return { ...options, columns: [...rest.slice(0, at), ...columns, ...rest.slice(at)] };
};
export const swapColumns = (a, b) => (options) => {
  const shown = showColumns([a, b])(options).columns;
  return { ...options, columns: shown.map((column) => (column === a ? b : column === b ? a : column)) };
};

const FAMILY = {
  gt: 'low',
  gte: 'low',
  lt: 'high',
  lte: 'high',
  between: 'range',
  in: 'in',
  empty: 'blank',
  filled: 'blank',
};
/** A new condition takes the place of an older one that asks the same question about the same column. */
export const addFilters = (filters) => (options) => {
  const families = new Set(filters.map(({ column, op }) => `${column}/${FAMILY[op] ?? ''}`));
  const clash = ({ column, op }) => {
    const family = FAMILY[op];
    if (!family) return false;
    if (families.has(`${column}/${family}`)) return true;
    if (family === 'range') return families.has(`${column}/low`) || families.has(`${column}/high`);
    return (family === 'low' || family === 'high') && families.has(`${column}/range`);
  };
  const known = new Set(options.filters.map((filter) => JSON.stringify(filter)));
  const fresh = filters.filter((filter) => filter.op !== 'not' || !known.has(JSON.stringify(filter)));
  return { ...options, filters: joinExcluded([...options.filters.filter((filter) => !clash(filter)), ...fresh]) };
};
/** "Not Google" and then "not Bing" is one condition with two values. */
function joinExcluded(filters) {
  const out = [];
  for (const filter of filters) {
    const same = filter.op === 'out' && out.findIndex(({ column, op }) => op === 'out' && column === filter.column);
    if (same === false || same === -1) out.push(filter);
    else
      out[same] = {
        column: filter.column,
        op: 'out',
        values: [...new Set([...valuesOf(out[same]), ...valuesOf(filter)])],
      };
  }
  return out;
}
export const valuesOf = ({ value, values }) => values ?? [value];
/** False when a later step would replace a condition of an earlier one. */
export function keepsFilters(options, patches) {
  const start = { ...options, filters: [] };
  const wanted = patches.flatMap((patch) => patch(start).filters);
  const { filters } = chain(patches)(start);
  return wanted.every((filter) =>
    filters.some(
      (own) =>
        own.column === filter.column &&
        own.op === filter.op &&
        valuesOf(filter).every((value) => valuesOf(own).includes(value)),
    ),
  );
}
export const dropFilters = (columns) => (options) => ({
  ...options,
  filters: columns ? options.filters.filter((filter) => !columnsOf(filter).some((column) => columns.includes(column))) : [],
});
/** False when the engine would refuse one of the conditions. */
export function isValid(filters, types) {
  try {
    compileFilters(filters, types);
    return true;
  } catch {
    return false;
  }
}

export const removeRows = (ids) => (options) => ({ ...options, removed: new Set([...options.removed, ...ids]) });
export const setOptions = (own) => (options) => ({ ...options, ...own });

const STEP_FAMILY = {
  upper: 'case',
  lower: 'case',
  title: 'case',
  'number-plain': 'number',
  'number-tr': 'number',
  'date-iso': 'date',
  'date-tr': 'date',
};
export const transformColumns = (columns, step) => (options) => {
  const transforms = new Map(options.transforms);
  const family = STEP_FAMILY[step];
  for (const column of columns) {
    const others = (transforms.get(column) ?? []).filter(
      (own) => own !== step && !(family && STEP_FAMILY[own] === family),
    );
    transforms.set(column, [...others, step]);
  }
  return { ...options, transforms };
};
export const dropTransforms = (columns) => (options) => ({
  ...options,
  transforms: columns ? without(options.transforms, columns) : new Map(),
});
export const addReplacement = (rule) => (options) => ({ ...options, replace: [...options.replace, rule] });
