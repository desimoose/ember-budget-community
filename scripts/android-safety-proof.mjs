// Proves on the real Android app that a budget can be backed up, restored and recovered.
// Files go through Android's own picker, exactly as they would to Google Drive. Emulator only.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { APP, adb, close, open, pause, shell, stop } from './android-driver.mjs';
import { unseal, seal } from '../vault.mjs';
import { readAnyVersion } from '../schema.mjs';
const SHOTS = 'studio-pass/safety';
await mkdir(SHOTS, { recursive: true });
const shot = async (name) => writeFile(`${SHOTS}/${name}.png`, adb('exec-out', 'screencap', '-p'));
const pass = (text) => console.log('PASS', text);
const secret = 'fictional phrase for tests';
const filePass = 'fictional backup phrase';
const part = process.argv[2] ?? 'all';
let page;
const start = async (options) => {
  page = await open(options);
  // Left alone on purpose: Android's own box is tapped below, as a person would.
  page.on('dialog', () => {});
  return page;
};
const alertHas = (pattern, where) =>
  page.waitForFunction(
    ([p, w]) => new RegExp(p).test(document.querySelector(w)?.textContent ?? ''),
    [pattern, where],
  );
async function unlock(phrase = secret) {
  await page.waitForSelector('.ledger-lock [name=secret]');
  await page.fill('.ledger-lock [name=secret]', phrase);
  await page.click('.ledger-lock [type=submit]');
  await page.waitForSelector('.content');
}
async function setup(phrase = secret) {
  await page.click('#phone-protect');
  const code = (await page.textContent('#safety-code')).trim();
  await page.fill('[name=master]', phrase);
  await page.fill('[name=repeat]', phrase);
  await page.fill('[name=confirm]', code.slice(-8));
  await page.click('.ledger-lock [type=submit]');
  await unlock(phrase);
  return code;
}
async function plan(income) {
  await page.waitForSelector('#start-plan');
  await page.fill('[name=income]', income);
  await page.fill('[name=food]', '520');
  await page.click('#start-plan .button.primary');
  await page.waitForSelector('.hero-summary');
}
const income = () =>
  page.evaluate(async () => {
    const { ledgerStore } = await import('./secure-store.mjs');
    const state = JSON.parse(ledgerStore.getItem('ember-budget-v1'));
    return Object.values(state.months)
      .flatMap((m) => m.groups)
      .filter((g) => /income/i.test(g.name))
      .flatMap((g) => g.items)
      .reduce((n, i) => n + (i.planned ?? 0), 0);
  });
const settings = async () => {
  await page.evaluate(() => window.emberNavigate('settings'));
  await page.waitForSelector('#phone-restore');
  await page.evaluate(() => (document.querySelector('.phone-backup details').open = true));
};
// Finds something in Android's own screens by its words and taps it.
async function tapNative(pattern, tries = 25) {
  let seen = '';
  for (let i = 0; i < tries; i++) {
    let xml = '';
    try {
      shell('uiautomator dump /sdcard/view.xml');
      xml = adb('shell', 'cat', '/sdcard/view.xml');
    } catch {
      /* The screen was still moving. */
    }
    seen = '';
    for (const node of xml.match(/<node [^>]*>/g) ?? []) {
      const words = [node.match(/ text="([^"]*)"/)?.[1], node.match(/content-desc="([^"]*)"/)?.[1]]
        .filter(Boolean)
        .join('|');
      seen += words ? words + '; ' : '';
      const box = node.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
      if (box && words && pattern.test(words)) {
        shell(`input tap ${(+box[1] + +box[3]) >> 1} ${(+box[2] + +box[4]) >> 1}`);
        return words;
      }
    }
    await pause(300);
  }
  throw Error(`Not on screen: ${pattern}. Saw: ${seen.slice(0, 400)}`);
}
const tapPage = async (selector) => {
  const spot = await page.evaluate((s) => {
    const el = document.querySelector(s);
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return [r.x + r.width / 2, r.y + r.height / 2]
      .map((n) => Math.round(n * devicePixelRatio))
      .join(' ');
  }, selector);
  await pause(300);
  shell('input tap ' + spot);
};

