import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createState, validateBackup } from '../core.mjs';

const line = (id, name, planned, actual) => ({
  id,
  name,
  planned,
  actual,
  dueDay: null,
  rate: null,
  formula: null,
  source: null,
  countsAs: null,
});
const state = createState({ version: 2, profiles: [{ id: 'profile-1' }] });
const month = {
  id: 'profile-1',
  name: 'Budget 1',
  groups: [
    {
      id: 'income',
      name: 'Income',
      kind: 'income',
      items: [line('salary', 'Salary', 500000, 500000)],
    },
    {
      id: 'living',
      name: 'Living',
      kind: 'living',
      items: [line('dining', 'Dining & tea', 10000, 12500), line('bus', 'Transit', 6000, 2500)],
    },
  ],
};
state.months['2027-01|profile-1'] = month;
const previous = structuredClone(month);
previous.groups[1].items[0].actual = 7500;
state.months['2026-12|profile-1'] = previous;
const fixture = JSON.stringify(validateBackup(state));
const server = spawn(process.execPath, ['server.mjs'], {
  env: { ...process.env, PORT: '0' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
let browser;
try {
  const base = String((await once(server.stdout, 'data'))[0])
    .trim()
    .split(' ')
    .at(-1);
  browser = await chromium.launch(process.env.CI ? {} : { channel: 'msedge' });
  await mkdir('output', { recursive: true });
  const errors = [];
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'en-CA',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6500);
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript((text) => {
    if (!localStorage.getItem('ember-budget-v1')) localStorage.setItem('ember-budget-v1', text);
    window.print = () => {
      const table = document.querySelector('#sheet-print');
      window.printCapture = {
        rows: table.tBodies[0].rows.length,
        visible: table.offsetWidth > 0,
        appHidden: document.querySelector('#app').offsetWidth === 0,
      };
    };
  }, fixture);

  await page.goto(base);
  const one = (s) => page.locator(s).first(),
    click = (s) => one(s).click();
  const go = (v) => click('nav [data-view="' + v + '"]:visible');
  for (const width of [390, 320, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    for (const view of ['overview', 'budget', 'transactions', 'goals', 'bills']) {
      await go(view);
      await page.evaluate(() => document.fonts.ready);
      if (view === 'overview') {
        await page.waitForTimeout(500);
        if (width === 390) {
          await click('.hero-summary summary');
          await page
            .locator('.hero-summary')
            .screenshot({ path: 'output/assign.png', animations: 'disabled' });
          await click('.hero-summary summary');
        }
        await page.screenshot({ path: 'output/focus-home-' + width + '.png' });
        // The totals cards live in the closed Month details section.
        await click('.month-details > summary');
        await click('.metric-card summary');
        assert.ok(await one('.metric-card .detail-body14').isVisible());
        await click('#hide14');
        await click('.curtain14 .save14');
      }
      assert.deepEqual(errors, []);
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        view + ' ' + width,
      );
    }
  }
  await go('budget');
  await click('.fold14');
  assert.equal(await one('.fold14').getAttribute('aria-expanded'), 'false');
  await click('.fold14');
  await click('[data-row=dining] .star14');
  await page.fill('dialog textarea', 'coffee shop');
  await page.check('dialog [name=star]');
  await click('dialog .save14');
  await click('.mobile-more-trigger');
  await page.check('#resume14');
  await page.keyboard.press('Escape');
  await page.reload();
  await page.waitForSelector('.star14');
  await click('#find14');
  await page.fill('dialog input', 'coffee shop');
  await click('[data-match]');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'planned-dining');
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'planned-bus');
  await page.fill('#planned-dining', '135');
  await page.keyboard.press('Tab');
  await click('.undo14');
  assert.equal(parseFloat(await page.inputValue('#planned-dining')), 100);
  assert.equal(await one('[data-row=dining] .star14').innerText(), '★');
  assert.deepEqual(errors, []);

  await page.fill('#planned-dining', '200');
  await page.keyboard.press('Tab');
  await page.waitForSelector('.undo14');
  await click('#hide14');
  const other = await page.context().newPage();
  await other.goto(base);
  await other.evaluate(() => {
    const key = 'ember-budget-v1';
    const s = JSON.parse(localStorage.getItem(key));
    s.months['2027-01|profile-1'].groups[1].items[0].planned = 20500;
    localStorage.setItem(key, JSON.stringify(s));
  });
  await page.waitForFunction(
    () => parseFloat(document.querySelector('#planned-dining')?.value) === 205,
  );
  assert.ok(
    await one('.curtain14').isVisible(),
    'Balances must remain hidden across a storage event',
  );
  await click('.curtain14 .save14');
  assert.equal(await page.locator('.undo14').count(), 0);
  await go('overview');
  await click('.hero-summary summary');
  assert.ok(await one('.hero-summary .detail-body14').isVisible());
  await click('.money10 summary');
  assert.ok(await one('.money10 ul').isVisible());
  for (const dest of ['year', 'accounts', 'insights', 'import', 'close', 'settings', 'help']) {
    await click('.mobile-more-trigger');
    await click('.more-destinations [data-view="' + dest + '"]');
    assert.deepEqual(errors, []);
  }
  await go('overview');
  await click('[data-quick]');
  await click('[aria-label="Favourite categories"] [data-category=dining]');
  await page.fill('#quick-amount', '3.25');
  await page.fill('.quick-form [name=note]', 'Morning coffee');
  await click('.quick-save');
  await click('.quick-repeat');
  assert.equal(parseFloat(await page.inputValue('#quick-amount')), 3.25);
  page.on('dialog', (d) => d.accept());
  await click('.quick-save');
  const count = () =>
    page.evaluate(
      () =>
        JSON.parse(localStorage.getItem('ember-budget-v1')).months['2027-01|profile-1'].transactions
          .length,
    );
  assert.equal(await count(), 2);
  await click('.quick-undo');
  assert.equal(await count(), 1);
  await click('.quick-close');
  await click('#find14');
  await page.fill('dialog input', 'Morning coffee');
  await click('[data-match]');
  assert.ok(await page.locator('[data-txn-id]').count());
  assert.deepEqual(errors, []);
  console.log('Focus passed');
} finally {
  await browser?.close();
  server.kill();
}
