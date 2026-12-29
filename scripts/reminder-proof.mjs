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
  const itemId = await row.locator('[data-paid]').getAttribute('data-paid');
  await go('budget');
  const planned = page.locator('#planned-' + itemId);
  await planned.fill('50');
  await planned.blur();
  await go('bills');
  await row.locator('summary').click();
  await row.locator('[name=amount]').fill('50');
  await row.locator('[data-payment] button').click();
  assert.equal(await row.locator('[data-paid]').getAttribute('aria-pressed'), 'true');
  await go('transactions');
  // Remove waits in the row's own menu.
  await page.getByRole('button', { name: /^More actions for/ }).first().click();
  await page.locator('[data-remove]').first().click();
  await go('overview');
  await alert.waitFor();
  await go('transactions');
  await page.locator('#undo-activity').click();
  await go('overview');
  assert.equal(await alert.count(), 0);
  await go('bills');
  await row.locator('[data-paid]').click();
  await go('overview');
  await alert.waitFor();
  await alert.click();
  await row.locator('[data-edit-schedule]').click();
  const lead = page.locator('#schedule [name=reminderDays]');
  assert.equal(await lead.inputValue(), '3');
  await lead.selectOption('');
  await page.locator('#schedule button').click();
  await go('overview');
  assert.equal(await alert.count(), 0);
  await go('settings');
  await page.locator('#checkpoint-label').fill('Before move');
  await page.locator('#checkpoint').click();
  await page
    .locator('#history option')
    .filter({ hasText: 'Before move' })
    .first()
    .waitFor({ state: 'attached' });
  await page.evaluate(() => {
    window.showSaveFilePicker = undefined;
    window.showOpenFilePicker = undefined;
  });
  const secret = page.locator('#secret');
  // A backup the browser could not start must never be reported, or remembered, as a backup.
  const lastBackup = () => page.locator('#transfer').innerText();
  await page.evaluate(() => {
    window.realURL = URL.createObjectURL;
    URL.createObjectURL = () => {
      throw Error('Simulated download failure');
    };
  });
  await secret.fill('private-fictional-test');
  await page.locator('#send').click();
  await page.getByText('Simulated download failure').first().waitFor();
  assert.doesNotMatch(await lastBackup(), /requested|written/);
  await page.evaluate(() => (URL.createObjectURL = window.realURL));
  await secret.fill('private-fictional-test');
  const download = page.waitForEvent('download');
  await page.locator('#send').click();
  const file = await (await download).path();
  await page.locator('#transfer').filter({ hasText: 'download requested' }).waitFor();
  await secret.fill('wrong-example-password');
  await page.locator('#encrypted').setInputFiles(file);
  await page.locator('#transfer').filter({ hasText: 'Check your passphrase' }).waitFor();
  assert.equal(await page.locator('#encrypted').inputValue(), '');
  await secret.fill('private-fictional-test');
  await page.locator('#encrypted').setInputFiles(file);
  await page.locator('#bill-reminders').waitFor({ state: 'attached' });
  console.log('PASS payment removal, undo, immediate checkpoint, encrypted backup and retry');
  assert.deepEqual(errors, []);
  console.log('PASS', device || 'desktop', 'add, reload, reminder, payment, undo and disable');
} finally {
  await browser?.close();
  server?.kill();
}