if (part === 'all' || part === 'files') {
  await start({ fresh: true });
  await page.waitForSelector('#phone-protect');
  await setup();
  await plan('4200');

  /* Backup */
  await settings();
  await page.fill('#phone-save [name=secret]', filePass);
  await page.fill('#phone-save [name=again]', filePass + 'x');
  await page.click('#phone-save [type=submit]');
  await alertHas('don.t match', '#phone-save [role=status]');
  await page.fill('#phone-save [name=again]', filePass);
  await page.click('#phone-save [type=submit]');
  await pause(1500);
  await shot('picker');
  shell('input keyevent KEYCODE_BACK');
  await alertHas('not saved', '#phone-save [role=status]');
  assert.equal(await page.evaluate(() => localStorage.getItem('ember-exported')), null);
  pass(
    'mismatched passphrases and a cancelled save are both reported, and no backup time is recorded',
  );
  if (!(await page.inputValue('#phone-save [name=secret]'))) {
    await page.fill('#phone-save [name=secret]', filePass);
    await page.fill('#phone-save [name=again]', filePass);
  }
  await page.click('#phone-save [type=submit]');
  await tapNative(/^SAVE$/i);
  await alertHas('saved and checked', '#phone-save [role=status]');
  await shot('saved');
  const name = shell('ls -t /sdcard/Download')
    .split('\n')
    .map((f) => f.trim())
    .find((f) => /^Ember-\d/.test(f));
  assert.match(name, /^Ember-\d{4}-\d\d-\d\d( \(\d+\))?\.ember$/);
  const exact = name.replace(/[.()]/g, '\\$&');
  adb('pull', '/sdcard/Download/' + name, SHOTS + '/backup.ember');
  const text = await readFile(SHOTS + '/backup.ember', 'utf8');
  assert.doesNotMatch(text, /Income|Groc|4200/);
  const state = readAnyVersion(await unseal(text, filePass)).state;
  assert.ok(Object.keys(state.months).length);
  await assert.rejects(unseal(text, 'the wrong phrase'));
  pass(
    `${name} is unreadable without its passphrase and opens with the code Windows and the web use`,
  );

  /* Restore over a different budget */
  await page.evaluate(async () => {
    const { ledgerStore } = await import('./secure-store.mjs');
    const raw = ledgerStore.getItem('ember-budget-v1');
    const s = JSON.parse(raw);
    Object.values(s.months)
      .flatMap((m) => m.groups)
      .filter((g) => /income/i.test(g.name))
      .forEach((g) => (g.items[0].planned = 10000));
    ledgerStore.setItem('ember-budget-v1', JSON.stringify(s), raw);
  });
  assert.equal(await income(), 10000);
  await tapPage('#phone-restore .file-label');
  await tapNative(new RegExp('^' + exact + '$'));
  await page.waitForSelector('#phone-open:not([hidden])');
  await page.fill('#phone-restore [name=secret]', 'the wrong phrase');
  await page.click('#phone-restore [type=submit]');
  await alertHas('unchanged', '#phone-restore [role=status]');
  assert.equal(await income(), 10000);
  await page.fill('#phone-restore [name=secret]', filePass);
  await page.click('#phone-restore [type=submit]');
  await tapNative(/^CANCEL$/i);
  await pause(500);
  assert.equal(await income(), 10000);
  await tapPage('#phone-restore .file-label');
  await tapNative(new RegExp('^' + exact + '$'));
  await page.fill('#phone-restore [name=secret]', filePass);
  await page.click('#phone-restore [type=submit]');
  await tapNative(/^OK$/i);
  await page.waitForSelector('.hero-summary');
  assert.equal(await income(), 420000);
  pass(
    'picked the backup in Android, a wrong passphrase and Cancel changed nothing, the right one restored 4,200.00',
  );

  /* A file made elsewhere, with thousands of entries, comes in */
  const big = structuredClone(state);
  const month = Object.values(big.months)[0];
  const line = month.groups.find((g) => !/income/i.test(g.name)).items[0].id;
  month.transactions = Array.from({ length: 6000 }, (_, i) => ({
    id: 'big-' + i,
    itemId: line,
    amount: 100 + i,
    date: big.selectedMonth + '-10',
    note: 'Fictional entry ' + i,
    refund: false,
  }));
  await writeFile(SHOTS + '/big.ember', await seal(JSON.stringify(big), filePass));
  adb('push', SHOTS + '/big.ember', '/sdcard/Download/Ember-big.ember');
  await settings();
  await tapPage('#phone-restore .file-label');
  await tapNative(/^Ember-big\.ember$/);
  await page.waitForSelector('#phone-open:not([hidden])');
  await page.fill('#phone-restore [name=secret]', filePass);
  await page.click('#phone-restore [type=submit]');
  await tapNative(/^OK$/i);
  await page.waitForSelector('.hero-summary', { timeout: 60000 });
  await settings();
  await page.fill('#phone-save [name=secret]', filePass);
  await page.fill('#phone-save [name=again]', filePass);
  await page.click('#phone-save [type=submit]');
  await tapNative(/^SAVE$/i);
  await alertHas('saved and checked', '#phone-save [role=status]');
  pass('6,000 entries restored and backed up again');

  /* Android closes Ember while the save screen is open, and the person picks their existing backup */
  await settings();
  await page.fill('#phone-save [name=secret]', filePass);
  await page.fill('#phone-save [name=again]', filePass);
  await page.click('#phone-save [type=submit]');
  await pause(2500);
  const good = shell(`md5sum "/sdcard/Download/${name}"`);
  await close();
  shell('am kill ' + APP);
  await pause(1000);
  assert.equal(shell(`pidof ${APP} || true`), '');
  await tapNative(new RegExp('^' + exact + '$'));
  await tapNative(/^(OK|OVERWRITE|REPLACE|SAVE)$/i);
  await pause(5000);
  assert.equal(shell(`md5sum "/sdcard/Download/${name}"`), good);
  pass('Ember was closed while saving over an existing backup, and that backup is untouched');
}
const lose = async () => {
  await page.evaluate(() => localStorage.clear());
  await pause(6000); // Let Chromium write the loss to disk.
  await stop();
};
if (part === 'all' || part === 'recovery') {
  await start({ fresh: true });
  await page.waitForSelector('#phone-protect');
  await setup();
  await plan('4200');
  /* Storage lost while the app was closed */
  await lose();
  await start();
  await page.waitForSelector('.phone-choice');
  await shot('found');
  assert.equal(await page.evaluate(() => localStorage.getItem('ember-budget-v1')), null);
  await stop();
  await start();
  await page.waitForSelector('.phone-choice');
  await page.click('.phone-choice .primary');
  await unlock();
  await page.waitForSelector('.hero-summary');
  assert.equal(await income(), 420000);
  pass('web storage wiped: Ember asked first, wrote nothing meanwhile, then restored everything');

  await lose();
  await start();
  await page.click('.phone-choice .secondary');
  await page.waitForSelector('#phone-protect');
  await setup('a second fictional phrase');
  await plan('900');
  await settings();
  await page.waitForSelector('.phone-archive');
  await page.click('.phone-archive button');
  await page.click('.phone-choice .primary');
  await unlock();
  assert.equal(await income(), 420000);
  await settings();
  await page.waitForSelector('.phone-archive button');
  await page.click('.phone-archive button');
  await page.click('.phone-choice .primary');
  await unlock('a second fictional phrase');
  assert.equal(await income(), 90000);
  pass('starting fresh set the old budget aside, and both open again with their own passphrases');

  /* The main save is cut off, then the person starts fresh: the good copy must stay reachable */
  await page.evaluate(() =>
    localStorage.setItem('ember-budget-v1', localStorage.getItem('ember-budget-v1').slice(0, 300)),
  );
  await pause(6000);
  await stop();
  await start();
  await page.waitForSelector('.phone-choice');
  await page.click('.phone-choice .secondary');
  await page.waitForSelector('#phone-protect');
  await setup('a third fictional phrase');
  await plan('55');
  await settings();
  await page.waitForSelector('.phone-archive button');
  assert.equal((await page.$$('.phone-archive button')).length, 2);
  await page.click('.phone-archive button');
  await page.click('.phone-choice .primary');
  await unlock('a second fictional phrase');
  assert.equal(await income(), 90000);
  pass('a damaged save never hides a good budget, and every set-aside budget is listed');

  /* Both keys lost */
  await page.click('#phone-lock');
  await page.waitForSelector('#phone-over');
  await shot('locked');
  await page.click('#phone-over');
  await page.click('.phone-choice .primary');
  await page.waitForSelector('#phone-protect');
  pass('a person who lost both keys can start over, and the locked budget is set aside');
}
if (part === 'all' || part === 'damage') {
  /* The safety copy itself is damaged */
  await start({ fresh: true });
  await page.waitForSelector('#phone-protect');
  const spoil = () => shell(`run-as ${APP} sh -c 'echo broken > no_backup/ledger-copy.json'`);
  await setup();
  await plan('77');
  await pause(6000);
  await stop();
  spoil();
  await start();
  await unlock();
  assert.equal(await income(), 7700);
  await lose();
  spoil();
  await start();
  await page.waitForSelector('.phone-choice');
  assert.match(await page.textContent('.phone-choice'), /can.t open your saved budget/);
  assert.equal(await page.evaluate(() => localStorage.getItem('ember-budget-v1')), null);
  pass(
    'a damaged safety copy is rebuilt when the main save is fine, and never mistaken for a new phone',
  );
}
if (part === 'all' || part === 'newphone') {
  /* A new phone: restore from the very first screen, using a file made by Ember on a computer */
  await start({ fresh: true });
  const { createState } = await import('../core.mjs');
  const { startPlan } = await import('../plan.mjs');
  const seed = JSON.parse(await readFile('data/seed.json', 'utf8'));
  const made = createState(seed);
  startPlan(made, seed, { month: '2026-12', currency: 'EUR', income: '3210', starter: 'blank' });
  await writeFile(SHOTS + '/computer.ember', await seal(JSON.stringify(made), filePass));
  adb('push', SHOTS + '/computer.ember', '/sdcard/Download/Ember-computer.ember');
  await page.waitForSelector('#phone-bring');
  await page.click('#phone-bring');
  const code = (await page.textContent('#safety-code')).trim();
  await page.fill('[name=master]', secret);
  await page.fill('[name=repeat]', secret);
  await page.fill('[name=confirm]', code.slice(-8));
  await page.click('.ledger-lock [type=submit]');
  await unlock();
  await page.waitForSelector('#phone-restore');
  await pause(800);
  assert.ok(
    await page.evaluate(
      () => document.querySelector('#phone-restore').getBoundingClientRect().top < innerHeight,
    ),
  );
  await shot('newphone');
  await tapPage('#phone-restore .file-label');
  await tapNative(/^Ember-computer\.ember$/);
  await page.waitForSelector('#phone-open:not([hidden])');
  await page.fill('#phone-restore [name=secret]', filePass);
  await page.click('#phone-restore [type=submit]');
  await tapNative(/^OK$/i);
  await page.waitForSelector('.hero-summary');
  assert.equal(await income(), 321000);
  pass(
    'new phone: Restore a backup on the first screen led to the file picker, and a file made on a computer opened',
  );
}
if (part === 'all' || part === 'swap') {
  /* Ember is closed halfway through opening the budget that was set aside */
  await start({ fresh: true });
  await page.waitForSelector('#phone-protect');
  await setup();
  await plan('4200');
  await page.click('#phone-lock');
  await page.waitForSelector('#phone-over');
  await page.click('#phone-over');
  await page.click('.phone-choice .primary');
  await page.waitForSelector('#phone-protect');
  await setup('a second fictional phrase');
  await plan('900');
  await pause(6000);
  await page.evaluate(async () => {
    const { callNative, saveSeq } = await import('./platform.mjs');
    const { items } = await callNative('listArchives');
    const raw = localStorage.getItem('ember-budget-v1');
    await callNative('archive', { raw });
    await callNative('writeCopy', { seq: saveSeq() + 1, raw: items[0].raw });
  });
  await stop();
  await start();
  await unlock();
  assert.equal(await income(), 420000);
  await settings();
  await page.waitForSelector('.phone-archive button');
  assert.equal((await page.$$('.phone-archive button')).length, 1);
  await page.click('#rotate-key');
  await page.fill('.ledger-lock [name=secret]', secret);
  await page.click('.ledger-lock [type=submit]');
  await page.waitForSelector('#safety-code');
  const code = (await page.textContent('#safety-code')).trim();
  await page.fill('[name=master]', 'a fourth fictional phrase');
  await page.fill('[name=repeat]', 'a fourth fictional phrase');
  await page.fill('[name=confirm]', code.slice(-8));
  await page.click('.ledger-lock [type=submit]');
  await page.waitForFunction(() => document.querySelector('#lock-title')?.textContent === 'Unlock Ember');
  await unlock('a fourth fictional phrase');
  assert.equal(await income(), 420000);
  pass('closed halfway through switching budgets: the switch finished, the other is still listed, and the passphrase can change');
}
await close();
