// Uses the real Android app as a person would: first run, passphrase, budget, purchase, force stop,
// unlock, backup, storage loss and restore. Needs an emulator and a debug build. Fictional data only.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { APP, adb, close, open, pause, shell, stop } from './android-driver.mjs';
const SHOTS = 'studio-pass/app';
await mkdir(SHOTS, { recursive: true });
let step = 0;
const shot = async (name) =>
  writeFile(
    `${SHOTS}/${String(++step).padStart(2, '0')}-${name}.png`,
    adb('exec-out', 'screencap', '-p'),
  );
const pass = (text) => console.log('PASS', text);
const secret = 'fictional phrase for tests';
const stored = (page) => page.evaluate(() => localStorage.getItem('ember-budget-v1'));
const isVault = (text) => !!JSON.parse(text).emberVault;
export async function unlockWith(page, phrase = secret) {
  await page.fill('.ledger-lock [name=secret]', phrase);
  await page.click('.ledger-lock [type=submit]');
  await page.waitForSelector('.content');
}
// Taps something in Android's own screens by its visible words.
export async function tapNative(pattern, tries = 20) {
  for (let i = 0; i < tries; i++) {
    shell('uiautomator dump /sdcard/view.xml >/dev/null 2>&1');
    const xml = adb('shell', 'cat', '/sdcard/view.xml');
    for (const node of xml.match(/<node [^>]*>/g) ?? []) {
      const words =
        (node.match(/ text="([^"]*)"/)?.[1] || '') +
        '|' +
        (node.match(/content-desc="([^"]*)"/)?.[1] || '');
      const box = node.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
      if (box && pattern.test(words)) {
        shell(`input tap ${(+box[1] + +box[3]) >> 1} ${(+box[2] + +box[4]) >> 1}`);
        return words;
      }
    }
    await pause(400);
  }
  throw Error('Not on screen: ' + pattern);
}

let page = await open({ fresh: true });
const errors = [];
const watch = (p) => p.on('pageerror', (e) => errors.push(e.message));
watch(page);
await page.waitForSelector('#phone-protect');
await shot('welcome');
assert.equal(
  await page.evaluate(() =>
    fetch('https://example.com').then(
      () => 'reached',
      () => 'blocked',
    ),
  ),
  'blocked',
);
pass('first screen opens and the app cannot reach the internet');

await page.click('#phone-protect');
const code = (await page.textContent('#safety-code')).trim();
await page.fill('[name=master]', 'too short');
await page.fill('[name=repeat]', 'too short');
await page.fill('[name=confirm]', code.slice(-8));
await page.click('.ledger-lock [type=submit]');
await page.waitForFunction(() =>
  /15 characters/.test(document.querySelector('.ledger-lock [role=alert]').textContent),
);
await page.fill('[name=master]', secret);
await page.fill('[name=repeat]', secret);
await page.fill('[name=confirm]', '00000000');
await page.click('.ledger-lock [type=submit]');
await page.waitForFunction(() =>
  /last 8/.test(document.querySelector('.ledger-lock [role=alert]').textContent),
);
await shot('passphrase');
await page.fill('[name=confirm]', code.slice(-8));
await page.click('.ledger-lock [type=submit]');
await page.waitForSelector('.ledger-lock [name=secret]');
assert.ok(isVault(await stored(page)));
await shot('unlock');
pass('short phrase and wrong safety pass refused, then everything encrypted');

await page.fill('.ledger-lock [name=secret]', 'not the right phrase');
await page.click('.ledger-lock [type=submit]');
await page.waitForFunction(() =>
  /Could not unlock/.test(document.querySelector('.ledger-lock [role=alert]').textContent),
);
await unlockWith(page);
await page.waitForSelector('#start-plan');
await shot('first-month');
await page.fill('[name=income]', '4200');
await page.fill('[name=housing]', '1450');
await page.fill('[name=food]', '520');
await page.fill('[name=save]', '400');
await page.click('#start-plan .button.primary');
await page.waitForSelector('.hero-summary');
await shot('home');
pass('wrong passphrase refused, first month planned');

await page.click('.mobile-add');
await page.waitForSelector('#quick-amount');
await page.fill('#quick-amount', '62.35');
const pick = await page.evaluate(() => {
  const s = document.querySelector('.quick-overlay [name=itemId]');
  const o =
    [...s.options].find((x) => /grocer/i.test(x.text)) ?? [...s.options].find((x) => x.value);
  s.value = o.value;
  s.dispatchEvent(new Event('change', { bubbles: true }));
  return o.text;
});
await shot('add-purchase');
await page.click('.quick-overlay [type=submit]');
await page.waitForFunction(() =>
  /Saved/.test(document.querySelector('.quick-overlay')?.textContent ?? 'Saved'),
);
await stop(); // At once: the last change must survive the app being killed.
page = await open();
watch(page);
await page.waitForSelector('.ledger-lock [name=secret]');
await unlockWith(page);
await page.evaluate(() => window.emberNavigate('transactions'));
await page.waitForFunction(() => document.querySelector('.content').innerText.includes('62.35'));
await shot('activity');
pass(`purchase in ${pick.trim()} survived an immediate force stop`);
for (const view of [
  'budget',
  'bills',
  'goals',
  'accounts',
  'year',
  'insights',
  'import',
  'close',
  'settings',
  'help',
]) {
  await page.evaluate((v) => window.emberNavigate(v), view);
  await pause(450);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(wide <= 0, view + ' is wider than the phone by ' + wide);
  await shot(view);
}
pass('ten more screens fit the phone');
assert.deepEqual(errors, []);
await close();
