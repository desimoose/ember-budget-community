import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const browser = await chromium.launch({ channel: 'msedge' });
try {
  const p = await browser.newPage({ acceptDownloads: true });
  p.setDefaultTimeout(6000);
  const origin = process.env.EMBER_PROOF_URL || 'http://127.0.0.1:4281/app/';
  await p.goto(origin);
  await p.fill('[name=income]', '3200');
  await p.fill('[name=housing]', '1000');
  await p.click('#start-plan button');
  const read = () => p.evaluate(() => localStorage.getItem('ember-budget-v1'));
  const expected = await read();
  await p.click('nav [data-view=settings]:visible');
  const [download] = await Promise.all([p.waitForEvent('download'), p.click('#backup-json')]);
  assert.match(await p.locator('#export-date').innerText(), /JSON download requested/);
  const target = process.env.EMBER_TARGET_URL || origin.replace('127.0.0.1', 'localhost');
  assert.notEqual(new URL(target).origin, new URL(origin).origin);
  await p.goto(target);
  await p.click('#recover10');
  assert.notEqual(await read(), expected);
  let confirmed = false;
  p.on('dialog', async (d) => {
    confirmed = true;
    await d.accept();
  });
  await p.setInputFiles('#restore-file', await download.path());
  await p.waitForSelector('.daily10');
  assert.ok(confirmed);
  assert.deepEqual(JSON.parse(await read()), JSON.parse(expected));
  await p.reload();
  await p.waitForSelector('.daily10');
  assert.deepEqual(JSON.parse(await read()), JSON.parse(expected));
  console.log('PASS separate origins, full export, restore preview, replacement and persistence');
} finally {
  await browser.close();
}
