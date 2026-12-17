import { readFile } from 'node:fs/promises';
import { unseal } from '../vault.mjs';
import { headerHash } from '../parse.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

import { chromium, webkit, devices } from 'playwright';

let base = process.env.EMBER_PROOF_URL;
const device = process.env.EMBER_DEVICE;
const server = process.env.EMBER_PROOF_URL
  ? null
  : spawn(process.execPath, ['server.mjs'], {
      env: { ...process.env, PORT: '0' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
let browser;
try {
  if (server) {
    const [line] = await once(server.stdout, 'data');
    base = String(line).trim().split(' ').at(-1);
  }
  browser =
    device === 'iphone'
      ? await webkit.launch()
      : await chromium.launch(process.env.CI ? {} : { channel: 'msedge' });
  const settings = {
    ...(device
      ? devices[device === 'iphone' ? 'iPhone 13' : 'Pixel 7']
      : { viewport: { width: 1440, height: 1050 } }),
    acceptDownloads: true,
    locale: 'en-CA',
  };
  let context = await browser.newContext(settings);
  let page = await context.newPage();
  const errors = [];
  const observe = () => {
    page.setDefaultTimeout(6500);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('dialog', (d) => d.accept());
  };
  observe();
  const go = async (name) => {
    await page.locator('nav [data-view=overview]:visible').first().waitFor();
    const primary = page.locator(`nav [data-view="${name}"]:visible`).first();
    if (await primary.count()) return primary.click();
    await page.locator('.mobile-more-trigger:visible').click();
    return page.locator(`.mobile-more-sheet [data-view="${name}"]`).click();
  };
  await page.goto(base);
  const one = 'example cold pond crimson fruit';
  const two = 'replacement glacier tall field';
  const loc = (q) => page.locator(q).first();
  const submit = async () => loc('.ledger-lock [type=submit]').click();
  const prompt = () => loc('.ledger-lock [name=secret]').waitFor({ timeout: 20000 });
  async function configure(phrase) {
    const pass = await loc('#safety-code').innerText();
    await loc('.ledger-lock [name=master]').fill(phrase);
    await loc('.ledger-lock [name=repeat]').fill(phrase);
    await loc('.ledger-lock [name=confirm]').fill(pass);
    if (!device && phrase === one) {
      const other = await context.newPage();
      await other.goto(base);
      await other.locator('#protect-ledger').waitFor();
      await submit();
      await page.getByText(/Ledger in use/).waitFor({ timeout: 20000 });
      assert.equal(
        await other.evaluate(() => JSON.parse(localStorage.getItem('ember-budget-v1')).emberVault),
        undefined,
      );
      await other.close();
      console.log('PASS first encryption blocked while another plain editor was active');
    }
    await submit();
    await prompt();
    return pass;
  }
  async function enter(phrase, fail = false) {
    await prompt();
    const t = Date.now();
    await loc('.ledger-lock [name=secret]').fill(phrase);
    await submit();
    if (fail) {
      await page.getByText(/Could not unlock/).waitFor({ timeout: 16000 });
      return;
    }
    await loc('#lock-now').waitFor({ timeout: 20000 });
    console.log('Unlock to ready (ms)', Date.now() - t);
  }
  async function check(pass) {
    const data = await page.evaluate(async () => {
      const req = globalThis.indexedDB.open('ember-recovery');
      const history = await new Promise((resolve, reject) => {
        req.onsuccess = () => {
          const q = req.result.transaction('copies').objectStore('copies').getAll();
          q.onsuccess = () => resolve(q.result);
          q.onerror = reject;
        };
        req.onerror = reject;
      });
      req.result.close();
      return { saved: localStorage.getItem('ember-budget-v1'), history };
    });
    assert.equal(JSON.parse(data.saved).emberVault, 2);
    assert.ok(!JSON.parse(data.saved).pending);
    assert.ok(data.history.length > 0 && data.history.every((x) => x.sealed && !x.raw && !x.label));
    for (const text of [
      'Fictional glacier card',
      'Private checkpoint',
      'Secret category note',
      one,
      two,
      pass,
    ])
      assert.ok(!JSON.stringify(data).includes(text));
  }
  await go('goals');
  await loc('[data-preset="Vacation"]').click();
  await loc('#new-pot [name=target]').fill('1000');
  await loc('#new-pot [name=opening]').fill('100');
  await loc('#new-pot button').click();
  const pot = page.locator('.pots article').filter({ hasText: 'Vacation' });
  await pot.locator('summary').click();
  await pot.locator('input[name=amount]').fill('250');
  await pot.locator('form button').click();
  assert.equal(await pot.locator('progress').getAttribute('value'), '35');
  await pot.locator('summary').click();
  await pot.locator('select').selectOption('release');
  await pot.locator('input[name=amount]').fill('50');
  await pot.locator('form button').click();
  assert.equal(await pot.locator('progress').getAttribute('value'), '30');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  console.log('PASS savings pot $100 opening + $250 contribution - $50 release');
  await go('budget');
  await page.locator('.star14').first().click();
  await loc('dialog textarea').fill('Secret category note');
  await loc('dialog [name=star]').check();
  await loc('dialog .save14').click();
  assert.equal(await page.locator('.star14').first().innerText(), '★');
  await go('bills');
  await loc('#add-category').click();
  await loc('#category-form [name=name]').fill('Fictional glacier card');
  await loc('#category-form [name=dueDay]').fill('16');
  await loc('#category-form [type=submit]').click();
  await go('settings');
  await loc('#checkpoint-label').fill('Private checkpoint');
  await loc('#checkpoint').click();
  const history = () =>
    page
      .locator('#history option')
      .filter({ hasText: 'Private checkpoint' })
      .first()
      .waitFor({ state: 'attached' });
  await history();
  await loc('#protect-ledger').click();
  if (!device) {
    // Simulate shutdown after the authenticated envelope is committed,
    // before the checkpoint conversion can begin.
    await page.evaluate(() => {
      const open = globalThis.IDBDatabase.prototype.transaction;
      globalThis.IDBDatabase.prototype.transaction = function (...args) {
        if (this.name === 'ember-recovery' && args[1] === 'readwrite')
          throw Error('Simulated storage interruption');
        return open.apply(this, args);
      };
    });
  }
  const pass = await configure(one);
  if (!device) await page.getByText(/Protection of backup history is incomplete/).waitFor();
  else await check(pass);
  assert.equal(await page.locator('.content').count(), 0);
  if (!device) {
    async function rescueFile() {
      const phrase = 'fictional rescue backup test';
      await loc('.ledger-lock [name=backup]').fill(phrase);
      await loc('.ledger-lock [name=verify]').fill(phrase);
      const requested = page.waitForEvent('download');
      await submit();
      const file = await requested;
      try {
        const text = await readFile(await file.path(), 'utf8');
        assert.ok(!text.includes('Fictional glacier card'));
        const decrypted = await unseal(text, phrase);
        assert.ok(decrypted.includes('Fictional glacier card'));
        assert.equal(JSON.parse(decrypted).linePreferences[0].note, 'Secret category note');
        assert.ok(!text.includes('Secret category note'));
      } finally {
        await file.delete();
      }
    }
    // Storage failure persists on this load. Rescue must not require a successful migration.
    await page.evaluate(() => {
      globalThis.IDBDatabase.prototype.transaction = function () {
        throw Error('Simulated unavailable storage');
      };
    });
    const before = await page.evaluate(() => localStorage.getItem('ember-budget-v1'));
    await loc('.ledger-lock [name=secret]').fill(one);
    await submit();
    await rescueFile();
    assert.equal(await page.evaluate(() => localStorage.getItem('ember-budget-v1')), before);
    await page.reload();
    await prompt();
    console.log('PASS rescue without history storage preserves pending ledger');
  }
  await enter('incorrect test master phrase', true);
  await enter(one);
  await check(pass);
  await go('bills');
  await page.locator('.bill-name').filter({ hasText: 'Fictional glacier card' }).first().waitFor();
  await go('settings');
  await history();
  await loc('.drawer18:has(#currency-select) > summary').click();
  await loc('#currency-select').selectOption('GBP');
  await check(pass);
  {
    // B-6: settings an older Ember left in plaintext move into the sealed ledger on the next
    // unlock, and no plaintext copy stays in localStorage.
    const legacy = {
      version: 1,
      profiles: [
        {
          id: 'ip-fictional0001',
          name: 'Fictional vault chequing',
          headerHash: await headerHash(['Posted', 'Merchant', 'Value']),
          accountId: null,
          mapping: { date: 'Posted', description: 'Merchant', amount: 'Value' },
          dateFormat: 'YYYY-MM-DD',
          decimal: '.',
          delimiter: ',',
          signConvention: 'bank',
          skipRows: 0,
        },
      ],
    };
    await page.evaluate((v) => {
      localStorage.setItem('ember-import-profiles', JSON.stringify(v));
      // Text an older Ember could not read: it is kept, never deleted.
      localStorage.setItem('ember-import-profiles-damaged', '{not json');
    }, legacy);
    await page.reload();
    await enter(one);
    const dump = await page.evaluate(() =>
      Object.keys(localStorage)
        .map((k) => `${k}=${localStorage.getItem(k)}`)
        .join('\n'),
    );
    assert.ok(!dump.includes('ember-import-profiles='), 'old main key removed');
    assert.ok(!dump.includes('ember-import-profiles-damaged='), 'legacy damaged key removed');
    assert.ok(!dump.includes('{not json'), 'no plaintext damaged settings');
    await page.reload();
    await enter(one);
    assert.deepEqual(
      await page.evaluate(async () => {
        const { ledgerStore } = await import('./secure-store.mjs');
        return JSON.parse(ledgerStore.getItem('ember-budget-v1')).importProfileArchive;
      }),
      ['{not json'],
    );
    assert.ok(!dump.includes('Fictional vault'), 'no plaintext profile in localStorage');
    await go('import');
    await loc('#import-csv').fill('Posted,Merchant,Value\n2027-01-05,Fictional cafe,-4.50\n');
    await loc('#import-parse').click();
    await page
      .locator('#import-profile-label')
      .filter({ hasText: 'Fictional vault chequing' })
      .waitFor();
    console.log('PASS old plaintext import settings moved into the sealed ledger and removed');
    await go('settings');
  }
  if (!device) {
    const second = await context.newPage();
    await second.goto(base);
    await second.locator('.ledger-lock [name=secret]').fill(one);
    await second.locator('.ledger-lock [type=submit]').click();
    await second.getByText(/Ledger in use/).waitFor();
    assert.equal(await second.locator('.content').count(), 0);
    assert.equal(await second.locator('.ledger-lock [name=secret]').inputValue(), '');
    await loc('#lock-now').click();
    await prompt();
    await second.locator('.ledger-lock [name=secret]').waitFor();
    assert.equal(await second.locator('.ledger-lock [name=secret]').inputValue(), '');
    await second.close();
    console.log('PASS interrupted history migration resumed and competing writer blocked');
  } else {
    await loc('#lock-now').click();
    await prompt();
  }
  await loc('.ledger-lock [data-other]').click();
  await loc('.ledger-lock [name=secret]').fill(pass);
  await submit();
  await loc('#safety-code').waitFor();
  const next = await configure(two);
  assert.notEqual(pass, next);
  await check(next);
  await enter(one, true);
  await loc('.ledger-lock [data-other]').click();
  await enter(pass, true);
  await loc('.ledger-lock [data-other]').click();
  await enter(two);
  await go('settings');
  await history();
  assert.equal(await loc('#currency-select').inputValue(), 'GBP');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.clock.install();
  await context.setOffline(true);
  await page.reload();
  await enter(two);
  await go('bills');
  await page.locator('.bill-name').filter({ hasText: 'Fictional glacier card' }).first().waitFor();
  await go('goals');
  assert.equal(await pot.locator('progress').getAttribute('value'), '30');
  await page.clock.fastForward(310000);
  await prompt();
  if (!device) {
    await page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const req = globalThis.indexedDB.open('ember-recovery');
          req.onsuccess = () => {
            const tx = req.result.transaction('copies', 'readwrite');
            tx.objectStore('copies').add({ sealed: 'unreadable' });
            tx.oncomplete = () => {
              req.result.close();
              resolve();
            };
            tx.onabort = reject;
          };
        }),
    );
    await enter(two);
    await go('settings');
    await history();
    await page.getByText(/Some recovery copies/).waitFor();
    await loc('#lock-now').click();
    await prompt();
    const broken = await page.evaluate(() => {
      const record = JSON.parse(localStorage.getItem('ember-budget-v1'));
      record.data = 'damaged';
      const raw = JSON.stringify(record);
      localStorage.setItem('ember-budget-v1', raw);
      return raw;
    });
    await loc('.ledger-lock [name=secret]').fill(two);
    await submit();
    await page.getByText(/newest readable checkpoint/).waitFor();
    const phrase = 'fictional rescue backup test';
    await loc('.ledger-lock [name=backup]').fill(phrase);
    await loc('.ledger-lock [name=verify]').fill(phrase);
    const requested = page.waitForEvent('download');
    await submit();
    const file = await requested;
    try {
      const payload = await unseal(await readFile(await file.path(), 'utf8'), phrase);
      assert.ok(payload.includes('Fictional glacier card'));
    } finally {
      await file.delete();
    }
    assert.equal(await page.evaluate(() => localStorage.getItem('ember-budget-v1')), broken);
    console.log(
      'PASS unreadable history isolated, damaged ledger rescued from a verified checkpoint',
    );
  }
  assert.deepEqual(errors, []);
  console.log(
    'PASS',
    device || 'desktop',
    'ledger and checkpoint migration, unlock, bad keys, recovery rotation, edits, offline unlock, idle lock',
  );
} finally {
  await browser?.close();
  server?.kill();
}
