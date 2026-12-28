// Recipes: this file's rules under a name, so that next month's file is ready in one step.
import { DETECTORS } from '../engine/detect.js';
import { utf8 } from '../engine/hash.js';
import { applyRecipe, createRecipe, namedIn, readRecipe, unnamed } from '../engine/recipe.js';
import { columnName } from '../engine/table.js';
import { ruleText } from './conditions.js';
import { h, icon, iconButton, redraw, toggle } from './dom.js';
import { listed, num } from './format.js';
import { modal, panel, toast } from './layers.js';
import { cleanName, hand } from './save.js';

const KEY = 'nihandar-tarifler';
const LIMIT = 40;
const SHOWN = 5;

const quoted = (value) => `“${value.length > 40 ? value.slice(0, 39).trimEnd() + '…' : value}”`;
/** What a recipe stops asking about, in words. A kind that it masks everywhere has nothing left to ask. */
function silenced({ allowed, allowedColumns, personal }) {
  const kinds = allowed.filter((key) => !personal.includes(key)).length;
  const parts = [kinds && `${num(kinds)} tür`, allowedColumns.length && `${num(allowedColumns.length)} sütun`].filter(Boolean);
  return parts.length ? `${listed(parts)} için uyarı kapalı` : '';
}

/** A rule that found no column, in words. */
function skippedText({ filter, uniqueBy, replace, sort }) {
  if (filter) return ruleText(filter);
  if (uniqueBy) return `Tekrar eden satırları çıkarma: ${listed(uniqueBy)}`;
  if (replace) return `${replace.column}: ${quoted(replace.find)} yerine ${quoted(replace.to)}`;
  return `Sıralama: ${sort.column}`;
}

