// Alignment and rhythm checks for the app shell, Home, Budget, Calendar and first run.
// Each assertion is a promise from rhythm.css; run against the pre-rhythm code it fails.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';

const server = spawn(process.execPath, ['server.mjs'], {
  env: { ...process.env, PORT: '0' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
let b;
const near = (a, c, label, tol = 2) => assert.ok(Math.abs(a - c) <= tol, `${label}: ${a} vs ${c}`);
try {
  const base = String((await once(server.stdout, 'data'))[0]).trim().split(' ').at(-1);
  b = await chromium.launch(process.env.CI ? {} : { channel: 'msedge' });
  const p = await b.newPage({ reducedMotion: 'reduce', viewport: { width: 1440, height: 900 } });
  const box = (sel) => p.locator(sel).first().evaluate((e) => e.getBoundingClientRect().toJSON());

  // First run: the lock banner shares the form column.
  await p.goto(base);
  await p.waitForSelector('.welcome10');
  const [bar, form] = [await box('.security-bar'), await box('.welcome10')];
  near(bar.left, form.left, 'first-run banner left');
  near(bar.right, form.right, 'first-run banner right');

  await p.goto(base + '?demo=1');
  await p.waitForSelector('.hero-summary');
  // One app bar whose edges match the content column.
  assert.equal(await p.locator('.app-bar').count(), 1, 'single app bar');
  const content = await p.locator('.content').evaluate((e) => {
    const r = e.getBoundingClientRect(), s = getComputedStyle(e);
    return { left: r.left + parseFloat(s.paddingLeft), right: r.right - parseFloat(s.paddingRight) };
  });
  const labelLeft = (await box('.context-controls label')).left;
  near(labelLeft, content.left, 'app bar left edge');
  near((await box('.tools14 .mobile-add')).right, content.right, 'app bar right edge');
  const [top, tools] = [await box('.topbar'), await box('.tools14')];
  near(top.top, tools.top, 'controls and tools on one row', 16);

  // Home: no card inside the records card, and one stack gap between blocks.
  const featureBorder = await p.locator('.records-feature').first().evaluate((e) => getComputedStyle(e).borderTopWidth);
  assert.equal(featureBorder, '0px', 'records summaries are not nested cards');
  const gaps = await p.locator('.content').evaluate((root) => {
    const kids = [...root.children].filter((e) => e.matches('.hero-summary, .daily10, #payday, #weekly-review, .metric-grid'));
    return kids.slice(1).map((e, i) => Math.round(e.getBoundingClientRect().top - kids[i].getBoundingClientRect().bottom));
  });
  assert.ok(gaps.length >= 3 && gaps.every((g) => g === gaps[0]), 'equal Home stack gaps ' + gaps);

  // Budget: the section total ends on the Variance figures' right edge.
  await p.click('nav [data-view="budget"]');
  await p.waitForSelector('.section-total');
  const totalRight = (await box('.section-total')).right;
  const varRight = await p.locator('td.variance').first().evaluate((e) => {
    const r = e.getBoundingClientRect();
    return r.right - parseFloat(getComputedStyle(e).paddingRight);
  });
  near(totalRight, varRight, 'section total over Variance');
  // Declutter: a section with no amounts folds to one line once the budget has
  // amounts; Income never folds, even when it is empty.
  const folded = p.locator('.budget-section.empty14');
  assert.ok((await folded.count()) > 0, 'empty sections fold');
  assert.ok(await folded.first().locator('.table-wrap').isHidden(), 'folded table hidden');
  // Clear Income one field at a time; if Income folded, no field is left to clear.
  const incomeInputs = p.locator('.budget-section[data-kind=income] tr[data-row] input:visible:not([readonly])');
  for (let i = 0; i < 12; i++) {
    const at = (await incomeInputs.evaluateAll((els) => els.map((e) => e.value))).findIndex((v) => v !== '');
    if (at < 0) break;
    await incomeInputs.nth(at).fill('');
    await incomeInputs.nth(at).press('Tab');
    await p.waitForTimeout(150);
  }
  assert.ok(
    await p.locator('.budget-section[data-kind=income] .table-wrap').first().isVisible(),
    'empty Income stays open',
  );
  // Folding Income keeps the column headings visible on the next open section.
  await p.locator('.budget-section[data-kind=income] .fold14').click();
  assert.ok(
    (await p.locator('.budget-section thead th:visible').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > 8).length)) >= 4,
    'headings visible with Income folded',
  );
  await p.locator('.budget-section[data-kind=income] .fold14').click();
  // Row menus stay icons, and Accounts still hides its desktop toggle.
  assert.equal(await p.locator('tr[data-row] .toggle18 svg').count() > 0, true, 'row menu icon');

  // Calendar: two heading actions sit together at the right edge.
  await p.click('nav [data-view="bills"]');
  await p.waitForSelector('.bill-row');
  const actions = await p.locator('.page-heading > .button').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
  assert.ok(actions.length === 2 && actions[1].left - actions[0].right <= 12, 'calendar actions grouped');
  const row = await p.locator('.bill-row').first().evaluate((r) => [...r.children].map((c) => Math.round(c.getBoundingClientRect().top)));
  assert.ok(row.every((t) => t === row[0]), 'bill row columns share a top line ' + row);
  // Activity leads with the list; the entry row opens from its heading button.
  await p.click('nav [data-view="transactions"]');
  assert.ok(await p.locator('[data-entry-row]').isHidden(), 'entry row starts hidden');
  await p.click('.add-entry18');
  assert.ok(await p.locator('[data-entry-row]').isVisible(), 'entry row opens');
  assert.equal(await p.locator('.editor18:visible').count(), 0, 'full editor hidden until Edit');
  // Accounts keeps its row toggle hidden on desktop.
  await p.click('.mobile-more-trigger');
  await p.click('.more-destinations [data-view="accounts"]');
  await p.waitForSelector('.accounts-screen');
  assert.equal(await p.locator('.account18 .toggle18:visible').count(), 0, 'accounts toggle hidden on desktop');
  // The sticky bar never covers a focused control or an in-page jump.
  const pad = await p.evaluate(() => parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop));
  const barH = (await box('.app-bar')).height;
  assert.ok(pad >= barH, `scroll padding ${pad} covers bar ${barH}`);

  // Narrow desktop: the tools still end on the content's right edge.
  for (const width of [1024, 960]) {
    await p.setViewportSize({ width, height: 900 });
    await p.click('nav [data-view="overview"]');
    await p.waitForSelector('.hero-summary');
    const edge = await p.locator('.content').evaluate((e) => e.getBoundingClientRect().right - parseFloat(getComputedStyle(e).paddingRight));
    near((await box('.tools14 .mobile-add')).right, edge, `app bar right edge at ${width}`);
  }

  // Phones still show the save status line.
  await p.setViewportSize({ width: 390, height: 850 });
  assert.ok((await box('#save-status')).width > 20, 'save status visible on phones');
  // A brand-new budget (income only, no spending recorded) keeps every section open.
  const fresh = await b.newPage({ reducedMotion: 'reduce', viewport: { width: 1440, height: 900 } });
  await fresh.goto(base);
  await fresh.fill('#start-plan [name=income]', '3000');
  await fresh.click('#start-plan button.primary');
  await fresh.waitForSelector('.hero-summary');
  await fresh.click('nav [data-view="budget"]');
  await fresh.waitForSelector('.budget-section');
  assert.equal(await fresh.locator('.budget-section.empty14').count(), 0, 'new budget: nothing folded');
  assert.equal(await fresh.locator('.budget-section .table-wrap[hidden]').count(), 0, 'new budget: every section open');
  await fresh.close();
  console.log('PASS app bar at 1440/1024/960, first-run column, Home rhythm, Budget totals, Calendar rows, focus clearance, phone save status');
} finally {
  await b?.close();
  server.kill();
}
