// The headline of the page is a command line: it reads plain Turkish and shows what would happen before it happens.
import { ALL, DETECTORS } from '../engine/detect.js';
import { FORMATS } from '../engine/formats/index.js';
import { measured } from '../engine/infer.js';
import { columnName, dataRows, outputType } from '../engine/table.js';
import { examples, understand, unknownWords } from './intent.js';
import { listOf, quote } from './intent/titles.js';
import { adviseOn } from './advice.js';
import { answerText } from './answers.js';
import { briefly, fully, whyNothing } from './difference.js';
import { $, debounce, h } from './dom.js';
import { percent } from './format.js';
import { narrow } from './layers.js';

const MAC = /Mac|iPhone|iPad/.test(navigator.platform);
export const keyText = (key) => (MAC ? '⌘' : 'Ctrl+') + key;
export const KEY = keyText('K');
const DO = { change: 'Uygula', answer: 'Aç', action: 'Yap' };

/** What a line leaves out stands in front of what it does: "“eski” anlaşılmadı. 3 satır çıkarılacak". */
const withRemark = ({ unread, apart, caution }, text) =>
  [
    unread && `${listOf(unread.map((words) => quote(words)))} anlaşılmadı.`,
    apart && `${listOf(apart)} ayrı satırda.`,
    caution,
    text,
  ]
    .filter(Boolean)
    .join(' ');

/** Everything the reader of commands may know about the open file. */
function contextOf(app) {
  const { session } = app;
  const { table, profile } = session;
  if (!table) return null;
  const flags = new Map();
  const categories = {};
  for (const [key, count] of table.audit.places) {
    const flag = key % 4096;
    const column = Math.floor(key / 4096);
    flags.set(column, (flags.get(column) ?? 0) | (flag & ALL));
  }
  for (const { flag } of DETECTORS) {
    let count = 0;
    for (const [found, own] of table.audit.hits) if (found & flag) count += own;
    if (count) categories[flag] = count;
  }
  const tops = new Map(profile?.map((own) => [own.column, own.top.map(({ value }) => value)]));
  return {
    columns: Array.from({ length: table.width }, (_, column) => ({
      column,
      name: columnName(table, column),
      type: measured(outputType(table, column)),
      hidden: !table.options.columns.includes(column),
      flags: flags.get(column) ?? 0,
      about: (table.context?.get(column) ?? 0) & ALL,
      values: valuesOf(table, column, tops.get(column) ?? []),
    })),
    options: table.options,
    rows: dataRows(table),
    totals: [...(table.totals ?? [])].filter((id) => !table.options.removed.has(id)),
    pending: table.pendingCount,
    categories,
    recipes: app.recipes.list().map(({ id, name }) => ({ id, name })),
    canUndo: session.at > 0,
    canRedo: session.at < session.steps.length - 1,
    theme: document.documentElement.dataset.theme,
    formats: FORMATS.map(({ key, title }) => ({ key, title })),
    format: app.output.state.format,
  };
}
/** What a person may name from a column: its most frequent values first, then the ones that come first in the file. */
function valuesOf(table, column, frequent) {
  const found = new Set(frequent);
  const rows = table.memory ?? [];
  for (let i = Number(table.options.hasHeaders); i < rows.length && i < 4000 && found.size < 60; i++) {
    const value = rows[i][column];
    if (value && !table.totals?.has(i)) found.add(value);
  }
  return [...found];
}

