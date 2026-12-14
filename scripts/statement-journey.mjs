import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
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
    page.setDefaultTimeout(15000);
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
  await go('accounts');
  for (const [name, opening] of [
    ['Chequing', '1000'],
    ['Savings', '200'],
  ]) {
    const form = page.locator('form[data-action="add-account"]');
    await form.locator('[name=name]').fill(name);
    await form.locator('[name=opening]').fill(opening);
    await form.locator('button[type=submit]').click();
  }
  await go('budget');
  await page.locator('#actual-bills-35').fill('50');
  await page.locator('#actual-bills-35').press('Tab');
  await go('import');
  const codes = {};
  for (const name of ['Chequing', 'Savings']) {
    await page.locator('#statement-account').selectOption({ label: name });
    codes[name] = await page.locator('#statement-account').inputValue();
  }
  await go('accounts');
  const transfer = page.locator('[data-action="create-transfer"]');
  await transfer.locator('[name=fromAccountId]').selectOption(codes.Chequing);
  await transfer.locator('[name=toAccountId]').selectOption(codes.Savings);
  await transfer.locator('[name=amount]').fill('300');
  await transfer.locator('[name=date]').fill('2027-01-14');
  await transfer.locator('[name=note]').fill('Transfer');
  await transfer.locator('[type=submit]').click();
  const capture = async (name, selector) => {
    if (process.argv.includes('--capture'))
      await page.locator(selector).screenshot({ path: 'help/' + name + '.png' });
  };
  async function review(name, replay = false) {
    await go('import');
    await page.locator('#statement-account').selectOption(codes[name]);
    const csv =
      'Date,Description,Amount\n2027-01-08,Market,-50.00\n2027-01-14,Transfer,' +
      (name === 'Chequing' ? '-300.00' : '300.00');
    await page
      .locator('#statement-csv-file')
      .setInputFiles({ name: 'January.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await page.waitForFunction(() =>
      document.querySelector('#statement-csv-text')?.value.includes('Market'),
    );
    await page.locator('#statement-parse').click();
    const rows = page.locator('.statement-row');
    assert.equal(await rows.count(), 2);
    if (replay) {
      assert.equal(await rows.filter({ hasText: 'Already reviewed' }).count(), 2);
    } else {
      await rows
        .first()
        .locator('.statement-decision')
        .selectOption(name === 'Chequing' ? 'manual-total' : 'new');
      await rows.first().locator('.statement-category').selectOption({ label: 'Bills · Grocery' });
      assert.match(await rows.first().innerText(), name === 'Chequing' ? /50\.00/ : /100\.00/);
      assert.equal(await rows.nth(1).locator('.statement-decision').inputValue(), 'link');
      assert.match(await rows.nth(1).locator('.statement-target').inputValue(), /^transfer:/);
      if (name === 'Chequing') await capture('statement-match', '#statement-preview');
    }
    await page.locator('#statement-confirm').click();
    await page.waitForFunction(() =>
      document.querySelector('#save-status')?.textContent.includes('Statement decisions saved'),
    );
  }
  await review('Chequing');
  await review('Savings');
  const checkAccounts = async () => {
    await go('accounts');
    for (const [name, value] of [
      ['Chequing', '650.00'],
      ['Savings', '450.00'],
    ]) {
      const cells = page
        .locator('.accounts-screen tbody tr')
        .filter({ has: page.getByRole('cell', { name, exact: true }) })
        .first()
        .locator('td');
      assert.ok((await cells.nth(3).innerText()).includes(value));
    }
    assert.match(await page.locator('.accounts-screen .big').first().innerText(), /1,100\.00/);
    await go('budget');
    assert.equal(await page.locator('#actual-bills-35').inputValue(), '100.00');
  };
  await checkAccounts();
  await go('close');
  for (const [name, ending] of [
    ['Chequing', '650'],
    ['Savings', '450'],
  ]) {
    const f = page.locator('form[data-reconcile="' + codes[name] + '"]');
    const boxes = f.locator('[name=clearedIds]');
    assert.equal(await boxes.count(), 2);
    await f.locator('[name=ending]').fill(ending);
    await boxes.first().uncheck();
    assert.match(await f.locator('.statement-difference').innerText(), /Difference .*50\.00/);
    await f.locator('[type=submit]').click();
    assert.equal(await f.locator('.saved-statement').count(), 0);
    await boxes.first().check();
    await f.locator('[type=submit]').click();
    await f.locator('.saved-statement').waitFor();
  }
  await capture('account-reconciled', '#account-statements');
  const snapshot = () => page.evaluate(() => JSON.parse(localStorage.getItem('ember-budget-v1')));
  const before = await snapshot();
  await review('Chequing', true);
  await review('Savings', true);
  assert.deepEqual(await snapshot(), before);
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, {
    timeout: 30000,
  });
  await context.setOffline(true);
  await page.reload();
  await checkAccounts();
  await go('help');
  const screenshots = page.locator('.manual img');
  assert.equal(await screenshots.count(), 12);
  await screenshots.evaluateAll(async (images) => {
    for (const image of images) {
      await image.decode();
      if (
        image.closest('a')?.href !== image.src ||
        !image.src.startsWith(new URL('./help/', location.href).href)
      )
        throw Error('Help image outside this app: ' + image.src);
    }
  });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await go('settings');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#backup-json').click(),
  ]);
  const backup = await readFile(await download.path());
  assert.deepEqual(JSON.parse(backup.toString()).months, before.months);
  await context.close();
  context = await browser.newContext(settings);
  page = await context.newPage();
  observe();
  await page.goto(base);
  await page.locator('.content h1').first().waitFor();
  await go('settings');
  await page
    .locator('#restore-file')
    .setInputFiles({ name: 'ember-backup.json', mimeType: 'application/json', buffer: backup });
  await page.waitForSelector('[data-testid=remaining]');
  assert.deepEqual((await snapshot()).months, before.months);
  await checkAccounts();
  await review('Chequing', true);
  await review('Savings', true);
  assert.deepEqual(errors, []);
  console.log(
    'PASS ' +
      (device || 'desktop') +
      ' Chequing $650, Savings $450, combined $1,100, spending $100; $50 discrepancy, re-import, offline Help, full JSON download and fresh restore.',
  );
} finally {
  await browser?.close();
  server?.kill();
}
