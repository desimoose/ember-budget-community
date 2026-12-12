import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

import { chromium, webkit, devices } from 'playwright';

let base = process.env.EMBER_PROOF_URL;
const device = process.env.EMBER_DEVICE;
const server = process.env.EMBER_PROOF_URL
  ? null
  : spawn(process.execPath, ['server.mjs'], {
      env: { ...process.env, PORT: '0' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
let browser;
try {
  if (server) {
    const [line] = await once(server.stdout, 'data');
    base = String(line).trim().split(' ').at(-1);
  }
  browser =
    device === 'iphone'
      ? await webkit.launch()
      : await chromium.launch(process.env.CI ? {} : { channel: 'msedge' });
  const settings = {
    ...(device
      ? devices[device === 'iphone' ? 'iPhone 13' : 'Pixel 7']
      : { viewport: { width: 1440, height: 1050 } }),
    acceptDownloads: true,
    locale: 'en-CA',
  };
  let context = await browser.newContext(settings);
  let page = await context.newPage();
  const errors = [];
  const observe = () => {
    page.setDefaultTimeout(6500);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('dialog', (d) => d.accept());
  };
  observe();
  const go = async (name) => {
    await page.locator('nav [data-view=overview]:visible').first().waitFor();
    const primary = page.locator(`nav [data-view="${name}"]:visible`).first();
    if (await primary.count()) return primary.click();
    await page.locator('.mobile-more-trigger:visible').click();
    return page.locator(`.mobile-more-sheet [data-view="${name}"]`).click();
  };
  await page.goto(base);
  const one = 'example cold pond crimson fruit';
  const two = 'replacement glacier tall field';
  const loc = (q) => page.locator(q).first();
  const submit = async () => loc('.ledger-lock [type=submit]').click();
  const prompt = () => loc('.ledger-lock [name=secret]').waitFor({ timeout: 20000 });
  async function configure(phrase) {
    const pass = await loc('#safety-code').innerText();
    await loc('.ledger-lock [name=master]').fill(phrase);
    await loc('.ledger-lock [name=repeat]').fill(phrase);
    await loc('.ledger-lock [name=confirm]').fill(pass);
    await submit();
    await prompt();
    return pass;
  }
  async function enter(phrase, fail = false) {
    await prompt();
    await loc('.ledger-lock [name=secret]').fill(phrase);
    await submit();
    if (fail) {
      await page.getByText(/Could not unlock/).waitFor({ timeout: 16000 });
      return;
    }
    await loc('#lock-now').waitFor({ timeout: 20000 });
  }
  async function check(pass) {
    const data = await page.evaluate(async () => {
      const req = globalThis.indexedDB.open('ember-recovery');
      const history = await new Promise((resolve, reject) => {
        req.onsuccess = () => {
          const q = req.result.transaction('copies').objectStore('copies').getAll();
          q.onsuccess = () => resolve(q.result);
          q.onerror = reject;
        };
        req.onerror = reject;
      });
      req.result.close();
      return { saved: localStorage.getItem('ember-budget-v1'), history };
    });
    assert.equal(JSON.parse(data.saved).emberVault, 1);
    assert.ok(!JSON.parse(data.saved).pending);
    assert.ok(data.history.length > 0 && data.history.every((x) => x.sealed && !x.raw && !x.label));
    for (const text of ['Fictional glacier card', 'Private checkpoint', one, two, pass])
      assert.ok(!JSON.stringify(data).includes(text));
  }
  await go('bills');
  await loc('#add-category').click();
  await loc('#category-form [name=name]').fill('Fictional glacier card');
  await loc('#category-form [name=dueDay]').fill('16');
  await loc('#category-form [type=submit]').click();
  await go('settings');
  await loc('#checkpoint-label').fill('Private checkpoint');
  await loc('#checkpoint').click();
  const history = () =>
    page
      .locator('#history option')
      .filter({ hasText: 'Private checkpoint' })
      .first()
      .waitFor({ state: 'attached' });
  await history();
  await loc('#protect-ledger').click();
  if (!device) {
    // Simulate shutdown after the authenticated envelope is committed,
    // before the checkpoint conversion can begin.
    await page.evaluate(() => {
      const open = globalThis.IDBDatabase.prototype.transaction;
      globalThis.IDBDatabase.prototype.transaction = function (...args) {
        if (this.name === 'ember-recovery' && args[1] === 'readwrite')
          throw Error('Simulated storage interruption');
        return open.apply(this, args);
      };
    });
  }
  const pass = await configure(one);
  if (!device) await page.getByText(/Protection of backup history is incomplete/).waitFor();
  else await check(pass);
  assert.equal(await page.locator('.content').count(), 0);
  await enter('incorrect test master phrase', true);
  await enter(one);
  await check(pass);
  await go('bills');
  await page.locator('.bill-name').filter({ hasText: 'Fictional glacier card' }).first().waitFor();
  await go('settings');
  await history();
  await loc('#currency-select').selectOption('GBP');
  await check(pass);
  if (!device) {
    const second = await context.newPage();
    await second.goto(base);
    await second.locator('.ledger-lock [name=secret]').fill(one);
    await second.locator('.ledger-lock [type=submit]').click();
    await second.locator('#lock-now').waitFor();
    await loc('#lock-now').click();
    await prompt();
    await second.locator('.ledger-lock [name=secret]').waitFor();
    await second.close();
    console.log('PASS interrupted history migration resumed and manual lock reached second tab');
  } else {
    await loc('#lock-now').click();
    await prompt();
  }
  await loc('.ledger-lock [data-other]').click();
  await loc('.ledger-lock [name=secret]').fill(pass);
  await submit();
  await loc('#safety-code').waitFor();
  const next = await configure(two);
  assert.notEqual(pass, next);
  await check(next);
  await enter(one, true);
  await loc('.ledger-lock [data-other]').click();
  await enter(pass, true);
  await loc('.ledger-lock [data-other]').click();
  await enter(two);
  await go('settings');
  await history();
  assert.equal(await loc('#currency-select').inputValue(), 'GBP');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.clock.install();
  await context.setOffline(true);
  await page.reload();
  await enter(two);
  await go('bills');
  await page.locator('.bill-name').filter({ hasText: 'Fictional glacier card' }).first().waitFor();
  await page.clock.fastForward(310000);
  await prompt();
  assert.deepEqual(errors, []);
  console.log(
    'PASS',
    device || 'desktop',
    'ledger and checkpoint migration, unlock, bad keys, recovery rotation, edits, offline unlock, idle lock',
  );
} finally {
  await browser?.close();
  server?.kill();
}
