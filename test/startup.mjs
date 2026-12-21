// Reproducible cold and warm navigation on a simulated mobile connection.
// Timings are observations (hardware dependent). Request counts are assertions.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { chromium } from 'playwright-core';
import { studioHandler } from '../scripts/serve.mjs';

const rounds = Number(process.env.RUNS || 5);
assert.ok(Number.isSafeInteger(rounds) && rounds > 0);
const server = createServer(await studioHandler());
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const url = 'http://127.0.0.1:' + server.address().port + '/';
const data = { cold: [], warm: [] };
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' });
  for (let i = 0; i < rounds; i++) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      reducedMotion: 'no-preference',
      locale: 'tr-TR',
    });
    await context.addInitScript(() => {
      const frame = () => {
        const controls = ['#open', '#download'].every((id) => document.querySelector(id)?.onclick);
        const visible = ['.workspace', '.actions', '.intro'].every((selector) => {
          const el = document.querySelector(selector);
          return el && Number(getComputedStyle(el).opacity) > 0.99;
        });
        if (controls && visible && document.querySelector('tbody tr')) {
          performance.mark('studio-ready');
        } else requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
    for (const mode of ['cold', 'warm']) {
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      await cdp.send('Network.enable');
      if (mode === 'cold') await cdp.send('Network.clearBrowserCache');
      await cdp.send('Network.emulateNetworkConditions', {
        offline: false,
        latency: 120,
        downloadThroughput: 200000,
        uploadThroughput: 100000,
        connectionType: 'cellular4g',
      });
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      await page.goto(url);
      await page.waitForFunction(() => performance.getEntriesByName('studio-ready').length > 0);
      await page.evaluate(() => document.fonts.ready);
      const result = await page.evaluate(() => {
        const transfers = [
          ...performance.getEntriesByType('navigation'),
          ...performance.getEntriesByType('resource'),
        ].filter((e) => e.transferSize > 0);
        return {
          ms: Math.round(performance.getEntriesByName('studio-ready')[0].startTime),
          bytes: transfers.reduce((n, e) => n + e.transferSize, 0),
          requests: transfers.length,
        };
      });
      assert.equal(result.requests, mode === 'cold' ? 1 : 0);
      data[mode].push(result);
      await page.close();
    }
    await context.close();
  }
  for (const [mode, results] of Object.entries(data)) {
    const sorted = results.map((x) => x.ms).sort((a, b) => a - b);
    const median = (sorted[Math.floor(rounds / 2)] + sorted[Math.floor((rounds - 1) / 2)]) / 2;
    console.log(
      mode,
      results[0].requests + ' network transfer(s), ' + results[0].bytes + ' bytes, ' + median + ' ms median',
      sorted,
    );
  }
} finally {
  await browser?.close();
  server.close();
}
