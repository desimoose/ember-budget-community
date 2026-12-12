import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const browser = await chromium.launch({ channel: 'msedge' });
try {
  for (const reduce of [false, true]) {
    const page = await browser.newPage({ reducedMotion: reduce ? 'reduce' : 'no-preference' });
    await page.addInitScript(() => {
      const animate = window.Element.prototype.animate;
      window.effects = [];
      window.Element.prototype.animate = function (...args) {
        window.effects.push(args[1]?.id);
        return animate.apply(this, args);
      };
    });
    await page.goto(process.env.EMBER_PROOF_URL || 'http://127.0.0.1:4253/app/');
    await page.click('nav [data-view="budget"]');
    const input = page.locator('input[data-field=planned]:not([readonly])').first();
    await input.fill('1500');
    await input.press('Tab');
    await page.locator('#month-select').selectOption({ index: 1 });
    const effects = await page.evaluate(() => window.effects);
    for (const name of ['ember-saved', 'ember-month', 'ember-entry', 'ember-navigation'])
      assert.equal(effects.includes(name), !reduce, name);
    console.log('Motion checks passed, reduced motion =', reduce);
    await page.close();
  }
} finally {
  await browser.close();
}
