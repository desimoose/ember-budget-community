import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createState, getProfile, validateBackup } from '../core.mjs';
import seed from '../data/seed.json' with { type: 'json' };

const s = createState(seed);
const profile = s.selectedProfile;
const m = getProfile(s, seed, '2027-01', profile);
const bills = m.groups.find((g) => g.id === 'bills').items;
for (const g of m.groups) for (const line of g.items) line.dueDay = null;
s.accounts = [
  { profile, id: 'a', name: 'Chequing', opening: 110000, kind: 'asset' },
  { profile, id: 'b', name: 'Savings', opening: 45000, kind: 'asset' },
];
s.schedules = ['Rent', 'Hydro'].map((name, i) => {
  bills[i].name = name;
  return {
    itemId: bills[i].id,
    accountId: 'a',
    profile,
    amount: i ? 8500 : 70000,
    day: i ? 6 : 3,
    active: [1],
  };
});
validateBackup(structuredClone(s));
await mkdir('output', { recursive: true });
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
  const errors = [];
  for (const width of [390, 1440]) {
    const page = await browser.newPage({
      viewport: { width, height: 900 },
      locale: 'en-CA',
      reducedMotion: 'reduce',
    });
    page.on('pageerror', (e) => errors.push(e.message));
    page.setDefaultTimeout(5500);
    await page.clock.setFixedTime(new Date(2027, 0, 1, 12));
    await page.addInitScript(
      (state) => localStorage.setItem('ember-budget-v1', JSON.stringify(state)),
      s,
    );
    await page.goto(base);
    const card = page.locator('#payday');
    await card.locator('summary').click();
    const saved = () => page.evaluate(() => localStorage.getItem('ember-budget-v1'));
    const before = await saved();
    const fill = (name, value) => card.locator('[name=' + name + ']').fill(value);
    await fill('until', '2027-01-10');
    await fill('cushion', '200');
    const run = async () => {
      await card.locator('button.primary').click();
      return card.locator('.pd-output').innerText();
    };
    assert.match(await run(), /115\.00\s+above/);
    await fill('preview', '150');
    await fill('on', '2027-01-02');
    assert.match(await run(), /35\.00\s+below/);
    assert.match(await card.innerText(), /165\.00 on Jan 6/);
    assert.ok(
      await card.evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth + 1 &&
          el.getBoundingClientRect().right <= innerWidth + 1,
      ),
    );
    await card.locator('.pd-output').screenshot({
      style: '.mobile-bottom-nav,.topbar{visibility:hidden!important}',
      animations: 'disabled',
      path: 'output/payday-' + width + '.png',
    });
    await card.locator('[data-clear]').click();
    assert.match(await card.innerText(), /115\.00\s+above/);
    await card.locator('select').selectOption('b');
    assert.match(await run(), /250\.00\s+above/);
    assert.equal(await saved(), before);
    await page.locator('#weekly-review summary').click();
    await page.locator('#weekly-review').screenshot({
      style: '.mobile-bottom-nav,.topbar{visibility:hidden!important}',
      animations: 'disabled',
      path: 'output/review-' + width + '.png',
    });
    await page.evaluate(() => window.emberNavigate('bills'));
    await page.locator('#add-category').click();
    const dialog = page.locator('#category-form');
    const field = (name) => dialog.locator('[name=' + name + ']');
    for (const label of [
      'Charitable giving',
      'Family support',
      'Insurance premium',
      'Loan repayment',
      'EMI (monthly instalment)',
    ]) {
      await field('commitment').selectOption({ label });
      assert.equal(await field('name').inputValue(), label);
    }
    await field('dueDay').fill('8');
    await field('amount').fill('180');
    await field('accountId').selectOption('a');
    await field('endMonth').fill('2027-06');
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await dialog.locator('[type=submit]').click();
    await dialog.waitFor({ state: 'detached' });
    const rule = JSON.parse(await saved()).schedules.find((r) => r.amount === 18000);
    assert.deepEqual(
      [rule.startMonth, rule.endMonth, rule.accountId, rule.active.length],
      ['2027-01', '2027-06', 'a', 12],
    );
    await page.evaluate(() => window.emberNavigate('overview'));
    await card.locator('summary').click();
    await fill('until', '2027-01-10');
    assert.match(await run(), /135\.00/);
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log(
    '390 and 1440 px: $115 cushion margin, $35 shortfall, clear, separate savings and unchanged storage passed.',
  );
} finally {
  await browser?.close();
  server.kill();
}
