import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chromium } from 'playwright';

await mkdir('output', { recursive: true });
const server = process.env.EMBER_PROOF_URL
  ? null
  : spawn(process.execPath, ['server.mjs'], {
      env: { ...process.env, PORT: '0' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
let browser;
try {
  const base = server
    ? String((await once(server.stdout, 'data'))[0])
        .trim()
        .split(' ')
        .at(-1)
    : process.env.EMBER_PROOF_URL;
  browser = await chromium.launch(process.env.CI ? {} : { channel: 'msedge' });
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 850 }, locale: 'en-CA' });
    page.setDefaultTimeout(5000);
    await page.clock.setFixedTime(new Date(2027, 0, 1, 12));
    const go = async (view) => {
      await page.locator('nav [data-view=overview]:visible').first().waitFor();
      const primary = page.locator(`nav [data-view=${view}]:visible`).first();
      if (await primary.count()) return primary.click();
      await page.locator('.mobile-more-trigger:visible').click();
      return page.locator(`.mobile-more-sheet [data-view=${view}]`).click();
    };
    await page.goto(base);
    await go('accounts');
    const accountForm = page.locator('form[data-action="add-account"]');
    await accountForm.locator('[name="name"]').fill('Fictional chequing');
    await accountForm.locator('[name="opening"]').fill('500');
    await accountForm.locator('button[type="submit"]').click();
    await go('goals');
    await page.locator('[data-preset=Vacation]').click();
    const form = page.locator('#new-pot');
    await form.locator('[name=target]').fill('600');
    await form.locator('[name=opening]').fill('150');
    await form.locator('summary').click();
    await form.locator('[name=payday]').fill('2027-01-01');
    await form.locator('[name=deadline]').fill('2027-02-05');
    await form.locator('button').click();
    const suggestion = page.locator('.pot-suggestion');
    assert.match(await suggestion.innerText(), /75\.00/);
    if (width === 390)
      await suggestion.screenshot({
        style: '.mobile-bottom-nav,.topbar{visibility:hidden!important}',
        animations: 'disabled',
        path: 'output/pot-390.png',
      });
    await page.clock.setFixedTime(new Date(2027, 0, 2, 12));
    await page.reload();
    await go('goals');
    assert.match(await suggestion.innerText(), /90\.00/);
    assert.ok(await page.locator('.pots').evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await page.locator('[data-plan-pot]').click();
    const editor = page.locator('[data-pot-plan]');
    await editor.locator('[name=cadence]').selectOption('biweekly');
    await editor.getByText('Save dates').click();
    assert.match(await suggestion.innerText(), /225\.00/);
    await page.locator('[data-pot-preview]').click();
    assert.equal(await page.locator('#payday [name=preview]').inputValue(), '225.00');
    assert.equal(await page.locator('#payday [name=on]').inputValue(), '2027-01-15');
    console.log('PASS', width, 'pot creation, missed payday, reload, edit, preview amount');
    await page.close();
  }
} finally {
  await browser?.close();
  server?.kill();
}
