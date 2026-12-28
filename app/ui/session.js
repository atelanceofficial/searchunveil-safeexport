// The open file, its history, what is being tried out and what is searched for. Knows nothing about the page.
import { dataRows, wholeView } from '../engine/table.js';
import { briefly, difference, fully, inWords } from './difference.js';

const KEEP = 60;
/** Work that takes less than this many milliseconds is not worth a word. */
const SOON = 220;
const NO_FIND = { query: '', column: null, exact: false, onlyGuarded: false, onlyOpen: false, kind: 0 };
const stopped = (error) => error?.name === 'AbortError';
const halt = () => new DOMException('Durduruldu', 'AbortError');

export function createSession(host) {
  const listeners = [];
  const tell = (...topics) => {
    const what = new Set(topics);
    for (const listener of listeners) listener(what);
  };
  const own = {
    file: null,
    headers: null,
    steps: [],
    at: -1,
    find: { ...NO_FIND },
    view: null,
    trial: null,
    profile: null,
    repeats: null,
    searched: 0,
    count: 0,
  };
  /** The change that is being worked out. */
  let wanted = null;
  /** What the page still has to hear about once the running search is done. */
  let due = new Set();
  let searching = null;
  /** The rows that belong to the table on the screen, while they are being worked out. */
  let refreshing = null;
  let studying = null;

  const table = () => own.steps[own.at]?.table ?? null;

  /** An engine action whose progress can be shown: `{ controller, result, note, done, late }`. */
  function launch(action, args, note) {
    const job = { controller: new AbortController(), note, done: 0, late: false };
    const say = () => job.late && !job.controller.signal.aborted && tell(job === wanted ? 'working' : 'trying');
    const timer = setTimeout(() => {
      job.late = true;
      say();
    }, SOON);
    job.result = host.run(action, args, {
      signal: job.controller.signal,
      progress(done, total, now) {
        job.note = now ?? note;
        job.done = total ? done / total : 0;
        say();
      },
    });
    job.result.catch(() => {}).finally(() => clearTimeout(timer));
    return job;
  }
  function revise(options, changes) {
    const base = table();
    const args = { table: base, ...(options !== base.options && { options }), ...(changes.length && { changes }) };
    return Object.assign(launch('revise', args, 'Uygulanıyor'), { base, options, changes, waiting: [] });
  }

  /** Numbers for headers and suggestions, computed after the screen is up to date. */
  async function study() {
    studying?.abort();
    const controller = (studying = new AbortController());
    const about = table();
    own.profile = own.repeats = null;
    const run = { signal: controller.signal, background: true };
    try {
      own.profile = await host.run('profile', { table: about }, run);
      if (controller.signal.aborted) return;
      tell('profile');
      own.repeats = await host.run('repeats', { table: about }, run);
      if (!controller.signal.aborted) tell('repeats');
    } catch (error) {
      if (!stopped(error)) console.warn(error);
    }
  }

  async function refreshView() {
    searching?.abort();
    searching = null;
    const about = table();
    const { find } = own;
    if (find.column !== null && !about.options.columns.includes(find.column)) find.column = null;
    if (!find.query.trim() && !find.kind) {
      own.view = wholeView(about, find);
      return;
    }
    const controller = (searching = new AbortController());
    own.view = await host.run(
      'search',
      { table: about, ...find },
      { signal: controller.signal, progress: (done, total) => tell('searching', (own.searched = total ? done / total : 0)) },
    );
    searching = null;
  }

  /** Rows on screen have to belong to the table they are shown with, so a search that is cut off leaves the telling to the next one. */
  async function show(...topics) {
    for (const topic of topics) due.add(topic);
    if (due.has('table')) {
      own.trial?.controller?.abort();
      own.trial = null;
    }
    let failure = null;
    const run = (refreshing = refreshView());
    try {
      await run;
    } catch (error) {
      if (stopped(error)) return;
      own.find = { ...NO_FIND };
      own.view = wholeView(table());
      failure = error;
    } finally {
      if (refreshing === run) refreshing = null;
    }
    const now = due.add('view');
    due = new Set();
    tell(...now);
    if (now.has('table')) study();
    if (failure) throw failure;
  }

  /**
   * `label` tells the step in full, `brief` in a few words. `told` is the same for documents that leave with the copy,
   * as a list of sentences without a name or a value from the table.
   */
  function push(next, found, label, told = inWords(found)) {
    own.steps.length = own.at + 1;
    own.steps.push({ label: label ?? fully(found, 'done'), brief: label ?? briefly(found, 'done'), told, table: next });
    // The file as it was opened stays reachable, however long the history gets. What an older step did is not forgotten.
    if (own.steps.length > KEEP) {
      const [gone] = own.steps.splice(1, 1);
      const [, next] = own.steps;
      own.steps[1] = { ...next, told: [...gone.told, ...next.told], merged: (gone.merged ?? 0) + 1 };
    }
    own.at = own.steps.length - 1;
    own.count++;
  }

  async function settle(order) {
    try {
      const next = await order.result;
      if (order !== wanted) return;
      wanted = null;
      const found = difference(order.base, next);
      if (order.label || found.length) push(next, found, order.label);
      // A setting stays as it was set. A command that turns out to have no effect leaves nothing behind.
      else if (!order.tentative) own.steps[own.at] = { ...own.steps[own.at], table: next };
      await show('table', 'trial', 'steps', 'working');
      for (const { resolve } of order.waiting) resolve(next);
    } catch (error) {
      if (order !== wanted && stopped(error)) return;
      if (order === wanted) wanted = null;
      tell('table', 'working');
      for (const { reject } of order.waiting) reject(error);
    }
  }

  /** Gives up the change that is being worked out; whoever waits for it hears about that. */
  function drop() {
    const order = wanted;
    wanted = null;
    order?.controller.abort();
    for (const { reject } of order?.waiting ?? []) reject(halt());
    return !!order;
  }

  return {
    on: (listener) => listeners.push(listener),
    tell,
    get table() {
      return table();
    },
    /** What the controls should show: requested settings count before they are finished. */
    get options() {
      return wanted?.options ?? table()?.options;
    },
    get file() {
      return own.file;
    },
    get headers() {
      return own.headers;
    },
    get steps() {
      return own.steps;
    },
    get at() {
      return own.at;
    },
    get find() {
      return own.find;
    },
    get view() {
      return own.view;
    },
    get trial() {
      return own.trial;
    },
    get profile() {
      return own.profile;
    },
    get repeats() {
      return own.repeats;
    },
    /** The change under way: `{ note, done, late }`, `late` once it takes long enough to be worth showing. */
    get working() {
      return wanted;
    },
    get searched() {
      return own.searched;
    },
    get changed() {
      return own.at > 0;
    },
    /** Grows with every step that is recorded, so a caller can tell whether something happened. */
    get count() {
      return own.count;
    },

    /** `file` is { name, size, original, sample, files, converted, output, reopen }. */
    /** `told` is what a document that leaves with the copy says about the way the file was read. */
    async open(opened, file, label = 'Dosya açıldı', told = []) {
      const headers = opened.options.hasHeaders
        ? (await host.run('source', { table: opened, id: 0 })).source
        : opened.labels.map((_, i) => 'Sütun ' + (i + 1));
      drop();
      Object.assign(own, { file, headers, steps: [], at: -1, find: { ...NO_FIND } });
      push(opened, [], label, told);
      await show('file', 'table', 'trial', 'steps', 'working');
    },

    /**
     * `patch(options)` returns new options; `changes` are cell edits. What is asked for while a change is under way joins
     * it, and both become one step. A suggestion that is being tried out goes on from where it is. Resolves with the new
     * table.
     */
    change(request) {
      const base = table();
      if (!base) return Promise.reject(new Error('Önce bir dosya açın'));
      const { patch, changes = [], label = null, kind } = request;
      const before = wanted;
      const { trial } = own;
      const ready = !before && trial?.suggestion === request && trial.job?.base === base;
      const options = ready ? null : before?.options ?? base.options;
      const patched = !ready && patch ? patch(options) : options;
      before?.controller.abort();
      const order = ready ? trial.job : revise(patched, [...(before?.changes ?? []), ...changes]);
      if (ready) own.trial = null;
      if (before) order.waiting = before.waiting;
      order.label = before ? null : label;
      order.tentative = kind === 'change' && (before?.tentative ?? true);
      const done = new Promise((resolve, reject) => order.waiting.push({ resolve, reject }));
      wanted = order;
      tell('options', 'working');
      settle(order);
      return done;
    },
    stop() {
      if (drop()) tell('table', 'working');
    },
    get resting() {
      return !wanted && !refreshing;
    },
    /** Resolves once table and rows are what was asked for: with true, or with false when a change was given up or failed. */
    async rest() {
      for (;;)
        if (wanted) {
          const { waiting } = wanted;
          if (!(await new Promise((resolve) => waiting.push({ resolve: () => resolve(true), reject: () => resolve(false) })))) return false;
        } else if (refreshing) await refreshing.catch(() => {});
        else return true;
    },

    async travel(to) {
      const next = Math.max(0, Math.min(own.steps.length - 1, to));
      if (!table() || next === own.at) return false;
      drop();
      own.at = next;
      await show('table', 'trial', 'steps', 'working');
      return true;
    },

    async search(change) {
      if (!table()) return;
      own.find = { ...own.find, ...change };
      await show();
    },

    /** Computes what a suggestion would do and shows it without keeping it. */
    async tryOut(suggestion) {
      const before = own.trial;
      own.trial = null;
      before?.controller?.abort();
      const about = table();
      if (!suggestion || !about) {
        if (before) tell('trial');
        return;
      }
      const trial = { suggestion, job: null, table: null, found: null, answer: null, error: null, busy: true };
      own.trial = trial;
      try {
        if (suggestion.kind === 'change') {
          trial.job = revise(suggestion.patch ? suggestion.patch(about.options) : about.options, suggestion.changes ?? []);
          trial.controller = trial.job.controller;
          trial.table = await trial.job.result;
          if (own.trial === trial) trial.found = difference(about, trial.table);
        } else if (suggestion.kind === 'answer') {
          trial.job = launch('answer', { table: about, ask: suggestion.ask }, 'Hesaplanıyor');
          trial.controller = trial.job.controller;
          trial.answer = await trial.job.result;
        }
      } catch (error) {
        if (stopped(error)) return;
        trial.error = error.message;
      }
      if (own.trial !== trial) return;
      trial.busy = false;
      tell('trial');
    },

    get rows() {
      return table() ? dataRows(table()) : 0;
    },
    forget() {
      searching?.abort();
      studying?.abort();
      own.trial?.controller?.abort();
      drop();
      due = new Set();
      Object.assign(own, { file: null, headers: null, steps: [], at: -1, find: { ...NO_FIND }, view: null, trial: null, profile: null, repeats: null, searched: 0 });
      host.forget();
      tell('file', 'table', 'view', 'steps', 'trial', 'working');
    },
  };
}
