import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-unsafe-swiftshader'] });
const base = process.env.EMBER_SITE_URL || 'http://127.0.0.1:4252/';
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 820 } });
  page.on('pageerror', (e) => console.log(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(m.location().url, m.text());
  });
  await page.goto(base);
  await page.waitForFunction(() => document.querySelector('canvas').width > 320);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1300);
  await page.screenshot({ path: 'output/home.png' });
  await page.locator('#motion').click();
  await page
    .locator('#art')
    .screenshot({ path: 'output/cloudflare/paper.png', omitBackground: true });
  await page.locator('#food').fill('450');
  assert.equal(await page.locator('#left').innerText(), '$150');
  await page.locator('#move').click();
  await page.waitForFunction(() => document.querySelector('#cheque').textContent === '$650');
  assert.equal(await page.locator('#saving').innerText(), '$450');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(base);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: 'output/phone.png' });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.locator('.hero .cta').click();
  await page.waitForSelector('#profile-select', { timeout: 6000 });
  await page.locator('nav [data-view=help]').click();
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  for (const width of [320, 390, 820, 1360]) {
    await page.setViewportSize({ width, height: 844 });
    const items = page.locator('nav .nav-item');
    assert.equal(await items.count(), 12);
    for (let i = 0; i < 12; i++) {
      await items.nth(i).click();
      assert.equal(await page.locator('h1').count(), 1);
      assert.equal(await page.locator('.eyebrow').count(), 0);
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        'Screen ' + i + ' overflowed at ' + width,
      );
      if (i === 0) await page.screenshot({ path: 'output/app-' + width + '.png' });
    }
  }
  console.log('Landing, purchase demo, transfer, phone width, app and Help passed.');
} finally {
  await browser.close();
}
