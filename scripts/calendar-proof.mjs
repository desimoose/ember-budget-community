import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createState, validateBackup } from '../core.mjs';

const line = (id, name, dueDay, planned) => ({
  id,
  name,
  dueDay,
  planned,
  actual: null,
  rate: null,
  formula: null,
  source: null,
  countsAs: null,
});
const profile = 'profile-1';
const state = createState({ version: 2, profiles: [{ id: profile }] });
state.months['2027-01|profile-1'] = {
  id: profile,
  name: 'Budget 1',
  groups: [
    { id: 'income', kind: 'income', name: 'Income', items: [line('salary', 'Salary', 1, 400000)] },
    {
      id: 'bills',
      kind: 'bills',
      name: 'Bills',
      items: [
        line('car', 'Car insurance', null, 60000),
        line('stream', 'Streaming', 31, 1999),
        line('loan', 'Loan', null, 8400),
      ],
    },
  ],
  transactions: [],
};
state.schedules = [
  { profile, itemId: 'car', day: 30, amount: 60000, active: [1] },
  {
    profile,
    itemId: 'loan',
    day: 15,
    amount: 8400,
    active: Array.from({ length: 12 }, (_, i) => i + 1),
    endMonth: '2027-06',
  },
];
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
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 }, locale: 'en-CA' });
  const errors = [];
  page.setDefaultTimeout(7000);
  page.on('pageerror', (error) => errors.push(error.message));
  await page.clock.setFixedTime(new Date(2027, 0, 29, 12));
  await page.addInitScript((value) => localStorage.setItem('ember-budget-v1', value), fixture);
  await page.goto(base);
  await page.locator('nav [data-view=bills]:visible').first().click();
  const panel = page.locator('#bill-calendar');
  const week = panel.locator('.cal-week');
  assert.match(await week.innerText(), /Salary/);
  assert.match(await week.innerText(), /Feb 1/);
  await panel.locator('[data-day="2027-01-31"]').press('Enter');
  assert.match(await panel.locator('.cal-day').innerText(), /Streaming/);
  await panel.getByText(/Set aside &/).click();
  assert.match(await panel.innerText(), /50\.00/);
  assert.match(await panel.innerText(), /6 left/);
  await panel.getByText(/Weekend &/).click();
  await panel.locator('input').fill('2027-01-29');
  await panel.locator('[data-holiday]').click();
  assert.match(await panel.locator('.cal-changes').innerText(), /Jan 28/);
  await panel.locator('.cal-preview select').selectOption('1');
  assert.match(await panel.locator('.cal-changes').innerText(), /Feb 1/);
  const [adjusted] = await Promise.all([
    page.waitForEvent('download'),
    panel.locator('[data-adjusted]').click(),
  ]);
  const preview = await readFile(await adjusted.path(), 'utf8');
  assert.match(preview, /DTSTART;VALUE=DATE:20270201/);
  assert.ok(!preview.includes('DTSTART;VALUE=DATE:20270131'));
  await panel.getByText(/Export calendar/).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    panel.locator('[data-export]').click(),
  ]);
  const text = await readFile(await download.path(), 'utf8');
  assert.match(text, /DTSTART;VALUE=DATE:20270131/);
  assert.ok(!text.includes('20270202'));
  for (const summary of await panel.locator('details:not(.cal-week) summary').all())
    await summary.click();
  await mkdir('output', { recursive: true });
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 1220 });
    await panel.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    assert.ok(
      await panel.evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth + 1,
      ),
      'calendar fits ' + width,
    );
    await panel.screenshot({ path: 'output/calendar-' + width + '.png', animations: 'disabled' });
  }
  await panel.locator('[data-repeat]').click();
  const pattern = page.locator('.cal-presets select');
  await pattern.selectOption('gift');
  assert.equal(await page.locator('#schedule [name=active]:checked').count(), 1);
  await pattern.selectOption('3');
  assert.equal(await page.locator('#schedule [name=active]:checked').count(), 4);
  await pattern.selectOption('emi');
  assert.ok(await page.locator('#schedule [name=endMonth]').evaluate((el) => el.required));
  assert.equal(await page.evaluate(() => localStorage.getItem('ember-budget-v1')), fixture);
  assert.deepEqual(errors, []);
  console.log(
    'Bills calendar passed at 320, 390 and 1440px, including keyboard navigation, planning, holiday preview, .ics download and unchanged budget.',
  );
} finally {
  await browser?.close();
  server.kill();
}
