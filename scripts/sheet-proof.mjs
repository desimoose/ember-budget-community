import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile } from 'node:fs/promises';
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
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'en-CA' });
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
  await page.locator('.nav-item[data-view="budget"]').click();
  const panel = page.locator('.sheet-tools');
  await panel.locator(':scope > summary').click();
  await page.locator('#sheet-compare').check();
  assert.match(
    await page.locator('[data-row="dining"] .sheet-previous').innerText(),
    /December 2026.*75\.00.*50\.00/,
  );
  assert.match(await page.locator('[data-row="dining"] .sheet-high').innerText(), /25\.00/);
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth));
    assert.ok(
      await page
        .locator('[data-row="dining"] .sheet-previous')
        .evaluate((el) => el.offsetWidth >= 120),
    );
    await page.screenshot({ path: 'output/sheet-' + width + '.png', fullPage: true });
  }
  await page.emulateMedia({ media: 'print' });
  await page.locator('#sheet-print-button').click();
  assert.deepEqual(await page.evaluate(() => window.printCapture), {
    rows: 6,
    visible: true,
    appHidden: true,
  });
  await page.emulateMedia({ media: 'screen' });
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#sheet-excel').click(),
  ]);
  assert.equal(download.suggestedFilename(), 'ember-budget-2027-01.xml');
  const xml = await readFile(await download.path(), 'utf8');
  assert.equal(
    await page.evaluate(
      (text) => new DOMParser().parseFromString(text, 'application/xml').documentElement.localName,
      xml,
    ),
    'Workbook',
  );
  assert.match(xml, /Dining &amp; tea/);
  await panel.locator('details summary').click();
  page.once('dialog', (dialog) => dialog.accept());
  await panel.locator('[data-carry="0"]').click();
  assert.equal(await page.locator('#planned-dining').inputValue(), '125.00');
  assert.equal(await page.locator('#actual-dining').inputValue(), '125.00');
  for (const [id, expression, expected] of [
    ['planned-bus', '=12*5+5', '65.00'],
    ['actual-bus', '100/3', '33.33'],
  ]) {
    const input = page.locator('#' + id);
    await input.fill(expression);
    await input.blur();
    assert.equal(await input.inputValue(), expected);
  }
  assert.ok(await page.locator('#sheet-compare').isChecked());
  await page.reload();
  await page.locator('.nav-item[data-view="budget"]').click();
  assert.equal(await page.locator('#planned-dining').inputValue(), '125.00');
  assert.equal(await page.locator('#actual-bus').inputValue(), '33.33');
  assert.deepEqual(errors, []);
  console.log(
    'Sheet passed at 320, 390 and 1440px. Comparison, overspend, carry, arithmetic, print media, workbook download and reload verified.',
  );
} finally {
  await browser?.close();
  server.kill();
}