export function createRecipes(app) {
  const { session } = app;
  let all = load();

  function load() {
    try {
      const found = JSON.parse(localStorage.getItem(KEY) ?? '[]');
      return found.flatMap(({ id, recipe }) => {
        try {
          return [{ id: String(id), recipe: readRecipe(recipe) }];
        } catch {
          return [];
        }
      });
    } catch {
      return [];
    }
  }
  /** False when the browser keeps nothing; the recipes then last as long as the page. */
  function keep() {
    try {
      localStorage.setItem(KEY, JSON.stringify(all));
      return true;
    } catch {
      return false;
    }
  }
  const list = () => all.map(({ id, recipe }) => ({ id, name: recipe.name }));

  /** Conditions that name a person's data only go in when somebody asked for it. */
  function save(name, { keepPersonal = false } = {}) {
    const { format, delimiter, byteOrderMark } = app.output.state;
    const recipe = createRecipe({ table: session.table, original: session.headers, name, output: { format, delimiter, byteOrderMark }, keepPersonal });
    const left = keepPersonal ? 0 : namedIn(session.table).personal.size;
    const lost = keepPersonal ? 0 : unnamed(session.headers, session.table.people).length;
    const at = all.findIndex((own) => own.recipe.name.toLocaleLowerCase('tr') === recipe.name.toLocaleLowerCase('tr'));
    if (at >= 0) all[at] = { ...all[at], recipe };
    else all = [{ id: Date.now().toString(36), recipe }, ...all].slice(0, LIMIT);
    const kept = keep() ? `“${recipe.name}” kaydedildi` : 'Tarif bu sekme kapanana kadar duracak. Saklamak için indirin.';
    const without = listed([left && `${num(left)} koşul`, lost && `${num(lost)} sütun adı`].filter(Boolean));
    toast(without ? `${kept.replace(/\.$/, '')}. Kişisel veri içeren ${without} tarife yazılmadı.` : kept);
    return recipe;
  }

  /** What a recipe would do to the open table, as a suggestion that can be tried out. */
  function suggestion(id) {
    const { recipe } = all.find((own) => own.id === id);
    const fitted = applyRecipe(session.table, recipe, session.headers);
    return { id: 'recipe-' + id, kind: 'change', title: recipe.name, patch: () => fitted.options, changes: fitted.changes, fitted, recipe };
  }
  /** Columns that were masked or hidden by hand, and that a recipe shows again. */
  function reopened({ options: before, audit }, { columns, masks, personal }) {
    const isCovered = (column) => masks.has(column) || DETECTORS.some(({ flag }) => personal & flag && audit.places.has(column * 4096 + flag));
    return columns.filter((column) => (before.masks.has(column) || !before.columns.includes(column)) && !isCovered(column));
  }
  async function apply(id) {
    try {
      const { fitted, recipe, patch, changes } = suggestion(id);
      const { table } = session;
      const open = reopened(table, fitted.options).map((column) => `“${columnName(table, column)}”`);
      const done = await app.change({ patch, changes, label: `“${recipe.name}” uygulandı` }, { quiet: true });
      if (!done) return;
      app.output.set(recipe.output);
      const { missing, extra, skipped } = fitted;
      const notes = [
        missing.length && `${listed(missing.slice(0, 3).map((name) => `“${name}”`))} bu dosyada yok`,
        extra.length && `Tarifte olmayan ${num(extra.length)} sütun gizlendi`,
        open.length && `${open.length > 3 ? `${num(open.length)} sütun` : listed(open)} yeniden açıldı`,
      ].filter(Boolean);
      if (skipped.length) return reportSkipped(recipe, skipped, notes.slice(missing.length ? 1 : 0));
      const silent = silenced(recipe);
      toast([`“${recipe.name}” uygulandı${silent && ', ' + silent}`, ...notes].join('. '), { action: 'Geri al', run: () => app.travel(-1), stay: notes.length || silent ? 12000 : 8000 });
    } catch (error) {
      app.failed(error);
    }
  }
  /** Rows that should have left may still be there, so this stays until somebody has read it. */
  function reportSkipped(recipe, skipped, notes) {
    const staying = skipped.some(({ filter, uniqueBy }) => filter || uniqueBy);
    const own = modal({
      title: `${quoted(recipe.name)} eksik uygulandı`,
      className: 'small',
      body: [
        h('p', null, `Bu dosyada sütunu bulunamayan ${skipped.length > 1 ? `${num(skipped.length)} kural` : 'bir kural'} uygulanmadı:`),
        h('ul', { class: 'lines' }, ...skipped.map((rule) => h('li', null, h('span', null, skippedText(rule))))),
        staying && h('p', null, 'Çıkması gereken satırlar tabloda kalmış olabilir.'),
        h('p', null, 'Sütunun adı bu dosyada farklıysa adını tarifteki gibi değiştirip tarifi yeniden uygulayın.'),
        notes.length > 0 && h('p', { class: 'quiet-note' }, `${notes.join('. ')}.`),
      ].filter(Boolean),
      foot: [
        h('button', { type: 'button', class: 'line-button', onclick: () => (own.close(), app.travel(-1)) }, 'Geri al'),
        h('button', { type: 'button', class: 'solid-button', data: { focus: '' }, onclick: () => own.close() }, 'Tamam'),
      ],
    });
  }
  async function add(files) {
    let count = 0;
    let asked = false;
    for (const file of files)
      try {
        if (file.size > 256 * 1024) throw new Error('Bu dosya bir Nihandar tarifi değil ya da bozulmuş.');
        const { reopened, ...recipe } = readRecipe(await file.text(), { foreign: true });
        all = [{ id: Date.now().toString(36) + count, recipe }, ...all].slice(0, LIMIT);
        asked ||= !!reopened;
        count++;
      } catch (error) {
        toast(`${file.name}: ${error.message}`);
      }
    if (!count) return;
    keep();
    toast((count > 1 ? `${num(count)} tarif eklendi` : `“${all[0].recipe.name}” eklendi`) + (asked ? '. Uyarı ayarları alınmadı.' : ''));
  }

  function describe(recipe) {
    const { columns, masks, personal, filters, transforms, sort } = recipe;
    return listed(
      [
        `${num(columns.length)} sütun`,
        personal.length + Object.keys(masks).length && `${num(personal.length + Object.keys(masks).length)} maske`,
        filters.length && `${num(filters.length)} koşul`,
        Object.keys(transforms).length && `${num(Object.keys(transforms).length)} dönüşüm`,
        sort && 'sıralama',
        silenced(recipe),
      ].filter(Boolean),
    );
  }

  function open() {
    const kept = h('div');
    const values = h('div', { class: 'stack' });
    let keepPersonal = false;
    const field = h('input', { type: 'text', class: 'input', maxlength: 80, placeholder: 'Örneğin: Aylık trafik raporu', autocomplete: 'off', 'aria-label': 'Tarif adı' });
    const ready = h('button', { class: 'line-button' }, 'Kaydet');
    const form = h(
      'form',
      {
        class: 'field-row',
        onsubmit(event) {
          event.preventDefault();
          if (!field.value.trim()) return field.focus();
          try {
            save(field.value, { keepPersonal });
            field.value = '';
            keepPersonal = false;
            redraw(values, drawValues);
            redraw(kept, drawKept);
          } catch (error) {
            app.failed(error);
          }
        },
      },
      field,
      ready,
    );
    const chooser = h('input', { type: 'file', accept: '.json,application/json', multiple: true, hidden: true });
    chooser.onchange = async () => {
      await add([...chooser.files]);
      chooser.value = '';
      redraw(kept, drawKept);
    };
    const own = panel({
      key: 'recipes',
      title: 'Tarifler',
      intro: 'Bu dosya için yaptığınız ayarları bir adla saklayın. Aynı düzendeki yeni dosyayı tek dokunuşla hazırlayın.',
      body: [
        h('h3', null, 'Bu dosyanın ayarları'),
        form,
        values,
        h('h3', null, 'Kayıtlı tarifler'),
        kept,
        h('p', { class: 'quiet-note end' }, icon('lock', 18), h('span', null, 'Tarifler bu tarayıcıda durur. İçlerinde sütun adları, koşullar ve değiştirilecek metinler vardır.')),
        chooser,
      ],
      foot: [h('button', { type: 'button', class: 'link', onclick: () => chooser.click() }, 'Tarif dosyası ekle')],
      opener: document.getElementById('recipes'),
      onclose: () => session.trial?.suggestion.id.startsWith('recipe-') && session.tryOut(null),
    });

    /** What the recipe would take from the table besides its rules. */
    function drawValues() {
      const { table } = session;
      const headed = !!table?.options.hasHeaders;
      ready.disabled = !headed;
      const named = headed ? namedIn(table) : { personal: new Set(), kept: [] };
      const texts = [...new Set(named.kept)];
      const more = texts.length - SHOWN;
      const shown = [...texts.slice(0, SHOWN).map(quoted), more > 0 && `${num(more)} değer daha`].filter(Boolean);
      const lost = headed ? unnamed(session.headers, session.table.people).length : 0;
      const left = listed([named.personal.size && `${num(named.personal.size)} koşul`, lost && `${num(lost)} sütun adı`].filter(Boolean));
      values.replaceChildren(
        ...[
          table && !headed && h('p', { class: 'quiet-note' }, 'Tarif kaydetmek için tablonun başlık satırı olmalı.'),
          shown.length > 0 && h('p', { class: 'quiet-note' }, `Bu tarif şu değerleri de saklar: ${listed(shown)}.`),
          left &&
            toggle({
              label: 'Kişisel veri içeren kuralları da kaydet',
              note: keepPersonal ? `${left} kişisel veriyle birlikte yazılır.` : `${left} bu yüzden tarife yazılmaz.`,
              on: keepPersonal,
              change(on) {
                keepPersonal = on;
                redraw(values, drawValues);
              },
            }).element,
        ].filter(Boolean),
      );
    }
    function drawKept() {
      const lines = all.map(({ id, recipe }) =>
        h(
          'li',
          {
            onpointerenter({ pointerType }) {
              if (pointerType !== 'mouse' || !session.table) return;
              try {
                session.tryOut(suggestion(id));
              } catch {
                // A recipe for another kind of file has nothing to show here.
              }
            },
            onpointerleave: () => session.trial && session.tryOut(null),
          },
          h('div', { class: 'name' }, h('span', null, recipe.name), h('small', null, describe(recipe))),
          h(
            'span',
            { class: 'row-buttons' },
            iconButton('download', `${recipe.name} tarifini indir`, {
              onclick: () => hand([utf8(JSON.stringify(recipe, null, 2))], `${cleanName(recipe.name, 'json') || 'tarif'}.json`, 'application/json'),
            }),
            iconButton('trash', `${recipe.name} tarifini sil`, {
              onclick() {
                const before = all;
                all = all.filter((own_) => own_.id !== id);
                keep();
                redraw(kept, drawKept);
                toast('Tarif silindi', {
                  action: 'Geri al',
                  run() {
                    all = before;
                    keep();
                    redraw(kept, drawKept);
                  },
                });
              },
            }),
          ),
          h('button', { type: 'button', class: 'line-button small', data: { key: 'apply ' + id }, onclick: () => apply(id) }, 'Uygula'),
        ),
      );
      kept.replaceChildren(lines.length ? h('ul', { class: 'lines recipes' }, ...lines) : h('p', { class: 'quiet-note' }, 'Henüz tarif yok.'));
    }
    // The list below does not depend on the table; drawing it again would try out the recipe under the pointer once more.
    own.refresh = () => redraw(values, drawValues);
    drawValues();
    drawKept();
    return own;
  }

  return {
    list,
    save,
    apply,
    open,
    wipe() {
      all = [];
      try {
        localStorage.removeItem(KEY);
      } catch {
        // Nothing was kept.
      }
    },
  };
}
