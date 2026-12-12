import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { buildLedger } from './build-ledger.mjs';

const root = await buildLedger();
console.log('Standalone folder', root);
const files = new Set(JSON.parse(await readFile(join(root, 'assets.json'), 'utf8')));
const types = {
  '.txt': 'text/plain',
  '.html': 'text/html',
  '.css': 'text/css',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};
const policy = (await readFile(join(root, '_headers'), 'utf8')).match(
  /Content-Security-Policy: (.*)/,
)[1];
const unexpected = [];
const server = createServer(async (req, res) => {
  const name = req.url === '/' ? 'index.html' : req.url.slice(1);
  if (!files.has(name) || req.method !== 'GET') {
    unexpected.push(req.url);
    res.writeHead(404);
    res.end();
    return;
  }
  res.writeHead(200, { 'Content-Type': types[extname(name)], 'Content-Security-Policy': policy });
  res.end(await readFile(join(root, name)));
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  browser = await chromium.launch(process.env.CI ? {} : { channel: 'msedge' });
  const context = await browser.newContext();
  context.on('request', (req) => {
    if (!req.url().startsWith(origin + '/') || req.method() !== 'GET' || req.postData())
      unexpected.push(req.url());
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', (e) => unexpected.push(e.message));
  await page.goto(origin);
  const bills = page.locator('nav [data-view=bills]:visible').first();
  await bills.click();
  await page.locator('#add-category').click();
  await page.locator('#category-form [name=name]').fill('Fictional water bill');
  await page.locator('#category-form [name=dueDay]').fill('15');
  await page.locator('#category-form [type=submit]').click();
  await page.locator('.bill-row').filter({ hasText: 'Fictional water bill' }).waitFor();

  await page.locator('nav [data-view=overview]:visible').first().click();
  await page.locator('#protect-ledger').click();
  const master = 'fictional standalone water bill proof';
  const pass = await page.locator('#safety-code').textContent();
  await page.fill('[name=master]', master);
  await page.fill('[name=repeat]', master);
  await page.fill('[name=confirm]', pass);
  await page.click('.ledger-lock [type=submit]');
  await page.locator('.ledger-lock [name=secret]').waitFor({ timeout: 25000 });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await page.fill('.ledger-lock [name=secret]', master);
  await page.click('.ledger-lock [type=submit]');
  await bills.click();
  await page.locator('.bill-row').filter({ hasText: 'Fictional water bill' }).waitFor();
  assert.deepEqual(unexpected, []);
  console.log(
    'PASS standalone ledger encrypted a bill, unlocked offline and only requested local app assets',
  );
} finally {
  await browser?.close();
  server.close();
}
