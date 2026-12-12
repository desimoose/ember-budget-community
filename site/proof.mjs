import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-unsafe-swiftshader'] });
const base = process.env.EMBER_SITE_URL || 'http://127.0.0.1:4252/';
try {
  const landing = await browser.newPage({ viewport: { width: 1360, height: 820 } });
  landing.on('pageerror', (e) => console.log(e.message));
  await landing.goto(base);
  await landing.waitForFunction(() => document.querySelector('canvas').width > 320);
  await landing.evaluate(() => document.fonts.ready);
  await landing.waitForTimeout(1300);
  await landing.screenshot({ path: 'output/home.png' });
  await landing.locator('#motion').click();
  await landing
    .locator('#art')
    .screenshot({ path: 'output/proof-paper.png', omitBackground: true });
  await landing.locator('#food').fill('450');
  assert.equal(await landing.locator('#left').innerText(), '$150');
  await landing.locator('#move').click();
  await landing.waitForFunction(() => document.querySelector('#cheque').textContent === '$650');
  assert.equal(await landing.locator('#saving').innerText(), '$450');
  await landing.setViewportSize({ width: 390, height: 844 });
  await landing.emulateMedia({ reducedMotion: 'reduce' });
  await landing.goto(base);
  await landing.waitForTimeout(1000);
  await landing.screenshot({ path: 'output/phone.png' });
  assert.ok(await landing.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await landing.close();

  // A fresh browser profile exercises the actual first-run planner without existing local data.
  const app = await browser.newPage({ viewport: { width: 390, height: 844 } });
  app.on('pageerror', (e) => console.log(e.message));
  await app.goto(new URL('/app/', base).href);
  await app.getByRole('heading', { name: 'Plan your first month' }).waitFor({ state: 'visible' });
  await app.getByLabel('Monthly income').fill('3000');
  await app.getByRole('button', { name: 'Create my budget' }).click();
  await app.waitForFunction(() => !document.querySelector('#start-plan'));
  await app.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));

  const screens = [
    'overview',
    'budget',
    'transactions',
    'bills',
    'goals',
    'year',
    'accounts',
    'insights',
    'import',
    'close',
    'settings',
    'help',
  ];
  for (const width of [320, 390, 650, 820, 900, 901, 1360]) {
    await app.setViewportSize({ width, height: 844 });
    const sidebarVisible = await app.locator('.sidebar').isVisible();
    assert.equal(sidebarVisible, width > 900, `sidebar visibility at ${width}px`);
    for (const view of screens) {
      let destination = app.locator(`nav [data-view="${view}"]:visible`).first();
      if (!(await destination.count())) {
        const more = app.locator('.mobile-more-trigger');
        assert.ok(await more.isVisible(), `More menu visible at ${width}px`);
        await more.click();
        destination = app.locator(`#mobile-more-sheet [data-view="${view}"]:visible`).first();
      }
      await destination.click();
      assert.equal(await app.locator('h1:visible').count(), 1, `${view} heading at ${width}px`);
      assert.ok(
        await app.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        `${view} overflowed at ${width}px`,
      );
      if (view === 'overview') await app.screenshot({ path: `output/app-${width}.png` });
    }
  }
  console.log(
    'Landing demos, first-run planner, More navigation, all 12 screens, responsive widths, and reduced motion passed.',
  );
} finally {
  await browser.close();
}
