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
let page;
const start = async (options) => {
  page = await open(options);
  // Left alone on purpose: Android's own box is tapped below, as a person would.
  page.on('dialog', () => {});
  return page;
};
const alertHas = (pattern, where) =>
  page.waitForFunction(([p, w]) => new RegExp(p).test(document.querySelector(w)?.textContent ?? ''), [pattern, where]);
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
    return Object.values(state.months).flatMap((m) => m.groups).filter((g) => /income/i.test(g.name)).flatMap((g) => g.items).reduce((n, i) => n + (i.planned ?? 0), 0);
  });
const settings = async () => {
  await page.evaluate(() => window.emberNavigate('settings'));
  await page.waitForSelector('#phone-save');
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
      const words = [node.match(/ text="([^"]*)"/)?.[1], node.match(/content-desc="([^"]*)"/)?.[1]].filter(Boolean).join('|');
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
    return [r.x + r.width / 2, r.y + r.height / 2].map((n) => Math.round(n * devicePixelRatio)).join(' ');
  }, selector);
  await pause(300);
  shell('input tap ' + spot);
};

shell('rm -f /sdcard/Download/Ember-*');
await start({ fresh: true });
await page.waitForSelector('#phone-protect');
await setup();
await plan('4200');

/* Backup */
await settings();
await page.fill('#phone-save [name=secret]', filePass);
await page.fill('#phone-save [name=again]', filePass + 'x');
await page.click('#phone-save button');
await alertHas('don.t match', '#phone-save [role=status]');
await page.fill('#phone-save [name=again]', filePass);
await page.click('#phone-save button');
await pause(1500);
await shot('picker');
shell('input keyevent KEYCODE_BACK');
await alertHas('not saved', '#phone-save [role=status]');
assert.equal(await page.evaluate(() => localStorage.getItem('ember-exported')), null);
pass('mismatched passphrases and a cancelled save are both reported, and no backup time is recorded');
if (!(await page.inputValue('#phone-save [name=secret]'))) {
  await page.fill('#phone-save [name=secret]', filePass);
  await page.fill('#phone-save [name=again]', filePass);
}
await page.click('#phone-save button');
await tapNative(/^SAVE$/i);
await alertHas('saved and checked', '#phone-save [role=status]');
await shot('saved');
const name = shell('ls /sdcard/Download').split(/\s+/).find((f) => f.startsWith('Ember-'));
assert.match(name, /^Ember-\d{4}-\d\d-\d\d\.ember$/);
adb('pull', '/sdcard/Download/' + name, SHOTS + '/backup.ember');
const text = await readFile(SHOTS + '/backup.ember', 'utf8');
assert.doesNotMatch(text, /Income|Groc|4200/);
const state = readAnyVersion(await unseal(text, filePass)).state;
assert.ok(Object.keys(state.months).length);
await assert.rejects(unseal(text, 'the wrong phrase'));
pass(`${name} is unreadable without its passphrase and opens with the code Windows and the web use`);

/* Restore over a different budget */
await page.evaluate(async () => {
  const { ledgerStore } = await import('./secure-store.mjs');
  const raw = ledgerStore.getItem('ember-budget-v1');
  const s = JSON.parse(raw);
  Object.values(s.months).flatMap((m) => m.groups).filter((g) => /income/i.test(g.name)).forEach((g) => (g.items[0].planned = 10000));
  ledgerStore.setItem('ember-budget-v1', JSON.stringify(s), raw);
});
assert.equal(await income(), 10000);
await tapPage('#phone-restore .file-label');
await tapNative(new RegExp('^' + name.replaceAll('.', '\\.') + '$'));
await page.waitForSelector('#phone-open:not([hidden])');
await page.fill('#phone-restore [name=secret]', 'the wrong phrase');
await page.click('#phone-restore button');
await alertHas('unchanged', '#phone-restore [role=status]');
assert.equal(await income(), 10000);
await page.fill('#phone-restore [name=secret]', filePass);
await page.click('#phone-restore button');
await tapNative(/^CANCEL$/i);
await pause(500);
assert.equal(await income(), 10000);
await tapPage('#phone-restore .file-label');
await tapNative(new RegExp('^' + name.replaceAll('.', '\\.') + '$'));
await page.fill('#phone-restore [name=secret]', filePass);
await page.click('#phone-restore button');
await tapNative(/^OK$/i);
await page.waitForSelector('.hero-summary');
assert.equal(await income(), 420000);
pass('picked the backup in Android, a wrong passphrase and Cancel changed nothing, the right one restored 4,200.00');

/* A file made elsewhere, with thousands of entries, comes in */
const big = structuredClone(state);
const month = Object.values(big.months)[0];
const line = month.groups.find((g) => !/income/i.test(g.name)).items[0].id;
month.transactions = Array.from({ length: 6000 }, (_, i) => ({ id: 'big-' + i, itemId: line, amount: 100 + i, date: big.selectedMonth + '-10', note: 'Fictional entry ' + i, refund: false }));
await writeFile(SHOTS + '/big.ember', await seal(JSON.stringify(big), filePass));
adb('push', SHOTS + '/big.ember', '/sdcard/Download/Ember-big.ember');
await settings();
await tapPage('#phone-restore .file-label');
await tapNative(/^Ember-big\.ember$/);
await page.waitForSelector('#phone-open:not([hidden])');
await page.fill('#phone-restore [name=secret]', filePass);
await page.click('#phone-restore button');
await tapNative(/^OK$/i);
await page.waitForSelector('.hero-summary', { timeout: 60000 });
await settings();
await page.fill('#phone-save [name=secret]', filePass);
await page.fill('#phone-save [name=again]', filePass);
await page.click('#phone-save button');
await tapNative(/^SAVE$/i);
await alertHas('saved and checked', '#phone-save [role=status]');
pass('6,000 entries restored and backed up again');

/* Storage lost while the app was closed */
const lose = async () => {
  await page.evaluate(() => localStorage.clear());
  await pause(6000); // Let Chromium write the loss to disk.
  await stop();
};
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
await page.click('.phone-archive button');
await page.click('.phone-choice .primary');
await unlock('a second fictional phrase');
assert.equal(await income(), 90000);
pass('starting fresh set the old budget aside, and both open again with their own passphrases');
await close();
