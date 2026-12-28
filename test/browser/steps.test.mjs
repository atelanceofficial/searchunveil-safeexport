// One thing after the other: commands that meet a running change, stopping, going back and forgetting.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { file, launch, visit } from '../support/app.mjs';

let browser;
before(async () => {
  browser = await launch();
});
after(() => browser.close());
const run = (steps, options) => visit(browser, steps, options);

const LINES = 120_000;
const towns = ['İzmir', 'Van', 'Ankara', 'Bolu', 'Çorum'];
const big = file(
  'uzun.csv',
  'Kod,İl,Posta,Not\r\n' + Array.from({ length: LINES }, (_, i) => `${String(i + 1).padStart(6, '0')},${towns[i % 5]},kisi${i}@yerel.test,${'n'.repeat(40)}`).join('\r\n'),
);
const open = async (app) => {
  await app.open(big);
  await app.ready(big.name);
  await app.page.waitForFunction(() => /120\.000 satır/.test(document.querySelector('#file-facts').textContent), null, { timeout: 30000 });
};
const heading = (page, source, timeout = 30000) =>
  page.waitForFunction((own) => new RegExp(own).test(document.querySelector('.status-text h2').textContent), source, { timeout });
const last = (page) => page.locator('#history b').innerText();
/** Applies a command without waiting for what comes of it. */
const say = async (page, words) => {
  await page.fill('#command-input', words);
  await page.press('#command-input', 'Enter');
};

