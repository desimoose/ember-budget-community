import { chromium, webkit, devices } from 'playwright';
import assert from 'node:assert/strict';
const base = process.env.EMBER_PROOF_URL || 'http://127.0.0.1:4278/';
for (const [engine, model] of [
  [chromium, 'Pixel 7'],
  [webkit, 'iPhone 13'],
]) {
  const browser = await engine.launch(engine === chromium ? { channel: 'msedge' } : {});
  try {
    const page = await browser.newPage({
      ...devices[model],
      locale: 'en-CA',
      colorScheme: 'light',
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.setDefaultTimeout(5500);
    const click = (sel) => page.locator(sel).first().click();
    const view = (v) => click('.mobile-bottom-nav [data-view=' + v + ']');
    const more = async (v) => {
      await click('.mobile-more-trigger');
      await click('.more-destinations [data-view=' + v + ']');
    };
    const data = () => page.evaluate(() => JSON.parse(localStorage.getItem('ember-budget-v1')));
    const save = async (n) => {
      await page.waitForTimeout(380);
      if (process.argv.includes('--capture') && engine === chromium)
        await page.screenshot({ path: n, scale: 'css' });
    };
    await page.goto(base);
    await page.waitForSelector('#start-plan');
    const start = Date.now();
    await page.fill('[name=income]', '3000');
    await page.fill('[name=food]', '400');
    await page.fill('[name=save]', '200');
    await click('#start-plan button');
    await page.waitForSelector('.daily10');
    const elapsed = Date.now() - start;
    const before = await data(),
      key = before.selectedMonth + '|profile-1';
    assert.equal(before.months[key].groups[0].items[0].planned, 300000);
    await view('budget');
    await page.fill('#planned-income-4', '3100');
    await page.press('#planned-income-4', 'Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'actual-income-4');
    await page.goBack();
    await page.waitForSelector('.daily10');
    const t = Date.now();
    await click('[data-quick]');
    await page.fill('#quick-amount', '12.50');
    await save('help/quick.png');
    await click('.quick-save');
    await page.waitForFunction(() =>
      document.querySelector('.quick-status')?.textContent.includes('Saved'),
    );
    const speed = Date.now() - t;
    assert.equal((await data()).months[key].transactions[0].amount, 1250);
    assert.match(await page.locator('.money10>strong').innerText(), /387[.,]50/);
    await click('.quick-repeat');
    await click('.quick-save');
    assert.equal((await data()).months[key].transactions.length, 2);
    await click('.quick-undo');
    assert.equal((await data()).months[key].transactions.length, 1);
    await click('.quick-close');
    await more('settings');
    await page.selectOption('#theme10', 'dark');
    await page.check('#remind10');
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
    await page.selectOption('#theme10', 'light');
    const real = await data();
    await page.goto(base + '?demo=1');
    await page.waitForSelector('.demo10');
    await save('site/app-preview.png');
    await click('[data-quick]');
    await click('[data-mode=bill]');
    await page.selectOption('.quick-form select[name=itemId]', 'bills-23');
    await page.fill('#quick-amount', '25');
    await click('.quick-save');
    assert.match(await page.locator('.due10').innerText(), /60[.,]00/);
    await click('.quick-undo');
    await click('.quick-close');

    await click('[data-quick]');
    await click('[data-mode=transfer]');
    await page.fill('#quick-amount', '15');
    await click('.quick-save');
    await page.waitForFunction(() =>
      document.querySelector('.quick-status')?.textContent.includes('Saved'),
    );
    await click('.quick-undo');
    assert.match(await page.locator('.quick-status').innerText(), /undone/);
    await click('.quick-close');
    await more('help');
    await view('overview');
    assert.match(page.url(), /demo=1/);
    await click('.demo10 a');
    await page.waitForSelector('.daily10');
    assert.deepEqual(await data(), real);
    await more('settings');
    await save('help/recovery.png');
    assert.deepEqual(errors, []);
    console.log(
      'PASS',
      model,
      'setup ms',
      elapsed,
      'expense ms',
      speed,
      'focus, Back, amount, repeat, undo, demo transfer, isolated exit and theme',
    );
  } finally {
    await browser.close();
  }
}
