// What opens above the page, and where the keyboard stands before and after.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { launch, still, visit } from '../support/app.mjs';

let browser;
before(async () => {
  browser = await launch();
});
after(() => browser.close());
const run = (steps, options) => visit(browser, steps, options);

/** The focused element in a few words. */
const focus = (page) =>
  page.evaluate(() => {
    const { activeElement: own } = document;
    return own === document.body ? 'body' : own.id || own.getAttribute('aria-label') || own.textContent.trim();
  });
/** Whether a finger or a pointer at the middle of the element would reach it. */
const reached = (page, selector) =>
  page.evaluate((own) => {
    const element = document.querySelector(own);
    const { left, top, width, height } = element.getBoundingClientRect();
    const hit = document.elementFromPoint(left + width / 2, top + height / 2);
    return !!hit && (hit === element || element.contains(hit));
  }, selector);
const heading = (page, source) => page.waitForFunction((own) => new RegExp(own).test(document.querySelector('.status-text h2').textContent), source);

describe('katmanlar ve odak', { concurrency: 3 }, () => {
  it('klavyeyle çalışırken odak hiç kaybolmaz', () =>
    run(async (app, page) => {
      await app.command('ziyaretçiye göre sırala');
      assert.equal(await focus(page), 'grid', 'After a command the table is next');
      await page.locator('.history-line').getByRole('button', { name: /Geri al/ }).focus();
      await page.keyboard.press('Enter');
      await heading(page, '2 hücre');
      assert.match(await focus(page), /Geri al/, 'The button that was pressed keeps the focus, even at the first step');
      await page.locator('.status-acts').getByRole('button', { name: 'Tümünü maskele' }).focus();
      await page.keyboard.press('Enter');
      await heading(page, 'Açık kişisel veri bulunmadı');
      assert.match(await focus(page), /Metni göster/, 'With nothing left to press there, the text that only a person can judge comes next');
      await page.locator('.history-line').getByRole('button', { name: /Geri al/ }).focus();
      await page.keyboard.press('Enter');
      await heading(page, '2 hücre');
      // An answer opens a panel; Escape leads back to the command.
      await page.focus('#command-input');
      await page.keyboard.type('ziyaretçi toplamı');
      await page.waitForTimeout(300);
      await page.keyboard.press('Enter');
      await page.locator('#panel').waitFor();
      await page.waitForTimeout(80);
      assert.equal(await page.evaluate(() => document.querySelector('#panel').contains(document.activeElement)), true);
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => document.querySelector('#panel').hidden);
      assert.equal(await focus(page), 'command-input');
    }));

  it('öneriler tabloyu örter, seçilen satır tam okunur, neden bir şey olmayacağı söylenir', () =>
    run(async (app, page) => {
      await app.command('sır', { enter: false });
      const lines = await page.locator('.command-option').count();
      assert.ok(lines >= 5);
      assert.equal(await reached(page, `#command-${lines - 1}`), true);
      assert.notEqual(await page.locator('#command-list').evaluate((own) => getComputedStyle(own).backgroundColor), 'rgba(0, 0, 0, 0)');
      const first = page.locator('.command-option .what').first();
      assert.ok(await first.evaluate((own) => own.scrollWidth <= own.clientWidth), 'The chosen action is not cut off');
      await app.command('boş satırları sil');
      assert.match(await page.locator('.command-option .outcome').first().innerText(), /Boş satır yok/);
      assert.equal(await page.inputValue('#command-input'), 'boş satırları sil', 'It stays, with the reason beside it');
      await page.waitForFunction(() => /Boş satır yok/.test(document.querySelector('#command-status').textContent));
      await app.command('qwerty', { enter: false });
      assert.equal(await page.getAttribute('#command-input', 'aria-expanded'), 'false');
      assert.match(await app.text('#command-none'), /anlaşılmadı/);
      await page.press('#command-input', 'Escape');
      assert.equal(await page.inputValue('#command-input'), '');
      assert.equal(await focus(page), 'command-input');
      await page.press('#command-input', 'Escape');
      assert.equal(await focus(page), 'grid');
    }));

  it('menüler ve küçük pencereler yalnızca klavyeyle gezilir ve kapanır', () =>
    run(async (app, page) => {
      await page.locator('#file-name button').focus();
      await page.keyboard.press('Enter');
      const items = page.locator('.popover .menu-item:not(:disabled)');
      const at = () => page.evaluate(() => [...document.querySelectorAll('.popover .menu-item:not(:disabled)')].indexOf(document.activeElement));
      const count = await items.count();
      assert.equal(await at(), 0);
      await page.keyboard.press('End');
      assert.equal(await at(), count - 1);
      await page.keyboard.press('ArrowDown');
      assert.equal(await at(), 0);
      await page.keyboard.press('ArrowUp');
      assert.equal(await at(), count - 1);
      await page.keyboard.press('Home');
      assert.equal(await at(), 0);
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('.popover').count(), 0);
      assert.equal(await focus(page), 'trafik-raporu.csv');
      // A small window keeps the Tab key inside, and Escape closes it wherever the focus is.
      await page.focus('#privacy');
      await page.keyboard.press('Enter');
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press('Tab');
        assert.equal(await page.evaluate(() => document.querySelector('.popover').contains(document.activeElement)), true, `Tab ${i + 1}`);
      }
      await page.focus('#privacy');
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('.popover').count(), 0);
      assert.equal(await focus(page), 'privacy');
      // Focus that moves on closes what it leaves behind.
      await page.keyboard.press('Enter');
      await page.focus('#theme');
      await page.waitForFunction(() => !document.querySelector('.popover'));
      assert.equal(await focus(page), 'theme');
    }));

  it('açılan panel küçük ekranda altındakileri kapatır, geniş ekranda yanlarında durur', () =>
    run(async (app, page) => {
      const covered = () => page.evaluate(() => ['.top', '#main', '#status', '#export'].map((own) => document.querySelector(own).inert));
      await page.click('#columns');
      assert.deepEqual(await covered(), [false, false, false, false]);
      await page.setViewportSize({ width: 820, height: 1180 });
      await page.waitForTimeout(100);
      assert.deepEqual(await covered(), [true, true, true, true]);
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => document.querySelector('#panel').hidden);
      assert.deepEqual(await covered(), [false, false, false, false]);
      assert.equal(await focus(page), 'columns');
    }));

  for (const [width, height] of [
    [820, 1180],
    [844, 390],
    [390, 844],
  ])
    it(`${width} x ${height}: çıktı ayarlarında parola ve öbür biçimler dokunulabilir, bildirim pencerenin üstündedir`, () =>
      run(
        async (app, page) => {
          const settle = () => still(page);
          await page.locator('.export-summary').tap();
          await settle();
          await page.locator('dialog.export-sheet').getByText('Diğer').tap();
          await settle();
          assert.equal(await reached(page, '.popover .menu-item'), true, 'Other formats');
          await page.keyboard.press('Escape');
          await settle();
          await page.locator('dialog.export-sheet').getByText('Parola ile kilitle').tap();
          await settle();
          assert.equal(await reached(page, '.popover input'), true, 'Password');
          const box = await page.locator('.popover').boundingBox();
          assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height + 1, JSON.stringify(box));
          await page.getByRole('button', { name: 'Parola öner' }).tap();
          await page.getByRole('button', { name: 'Parolayı kopyala' }).tap();
          await page.locator('dialog .toast').waitFor();
          await settle();
          assert.equal(await reached(page, 'dialog .toast'), true, 'The note is not behind the dialog');
        },
        { width, height, touch: true },
      ));

  it('açık menü, ekran döndürülünce alttan açılan sayfaya dönüşür ve geri döner', () =>
    run(
      async (app, page) => {
        await page.locator('#file-name button').tap();
        await page.setViewportSize({ width: 390, height: 844 });
        await still(page);
        let box = await page.locator('.popover').boundingBox();
        assert.deepEqual([box.x, box.width, Math.round(box.y + box.height)], [0, 390, 844]);
        assert.equal(await page.locator('.popover-scrim').isVisible(), true);
        await page.setViewportSize({ width: 844, height: 390 });
        await still(page);
        box = await page.locator('.popover').boundingBox();
        assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 844 && box.y + box.height <= 390, JSON.stringify(box));
        assert.equal(await page.locator('.popover-scrim').isVisible(), false);
      },
      { width: 844, height: 390, touch: true },
    ));

  it('ekran klavyesi açılınca yazılan alan görünür kalır', () =>
    run(
      async (app, page) => {
        await app.page.evaluate(() => document.querySelector('.head-button').click());
        await page.locator('.popover input').last().focus();
        await page.setViewportSize({ width: 390, height: 420 });
        await still(page);
        const { top, bottom } = await page.evaluate(() => document.activeElement.getBoundingClientRect().toJSON());
        assert.ok(top >= 0 && bottom <= 420, `${top} to ${bottom}`);
      },
      { width: 390, height: 844, touch: true },
    ));
});
