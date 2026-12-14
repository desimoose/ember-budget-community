import { readFile } from 'node:fs/promises';
import { createState, getProfile, validateBackup, calculate } from '../core.mjs';
import { createPot } from '../ledger.mjs';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chromium } from 'playwright';

await mkdir('output', { recursive: true });
const server = process.env.EMBER_PROOF_URL
  ? null
  : spawn(process.execPath, ['server.mjs'], {
      env: { ...process.env, PORT: '0' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
let browser;
try {
  const base = server
    ? String((await once(server.stdout, 'data'))[0])
        .trim()
        .split(' ')
        .at(-1)
    : process.env.EMBER_PROOF_URL;
  browser = await chromium.launch(process.env.CI ? {} : { channel: 'msedge' });
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 850 }, locale: 'en-CA' });
    page.setDefaultTimeout(5000);
    await page.clock.setFixedTime(new Date(2027, 0, 1, 12));
    const go = async (view) => {
      await page.locator('nav [data-view=overview]:visible').first().waitFor();
      const primary = page.locator(`nav [data-view=${view}]:visible`).first();
      if (await primary.count()) return primary.click();
      await page.locator('.mobile-more-trigger:visible').click();
      return page.locator(`.mobile-more-sheet [data-view=${view}]`).click();
    };
    const seed = JSON.parse(await readFile('data/seed.json', 'utf8'));
    const s = createState(seed),
      p = getProfile(s, seed, s.selectedMonth, s.selectedProfile);
    p.groups[0].items[0].actual = 200000;
    p.groups[2].items[0].planned = 50000;
    createPot(s, p, 'Rainy day', 200000, 100000);
    p.transactions = [
      { id: 'tea', itemId: p.groups[5].items[0].id, date: '2027-01-01', amount: 455, note: 'Tea' },
    ];
    s.accounts = [{ id: 'a', profile: p.id, kind: 'asset', name: 'Chequing', opening: 400000 }];
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.addInitScript(
      (fixture) => {
        if (!localStorage.getItem('ember-budget-v1'))
          localStorage.setItem('ember-budget-v1', fixture);
        window.print = () => {
          window.report = document.querySelector('#saving-print').innerText;
          window.appHidden = document.querySelector('#app').offsetWidth === 0;
        };
      },
      JSON.stringify(validateBackup(s)),
    );
    await page.goto(base);
    await go('goals');
    const ledger = () => page.evaluate(() => localStorage.getItem('ember-budget-v1'));
    const original = await ledger();
    const cards = page.locator('.saving-cards');
    assert.match(await cards.innerText(), /2\.0 months/);
    assert.match(await cards.innerText(), /0\.45/);
    await page.locator('.saving-jar').waitFor();
    assert.equal((await page.locator('.saving-jar').boundingBox()).width, 38);
    assert.ok(await cards.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await page.screenshot({ path: `output/saving-${width}.png` });
    await cards.locator('summary').nth(1).click();
    await cards.locator('[data-challenge]').click();
    assert.equal(await page.locator('#new-pot [name=target]').inputValue(), '1378.00');
    await cards.locator('summary').last().click();
    await cards.locator('input').fill('20.33');
    await cards.getByText('Preview purchase').click();
    assert.equal(await page.locator('#payday [name=preview]').inputValue(), '20.33');
    await go('close');
    const close = page.locator('.saving-close');
    await close.locator('summary').click();
    await close.locator('select').selectOption('carry');
    await close.locator('input').fill('45.50');
    await close.getByText('Review next month').click();
    await close.locator('[data-cancel]').click();
    await page.emulateMedia({ media: 'print' });
    await page.locator('[data-summary]').evaluate((el) => el.click());
    assert.match(await page.evaluate(() => window.report), /Rainy day/);
    assert.ok(await page.evaluate(() => window.appHidden));
    await page.emulateMedia({ media: 'screen' });
    assert.equal(await ledger(), original);
    await close.getByText('Review next month').click();
    await close.locator('[data-apply]').click();
    assert.match(await close.innerText(), /45\.50 carried/);
    const result = JSON.parse(await ledger());
    assert.equal(calculate(result.months['2027-02|profile-1']).income, 4550);
    assert.deepEqual(
      result.months['2027-01|profile-1'],
      JSON.parse(original).months['2027-01|profile-1'],
    );
    await page.locator('[data-worth]').click();
    await page.locator('.net-worth').waitFor();
    await page
      .locator('#month-select:visible, #mobile-month-select:visible')
      .first()
      .selectOption('2027-02');
    await go('budget');
    assert.ok(await page.locator('#actual-carry-reserve').isDisabled());
    assert.equal(await page.locator('#planned-carry-reserve').inputValue(), '45.50');
    await go('transactions');
    await page.locator('#itemId').waitFor({ state: 'attached' });
    assert.equal(await page.locator('option[value="carry-reserve"]').count(), 0);
    assert.deepEqual(errors, []);
    console.log('PASS', width, 'savings, preview, cancel, print, carry-in and net worth');
    await page.close();
  }
} finally {
  await browser?.close();
  server?.kill();
}
