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
  await page.clock.setFixedTime(new Date(2027, 0, 12, 12));
  await page.goto(base);
  await page.locator('.content h1').first().waitFor();
  assert.equal(
    await page.locator('.sidebar').isVisible(),
    await page.evaluate(() => innerWidth > 900),
    'desktop sidebar matches viewport',
  );
  assert.equal(
    await page.locator('.mobile-bottom-nav').isVisible(),
    await page.evaluate(() => innerWidth <= 900),
    'mobile navigation matches viewport',
  );
  await page.locator('#mobile-month-select:visible, #month-select:visible').first().waitFor();
  const year = page.locator('#mobile-year-select:visible, #year-select:visible').first();
  if (await year.count()) await year.selectOption('2027');
  await page
    .locator('#mobile-month-select:visible, #month-select:visible')
    .first()
    .selectOption('2027-01');
  await go('bills');
  await page.locator('#add-category').click();
  const dialog = page.locator('#category-form');
  await dialog.locator('[name=name]').fill('Test Visa');
  await dialog.locator('[name=dueDay]').fill('15');
  await dialog.locator('[name=reminderDays]').selectOption('3');
  await dialog.locator('[type=submit]').click();
  const row = page.locator('.bill-row').filter({ hasText: 'Test Visa' });
  await row.waitFor();
  assert.ok(await row.boundingBox().then((b) => b.x + b.width <= settings.viewport.width + 1));
  await page.reload();
  await go('overview');
  const alert = page.locator('[data-reminder-month]').filter({ hasText: 'Test Visa' });
  await alert.getByText('Due in 3 days', { exact: false }).waitFor();
  await alert.click();
  await row.locator('[data-paid]').click();
  await go('overview');
  assert.equal(await alert.count(), 0);
  await go('bills');
  await row.locator('[data-paid]').click();
  await row.locator('[data-edit-schedule]').click();
  const lead = page.locator('#schedule [name=reminderDays]');
  assert.equal(await lead.inputValue(), '3');
  await lead.selectOption('');
  await page.locator('#schedule button').click();
  await go('overview');
  assert.equal(await alert.count(), 0);
  assert.deepEqual(errors, []);
  console.log('PASS', device || 'desktop', 'add, reload, reminder, payment, undo and disable');
} finally {
  await browser?.close();
  server?.kill();
}
