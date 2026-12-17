import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chromium, webkit, devices } from 'playwright';
import assert from 'node:assert/strict';
import { createState, getProfile } from '../core.mjs';
import seed from '../data/seed.json' with { type: 'json' };
const server = spawn(process.execPath, ['server.mjs'], {
  env: { ...process.env, PORT: '0', EMBER_TEST_SYNC: '1' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
const browsers = [],
  requests = [],
  errors = [];
try {
  const url = String((await once(server.stdout, 'data'))[0])
    .trim()
    .split(' ')
    .at(-1);
  const s = createState(seed),
    p = getProfile(s, seed, s.selectedMonth, s.selectedProfile);
  p.groups[0].items[0].planned = 65000;
  p.groups[0].items[0].name = 'Private salary';
  const id = p.groups[0].items[0].id;
  const go = async (page, v) => {
    if (v === 'settings') await page.locator('.mobile-more-trigger').click();
    await page
      .locator('[data-view="' + v + '"]:visible')
      .first()
      .click();
  };
  const act = (page, op) => page.locator('[data-op="' + op + '"]').click();
  const wait = (page, str) =>
    page.locator('#sync-message').filter({ hasText: str }).waitFor({ timeout: 25000 });
  async function device(phone) {
    const pixel = phone && process.env.EMBER_ANDROID_PROOF === '1';
    const b = phone && !pixel
      ? await webkit.launch()
      : await chromium.launch(process.env.CI ? {} : { channel: 'msedge' });
    browsers.push(b);
    const page = await b.newPage({
      ...(pixel ? devices['Pixel 7'] : phone ? devices['iPhone 13'] : { viewport: { width: 1360, height: 900 } }),
      reducedMotion: 'reduce',
    });
    page.setDefaultTimeout(18000);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('dialog', (d) => d.accept());
    page.on('request', (r) => {
      if (r.url().endsWith('/sync')) requests.push(r.postData());
    });
    page.on('console', (m) => {
      if (m.type() === 'error') console.log(m.text().slice(0, 100));
    });
    await page.addInitScript(
      (raw) => {
        if (!localStorage.getItem('ember-budget-v1')) localStorage.setItem('ember-budget-v1', raw);
      },
      JSON.stringify(phone ? createState(seed) : s),
    );
    const live = process.env.EMBER_LIVE_PROOF === '1';
    await page.goto(live ? (phone ? 'https://ember-budget.pages.dev/app/' : 'http://127.0.0.1:17843/') : url);
    if (phone && live) {
      // The hosted browser shows installation guidance on the first visit.
      await page.locator('.install-guide button').click({ timeout: 45000 });
    }
    if (phone) await page.getByRole('button', { name: 'Link another device' }).click({ timeout: 45000 });
    else await go(page, 'settings');
    assert.equal(await page.locator('[data-op=start]').count(), 0);
    await page.click('#protect-ledger');
    const pass = await page.innerText('#safety-code');
    let pwd = 'fictional testing secret ' + phone;
    for (const [name, value] of [
      ['master', pwd],
      ['repeat', pwd],
      ['confirm', pass],
    ])
      await page.fill('.ledger-lock [name=' + name + ']', value);
    await page.click('.ledger-lock [type=submit]');
    async function unlock() {
      await page.fill('.ledger-lock [name=secret]', pwd);
      await page.click('.ledger-lock [type=submit]');
      await page.waitForSelector('#lock-now');
      await go(page, 'settings');
    }
    await unlock();
    page.unlockHere = unlock;
    page.rotate = async () => {
      await page.click('#rotate-key');
      await page.fill('.ledger-lock [name=secret]', pwd);
      await page.click('.ledger-lock [type=submit]');
      const safety = await page.innerText('#safety-code');
      pwd += ' rotated';
      for (const [name, value] of [
        ['master', pwd],
        ['repeat', pwd],
        ['confirm', safety],
      ])
        await page.fill('.ledger-lock [name=' + name + ']', value);
      await page.click('.ledger-lock [type=submit]');
      await unlock();
    };
    return page;
  }
  const pc = await device(false),
    phone = await device(true);
  assert.equal(requests.length, 0);
  console.log('Local-only and separate locks passed');
  await act(pc, 'start');
  await pc.waitForSelector('#sync-code:visible');
  const code = await pc.innerText('#sync-code');
  await phone.fill('#devices input', code);
  await phone.click('#devices form button');
  await wait(phone, 'Synced');
  await phone.screenshot({ path: 'output/' + (process.env.EMBER_ANDROID_PROOF === '1' ? 'android' : 'iphone') + '-sync.png', scale: 'css' });
  console.log('Paired');
  const amount = async (page, n) => {
    await go(page, 'budget');
    const field = page.locator('#planned-' + id);
    await field.waitFor();
    if (n) {
      await field.fill(String(n));
      await field.press('Tab');
    } else return parseFloat((await field.inputValue()).replaceAll(',', ''));
  };
  assert.equal(await amount(phone), 650);
  await amount(phone, 450);
  await go(phone, 'settings');
  await wait(phone, 'Synced');
  await pc.bringToFront();
  await go(pc, 'budget');
  await pc
    .waitForFunction((id) => Number(document.getElementById('planned-' + id)?.value) === 450, id, {
      timeout: 45000,
    })
    .catch(async (e) => {
      console.log(
        'status',
        await pc.innerText('#sync-state'),
        await phone.innerText('#sync-message'),
        requests.map((x) => JSON.parse(x).op),
      );
      throw e;
    });
  assert.equal(await amount(pc), 450);
  console.log('Bidirectional sync passed');
  await phone.context().setOffline(true);
  await amount(phone, 380);
  await go(phone, 'settings');
  await act(phone, 'check');
  await wait(phone, /Offline|Unable/);
  await amount(pc, 410);
  await go(pc, 'settings');
  await act(pc, 'check');
  await wait(pc, 'Synced');
  await phone.context().setOffline(false);
  await act(phone, 'check');
  await wait(phone, 'Review changes');
  await phone.screenshot({ path: 'output/' + (process.env.EMBER_ANDROID_PROOF === '1' ? 'android' : 'iphone') + '-conflict.png', scale: 'css' });
  // A periodic revision check can briefly replace the comparison while capturing the screen.
  await wait(phone, /380.*410/);
  await act(phone, 'remote');
  await wait(phone, 'Synced');
  assert.equal(await amount(phone), 410);
  await phone.reload();
  await phone.unlockHere();
  await act(phone, 'check');
  await wait(phone, 'Synced');
  assert.ok(
    !requests.some(
      (raw) =>
        raw.includes('Private salary') ||
        raw.includes('fictional testing secret') ||
        raw.includes(code),
    ),
  );
  assert.ok(!(await phone.evaluate(() => JSON.stringify(localStorage).includes('Private salary'))));
  if (!process.env.EMBER_LIVE_PROOF) {
    // Failure to persist the review marker must abort a restore before any replacement.
    const before = await phone.evaluate(() => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function(k,v) {
        if (k === 'ember-linked-v1') {
          Storage.prototype.setItem = original;
          window.markerBlocked = true;
          throw new DOMException('Storage full', 'QuotaExceededError');
        }
        return original.call(this,k,v);
      };
      return localStorage.getItem('ember-budget-v1');
    });
    await phone.locator('#restore-file').setInputFiles({
      name:'fictional.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(s)),
    });
    await phone.waitForFunction(() => window.markerBlocked === true);
    await phone.reload();
    await phone.unlockHere();
    assert.ok(await phone.evaluate((x) => localStorage.getItem('ember-budget-v1') === x, before));
    await act(phone, 'check');
    await wait(phone, 'Synced');
    assert.equal(await amount(phone),410);
    await go(phone,'settings');
    console.log('PASS restore blocked at quota and original ledger retained after reload');
  }
  await phone.rotate();
  await act(phone, 'check');
  await wait(phone, 'Synced');
  console.log('PASS key rotation retained encrypted device link');
  await phone.locator('#devices summary').click();
  await act(phone, 'delete');
  await wait(phone, 'Disconnected');
  await act(pc, 'check');
  await wait(pc, 'unavailable');
  if (!process.env.EMBER_LIVE_PROOF) {
    await pc.evaluate(() => localStorage.setItem('ember-linked-v1','unreadable'));
    await pc.locator('#devices summary').click();
    await act(pc, 'unlink');
    await wait(pc, 'Disconnected');
    assert.equal(await amount(pc),410);
    console.log('PASS damaged link removal retains local ledger');
  }
  assert.deepEqual(errors, []);
  console.log('PASS offline collision, resolution, relock, ciphertext and remote deletion');
} finally {
  for (const b of browsers) await b.close();
  server.kill();
  if (process.env.EMBER_LIVE_PROOF === '1') {
    // Clean up only the synthetic ledger created in this run, even on failed assertions.
    const created = requests.map((raw) => JSON.parse(raw)).find((r) => r.op === 'create');
    if (created) {
      const post = (op, rev) => fetch('https://ember-budget.pages.dev/sync', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://ember-budget.pages.dev' },
        body: JSON.stringify({ op, token: created.token, rev }),
      });
      const current = await post('head');
      if (current.ok) assert.ok((await post('delete', (await current.json()).rev)).ok);
      assert.equal((await post('head')).status, 409);
    }
  }
}
