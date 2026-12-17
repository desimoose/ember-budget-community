import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';
const server = spawn(process.execPath, ['server.mjs'], {
  env: { ...process.env, PORT: '0' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
let b;
try {
  const base = String((await once(server.stdout, 'data'))[0])
    .trim()
    .split(' ')
    .at(-1);
  b = await chromium.launch(process.env.CI ? {} : { channel: 'msedge' });
  const p = await b.newPage({ reducedMotion: 'reduce' });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.setDefaultTimeout(7000);
  await p.goto(base + '?demo=1');
  for (const width of [390, 320, 1440]) {
    await p.setViewportSize({ width, height: 850 });
    for (const v of [
      'overview',
      'budget',
      'transactions',
      'bills',
      'goals',
      'accounts',
      'year',
      'insights',
      'import',
      'close',
      'help',
    ]) {
      const primary = p.locator('nav [data-view="' + v + '"]:visible').first();
      if (await primary.count()) await primary.click();
      else {
        await p.click('.mobile-more-trigger');
        await p.click('.more-destinations [data-view="' + v + '"]');
      }
      await p.evaluate(() => document.fonts.ready);
      if (width === 390)
        console.log(
          v,
          await p.locator('.content').evaluate((el) =>
            Array.from(el.children, (e) => e.id || e.className || e.tagName)
              .join(' ')
              .slice(0, 220),
          ),
        );
      if (width !== 320) await p.screenshot({ path: 'output/layout-' + width + '-' + v + '.png' });
      if (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1))
        errors.push('overflow ' + v + ' ' + width);
      if (v === 'budget' && width < 500) {
        const rows = p.locator('.budget-section tr[data-row]');
        if ((await rows.count()) && (await rows.first().evaluate((r) => r.offsetHeight > 150)))
          errors.push('large row ' + width);
      }
      if (v === 'transactions') {
        if (await p.locator('#purchase').isVisible()) errors.push('duplicate entry form');
        await p.locator('.transaction-row [data-edit]').first().click();
        assert.ok(await p.locator('#purchase').isVisible());
        await p.click('#cancel-edit');
        await p.locator('.transaction-row .toggle18').first().click();
        assert.ok(await p.locator('[data-split]').first().isVisible());
      }
      if (v === 'budget') {
        await p.locator('tr[data-row] .toggle18').first().click();
        assert.ok(await p.locator('.row-actions .delete-item').first().isVisible());
      }
    }
  }
  assert.deepEqual(errors, []);
  console.log('PASS ledger density, all navigation views and screen widths');
} finally {
  await b?.close();
  server.kill();
}
