import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createState, validateBackup } from '../core.mjs';

const line = (id, name, dueDay = null) => ({
  id,
  name,
  dueDay,
  planned: null,
  actual: null,
  rate: null,
  formula: null,
  source: null,
  countsAs: null,
});
const state = createState({ version: 2, profiles: [{ id: 'profile-1' }] });
state.months['2027-01|profile-1'] = {
  id: 'profile-1',
  name: 'Budget 1',
  groups: [
    { id: 'income', kind: 'income', name: 'Income', items: [line('salary', 'Salary')] },
    { id: 'bills', kind: 'bills', name: 'Bills', items: [line('power', 'Hydro', 6)] },
    {
      id: 'living',
      kind: 'living',
      name: 'Living',
      items: [line('dining', 'Dining'), line('unknown', 'Uncategorized')],
    },
  ],
  transactions: [
    { id: 'one', date: '2027-01-02', amount: 1800, itemId: 'dining', note: 'Cafe Market' },
    { id: 'two', date: '2027-01-02', amount: 1800, itemId: 'dining', note: 'CAFE MARKET' },
    { id: 'three', date: '2027-01-03', amount: 2399, itemId: 'unknown', note: 'Market' },
  ],
};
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
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-CA' });
  page.setDefaultTimeout(6500);
  page.on('pageerror', (error) => errors.push(error.message));
  await page.clock.setFixedTime(new Date(2027, 0, 10, 12));
  await page.addInitScript((text) => {
    if (!localStorage.getItem('ember-budget-v1')) localStorage.setItem('ember-budget-v1', text);
  }, fixture);
  const stored = () => page.evaluate(() => localStorage.getItem('ember-budget-v1'));
  await page.goto(base);
  const panel = page.locator('#weekly-review');
  const hit = (name) => panel.locator('[data-weekly="' + name + '"]').click();
  const back = async () => {
    await page.goBack();
    await panel.locator('h3').waitFor();
  };
  await panel.locator('summary').click();
  assert.match(await panel.innerText(), /4 to check/);
  assert.match(await panel.innerText(), /Past due/);
  await hit('open');
  await page.locator('[data-paid="power"]:focus').waitFor();
  await back();
  await hit('reviewed');
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 875 });
    assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth));
    await panel.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await panel.screenshot({
      path: 'output/weekly-review-' + width + '.png',
      animations: 'disabled',
    });
  }
  await hit('open');
  await page.locator('[data-edit="one"]:focus').waitFor();
  assert.equal(await page.locator('.transaction-row.weekly-match').count(), 2);
  await back();
  await hit('skip');
  assert.match(await panel.innerText(), /Check the category/);
  await hit('open');
  await page.locator('[data-edit="three"]:focus').waitFor();
  await back();
  await hit('reviewed');
  await hit('open');
  await page.locator('#secret:focus').waitFor();
  await back();
  await hit('skip');
  assert.match(await panel.innerText(), /2 reviewed · 2 skipped/);
  await hit('undo');
  assert.match(await panel.innerText(), /Back up your budget/);
  assert.equal(await stored(), fixture);
  await page.reload();
  await panel.locator('summary').click();
  assert.match(await panel.innerText(), /4 to check/);
  assert.equal(await stored(), fixture);
  assert.deepEqual(errors, []);
  console.log(
    'Weekly review passed at 320, 390, 1440px. All four review links, skip, undo, reload and unchanged ledger verified.',
  );
} finally {
  await browser?.close();
  server.kill();
}
