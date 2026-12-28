// First and repeated visits on a simulated phone and a slow line. Times depend on the machine and are only reported;
// the number of requests, and that a file chosen early waits for its reader, are checked.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { appHandler } from '../scripts/serve.mjs';
import { launch } from './support/chromium.mjs';
import { workbook } from './support/fixtures.mjs';

const rounds = Number(process.env.RUNS || 5);
assert.ok(Number.isSafeInteger(rounds) && rounds > 0);
const server = createServer(await appHandler());
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const url = `http://127.0.0.1:${server.address().port}/`;
const slow = { offline: false, latency: 120, downloadThroughput: 200000, uploadThroughput: 100000, connectionType: 'cellular4g' };
const median = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];

let browser;
const visits = { first: [], again: [] };
try {
  browser = await launch();
  for (let round = 0; round < rounds; round++) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      reducedMotion: 'no-preference',
      locale: 'tr-TR',
    });
    await context.addInitScript(() => {
      const look = () => {
        if (document.body && !document.body.classList.contains('starting') && document.querySelector('.grid-row'))
          performance.mark('ready');
        else requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    for (const kind of ['first', 'again']) {
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.emulateNetworkConditions', slow);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      await page.goto(url, { waitUntil: 'commit' });
      await page.waitForFunction(() => performance.getEntriesByName('ready').length > 0);
      if (!round && kind === 'first') {
        assert.equal(await page.evaluate(() => document.readyState), 'loading', 'the page works before it has arrived in full');
        await page.setInputFiles('#file-input', { name: 'kitap.xlsx', mimeType: '', buffer: workbook() });
        await page.waitForFunction(() => document.querySelector('#file-name').textContent.trim() === 'kitap.xlsx', null, { timeout: 30000 });
      }
      await page.waitForLoadState('load');
      const visit = await page.evaluate(() => {
        const entries = [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')];
        const sent = entries.filter((entry) => entry.transferSize > 0);
        return {
          ready: Math.round(performance.getEntriesByName('ready')[0].startTime),
          bytes: sent.reduce((sum, entry) => sum + entry.transferSize, 0),
          requests: sent.length,
        };
      });
      assert.equal(visit.requests, kind === 'first' ? 1 : 0);
      visits[kind].push(visit);
      await page.close();
    }
    await context.close();
  }
  for (const [kind, all] of Object.entries(visits))
    console.log(`${kind}: ${all[0].requests} request(s), ${all[0].bytes} bytes, usable after ${median(all.map((v) => v.ready))} ms`, all.map((v) => v.ready));
} finally {
  await browser?.close();
  server.close();
}