export function createCommand(app) {
  const { session } = app;
  const form = $('#command');
  const input = $('#command-input');
  const hints = $('#command-hints');
  const list = $('#command-list');
  const none = $('#command-none');
  const spoken = $('#command-status');
  $('#command-key').textContent = KEY;
  let context = null;
  let options = [];
  let chosen = -1;
  /** A question that was put before its answer was ready. */
  let asked = null;

  const limit = () => (narrow.matches ? 5 : 6);
  /** For people who listen: what the chosen line would do, once they have stopped typing. */
  const speak = debounce((text) => (spoken.textContent = text), 400);
  function say(text) {
    speak.cancel();
    spoken.textContent = text;
  }

  function read(wish) {
    const text = input.value;
    const writing = !!text.trim();
    document.body.classList.toggle('commanding', writing);
    app.stage.hold();
    context ??= writing ? contextOf(app) : null;
    options = context ? understand(text, context).slice(0, limit()) : [];
    chosen = -1;
    asked = null;
    list.hidden = !options.length;
    none.hidden = !writing || options.length > 0;
    if (writing && !options.length) sayNone();
    input.setAttribute('aria-expanded', String(options.length > 0));
    list.replaceChildren(...options.map(draw));
    if (options.length) {
      choose(Math.max(0, options.findIndex(({ title }) => title === wish)), true);
      return;
    }
    input.removeAttribute('aria-activedescendant');
    tryLater.cancel();
    session.tryOut(null);
    if (writing) speak(none.firstElementChild.textContent);
    else say('');
  }
  function sayNone() {
    const [text, button] = none.children;
    const unknown = context ? unknownWords(input.value, context) : [];
    const what = unknown.length && unknown.length < 4 ? listOf(unknown.map((word) => quote(word))) : 'Bu komut';
    text.textContent = session.table
      ? `${what} anlaşılmadı. Başka sözcüklerle yazın ya da tabloda arayın.`
      : 'Komutlar açık bir tabloda çalışır.';
    button.textContent = session.table ? 'Tabloda ara' : 'Dosya aç';
  }

  const draw = (option, i) =>
    h(
      'div',
      {
        class: 'command-option',
        role: 'option',
        id: 'command-' + i,
        'aria-selected': 'false',
        onpointermove: () => i !== chosen && choose(i),
        onclick: () => (choose(i), apply()),
      },
      h('span', { class: 'words' }, h('span', { class: 'what', title: option.title }, option.title), h('span', { class: 'outcome' }, withRemark(option, option.detail))),
      h('span', { class: 'press' }, DO[option.kind], h('kbd', { 'aria-hidden': 'true' }, '↵')),
    );

  const tryLater = debounce((option) => session.tryOut(option), 90);
  function choose(next, soon) {
    chosen = next;
    for (const [i, element] of [...list.children].entries()) element.setAttribute('aria-selected', String(i === next));
    input.setAttribute('aria-activedescendant', 'command-' + next);
    const option = options[next];
    if (option.kind !== 'action' && soon) return tryLater(option);
    tryLater.cancel();
    session.tryOut(option.kind === 'action' ? null : option);
  }

  /** What is known about the chosen line: its effect, how far the engine has come, or why nothing would happen. */
  function wording(option, trial) {
    return withRemark(option, effect(option, trial));
  }
  function effect(option, { job, busy, error, answer, found, table }) {
    if (busy) return job?.late ? `Hesaplanıyor ${percent(job.done)}` : (option.detail ?? '');
    if (error) return error;
    if (answer) return answerText(session.table, option.ask, answer);
    if (!found) return option.detail ?? '';
    if (!found.length) return whyNothing(session.table, table);
    return option.stays ? option.detail : briefly(found, 'will');
  }
  function outcome() {
    const { trial } = session;
    const i = options.indexOf(trial?.suggestion);
    const line = list.children[i];
    if (!line) return;
    const slot = line.querySelector('.outcome');
    slot.textContent = wording(options[i], trial);
    slot.title = trial.found?.length ? fully(trial.found, 'will') : slot.textContent;
    line.setAttribute('aria-disabled', String(!!trial.error || (trial.found?.length === 0 && !options[i].then)));
    if (trial.busy || i !== chosen) return;
    speak(`${options[i].title}. ${slot.textContent}`);
    if (asked === options[i]) {
      asked = null;
      apply();
    }
  }

  function clear() {
    input.value = '';
    context = null;
    read();
  }
  function searchFor() {
    const query = input.value.trim();
    clear();
    if (session.table) app.find.open(query);
    else app.files.choose();
  }
  function apply() {
    const option = options[chosen];
    if (!option) return input.value.trim() && searchFor();
    tryLater.cancel();
    if (option.kind === 'action') {
      clear();
      app.grid.focus();
      app.act(option.action);
      return;
    }
    const trial = session.trial?.suggestion === option ? session.trial : null;
    const idle = trial?.found?.length === 0;
    // The line itself says why there is nothing to do.
    if (trial?.error || (idle && !option.then)) {
      say('');
      return speak(`${option.title}. ${wording(option, trial)}`);
    }
    if (option.kind === 'answer') {
      if (!trial?.answer) {
        // The line tells how far it is, and the answer opens as soon as it is there.
        asked = option;
        if (!trial) session.tryOut(option);
        return;
      }
      const { answer } = trial;
      clear();
      app.answer(option.ask, answer, withRemark(option));
      return;
    }
    const changed = idle ? Promise.resolve(true) : app.change(option);
    clear();
    app.grid.focus();
    // "... ve excel olarak indir": what was asked for after the change waits for it.
    if (option.then) changed.then((next) => next && option.then.forEach(app.act));
  }

  input.oninput = () => read();
  input.onfocus = () => (context = null);
  form.onsubmit = (event) => {
    event.preventDefault();
    apply();
  };
  $('button', none).onclick = searchFor;
  form.onkeydown = (event) => {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (input.value) {
        clear();
        input.focus();
      } else app.grid.focus();
    } else if (event.target === input && options.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      choose((chosen + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
    }
  };

  // Hints below the resting headline: first what this file needs, then what can be said.
  function drawHints() {
    const { table, repeats } = session;
    if (!table) return hints.replaceChildren();
    const advice = adviseOn({ table, repeats });
    const all = [];
    if (advice)
      all.push(
        h(
          'button',
          {
            type: 'button',
            class: 'text-button advice',
            onpointerenter: ({ pointerType }) => pointerType === 'mouse' && session.tryOut(advice),
            onpointerleave: () => session.trial?.suggestion === advice && session.tryOut(null),
            onclick: () => {
              app.change(advice);
              app.grid.focus();
            },
          },
          h('span', null, advice.title),
        ),
      );
    for (const phrase of examples(contextOf(app)).slice(0, 4))
      all.push(
        h('button', { type: 'button', class: 'text-button', onclick: () => write(phrase) }, h('span', null, phrase)),
      );
    hints.replaceChildren(...all);
    // Whole phrases only: what does not fit is left out. The first line of advice always stays.
    const room = hints.clientWidth;
    let used = 0;
    for (const button of all) {
      const width = button.offsetWidth;
      const fits = used + width <= room;
      if (fits || (button === all[0] && advice)) used += width + 24;
      else button.hidden = true;
      if (narrow.matches && used) used = Infinity;
    }
  }
  function write(text) {
    input.focus();
    input.value = text;
    context = null;
    read();
  }

  return {
    input,
    hints: drawHints,
    outcome,
    write,
    clear,
    say,
    /** The table has changed under a command that is being written: it is read again, and the chosen line stays chosen. */
    refresh() {
      const wish = options[chosen]?.title;
      context = null;
      if (input.value.trim()) read(wish);
    },
    focus() {
      input.focus();
      input.select();
    },
    get writing() {
      return !!input.value.trim();
    },
  };
}