describe('art arda işler', { concurrency: 2 }, () => {
  it('süren değişikliğe verilen ikinci komut ona katılır, ikisi de kalır', () =>
    run(async (app, page) => {
      await open(app);
      await say(page, 'il sütununa göre sırala');
      await say(page, 'postaları maskele');
      await heading(page, 'Açık kişisel veri bulunmadı');
      const rows = (await app.rows()).map((row) => row.slice(1, 4));
      assert.deepEqual(rows[0], ['000003', 'Ankara', '[GİZLİ]']);
      assert.ok(rows.every(([, town, post]) => town === 'Ankara' && post === '[GİZLİ]'), JSON.stringify(rows.slice(0, 3)));
      assert.equal(await page.locator('.track-line i').count(), 2, 'Both are one step');
      await page.keyboard.press('Control+z');
      await heading(page, '120\\.000 hücre maskelenmemiş');
      assert.equal((await app.rows())[0][2], 'İzmir');
    }));

  it('önizlenen komut uygulanınca yeniden hesaplanmaz', () =>
    run(
      async (app, page) => {
        await open(app);
        await page.fill('#command-input', 'il sütununa göre sırala');
        await heading(page, 'sıralanacak');
        const revisions = () => page.evaluate(() => globalThis.asked.filter((action) => action === 'revise').length);
        const before = await revisions();
        assert.ok(before > 0, 'The preview itself is worked out');
        await page.press('#command-input', 'Enter');
        await page.waitForFunction(() => /Ankara/.test(document.querySelector('.grid-row')?.textContent ?? '') && !document.body.classList.contains('commanding'));
        assert.match(await last(page), /sırala/i);
        assert.equal(await revisions(), before);
      },
      {
        before: () => {
          globalThis.asked = [];
          const send = Worker.prototype.postMessage;
          Worker.prototype.postMessage = function (message, ...rest) {
            if (message.action) globalThis.asked.push(message.action);
            return send.call(this, message, ...rest);
          };
        },
      },
    ));

  it('Durdur, düğme yavaş basılıp bırakılsa da durdurur', () =>
    run(async (app, page) => {
      await open(app);
      await say(page, 'il sütununa göre sırala');
      const stop = page.locator('.status-acts').getByRole('button', { name: 'Durdur' });
      await stop.waitFor({ timeout: 15000 });
      const box = await stop.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(120);
      await page.mouse.up();
      await heading(page, '120\\.000 hücre maskelenmemiş', 4000);
      await page.waitForTimeout(1500);
      assert.equal((await app.rows())[0][2], 'İzmir', 'Nothing was sorted after all');
      assert.equal(await page.locator('.track-line i').count(), 1);
    }));

  it('Geri al, süren değişikliği durdurur ve önceki adımı yerinde bırakır', () =>
    run(async (app, page) => {
      await open(app);
      await app.command('postaları maskele');
      await heading(page, 'Açık kişisel veri bulunmadı');
      await say(page, 'il sütununa göre sırala');
      await page.waitForTimeout(60);
      await page.locator('#grid').focus();
      await page.keyboard.press('Control+z');
      await page.waitForFunction(() => /Durduruldu/.test(document.querySelector('.toast')?.textContent));
      await page.waitForTimeout(1200);
      assert.equal(await app.status(), 'Açık kişisel veri bulunmadı', 'The mask stays');
      assert.equal((await app.rows())[0][2], 'İzmir');
    }));

  it('arama sürerken geri alınır: tablo, sayı ve satırlar aynı ana aittir', () =>
    run(async (app, page) => {
      await open(app);
      await app.command('postaları maskele');
      await heading(page, 'Açık kişisel veri bulunmadı');
      await page.keyboard.press('Control+f');
      await page.locator('#find-input').fill('kisi119999@');
      await page.locator('#grid').focus();
      await page.keyboard.press('Control+z');
      await page.waitForFunction(() => document.querySelector('#find-count').textContent === '1 satır', null, { timeout: 20000 });
      await heading(page, '120\\.000 hücre maskelenmemiş');
      const [row] = await app.rows();
      assert.equal(row[3], 'kisi119999@yerel.test');
    }));

  it('altmış adımdan eskisi geri alınmaz, ama ne yapıldığı unutulmaz', () =>
    run(async (app, page) => {
      await app.open(file('adım.csv', 'Kod,İl\n1,Van\n2,Muş\n3,Kars\n'));
      await app.ready('adım.csv');
      await app.command('3. satırı sil');
      for (let i = 0; i < 65; i++) {
        await page.locator('.grid-row [data-place="0"]').first().dblclick();
        await page.locator('.editor').fill(String(100 + i));
        await page.keyboard.press('Enter');
        await page.waitForFunction((own) => document.querySelector('.grid-row [data-place="0"]')?.textContent === own, String(100 + i));
      }
      await page.click('#history');
      const panel = page.locator('#panel');
      assert.match(await panel.innerText(), /Daha eski \d+ adımla birlikte/);
      await page.locator('#panel').getByRole('button', { name: 'Kapat' }).click();
      await page.locator('#grid').focus();
      for (let i = 0; i < 70; i++) await page.keyboard.press('Control+z');
      await page.waitForFunction(() => document.querySelectorAll('.grid-row').length === 3);
      assert.deepEqual((await app.csv()).slice(1), [['1', 'Van'], ['2', 'Muş'], ['3', 'Kars']], 'The file as it was opened stays within reach');
      for (let i = 0; i < 70; i++) await page.keyboard.press('Control+Shift+z');
      await page.waitForFunction(() => document.querySelector('.grid-row [data-place="0"]')?.textContent === '164');
      await app.download(() => page.click('#download'));
      const paper = await app.download(() => page.locator('#status').getByRole('button', { name: 'Mühür belgesi' }).click());
      assert.match(paper.bytes.toString('utf8'), /<li>1 satır çıkarıldı<\/li>/, 'What the oldest step did is still told');
    }));

  it('bellekten silinen tablodan sayfada hiçbir iz kalmaz', () =>
    run(async (app, page) => {
      await app.open(file('gizli-liste.csv', 'Ad,Posta\nÖzgenaz,ozgenaz@yerel.test\nTibet,tibet@yerel.test\n'));
      await app.ready('gizli-liste.csv');
      await page.getByRole('radio', { name: 'Çıktı önizleme' }).click();
      await page.waitForFunction(() => /ozgenaz@/.test(document.querySelector('.text-body').textContent));
      await app.command('postaya göre say');
      await page.locator('#panel').waitFor();
      await app.command('hepsini maskele');
      await page.locator('#export').getByLabel('Dosya adı').fill('Özgenaz için');
      await app.fileMenu('Tabloyu bellekten sil');
      await app.press('Sil');
      await page.waitForFunction(() => document.body.classList.contains('empty'));
      const left = await page.evaluate(() => ({
        page: document.documentElement.outerHTML.match(/özgenaz|ozgenaz|tibet|gizli-liste/i)?.[0] ?? null,
        fields: [...document.querySelectorAll('input, textarea')].map(({ value }) => value).filter((value) => /özgenaz|gizli-liste/i.test(value)),
        stored: JSON.stringify([{ ...localStorage }, { ...sessionStorage }]).match(/özgenaz|gizli-liste/i)?.[0] ?? null,
        title: document.title,
        rail: document.querySelector('#rail').classList.contains('on'),
        status: document.querySelector('#status').checkVisibility(),
        download: document.querySelector('#download').disabled,
      }));
      assert.deepEqual(left, { page: null, fields: [], stored: null, title: 'Nihandar', rail: false, status: false, download: true });
      // Going back must not bring it back.
      await page.keyboard.press('Control+z');
      await app.command('hepsini maskele', { enter: false });
      assert.match(await app.text('#command-none'), /açık bir tabloda/);
      assert.equal(await page.locator('.grid-row').count(), 0);
      await page.locator('#grid-empty').getByRole('button', { name: 'Örnek veriyle dene' }).click();
      await page.waitForFunction(() => document.querySelectorAll('.grid-row').length > 5);
    }));
});
