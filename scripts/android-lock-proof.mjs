// Fingerprint unlock and the Back button on the real Android app. The emulator needs a screen lock
// and one enrolled fingerprint (Settings > Fingerprint, then `adb emu finger touch 1`).
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { APP, adb, close, open, pause, shell, stop } from './android-driver.mjs';
const SHOTS = 'studio-pass/lock';
await mkdir(SHOTS, { recursive: true });
const shot = async (name) => writeFile(`${SHOTS}/${name}.png`, adb('exec-out', 'screencap', '-p'));
const pass = (text) => console.log('PASS', text);
const finger = async (id) => {
  // The sensor listens only once Android's box has finished sliding in.
  for (
    let i = 0;
    !/"?state"?.*AUTHENTICATING|FingerprintAuthenticationClient/.test(
      shell('dumpsys fingerprint | head -60'),
    ) && i < 20;
    i++
  )
    await pause(200);
  await pause(1800);
  adb('emu', 'finger', 'touch', String(id));
  await pause(300);
  adb('emu', 'finger', 'remove');
};
const front = () =>
  shell('dumpsys activity activities').match(/topResumedActivity=.*?u0 (\S+?)\//)?.[1];
const back = async () => {
  shell('input keyevent KEYCODE_BACK');
  await pause(700);
};
const label = (page) => page.textContent('#phone-bio-toggle');
const secret = 'fictional phrase for tests';
const next = 'another fictional phrase';
async function setPhrase(page, phrase) {
  const code = (await page.textContent('#safety-code')).trim();
  await page.fill('[name=master]', phrase);
  await page.fill('[name=repeat]', phrase);
  await page.fill('[name=confirm]', code.slice(-8));
  await page.click('.ledger-lock [type=submit]');
  await page.waitForSelector('.ledger-lock [name=secret]');
  return code;
}
async function unlock(page, phrase) {
  await page.fill('.ledger-lock [name=secret]', phrase);
  await page.click('.ledger-lock [type=submit]');
  await page.waitForSelector('.content');
}
const settings = async (page) => {
  await page.evaluate(() => window.emberNavigate('settings'));
  await page.waitForSelector('#phone-bio-toggle');
};
let page = await open({ fresh: true });
await page.click('#phone-protect');
await setPhrase(page, secret);
await unlock(page, secret);
await page.fill('[name=income]', '4200');
await page.click('#start-plan .button.primary');
await page.waitForSelector('.hero-summary');
await page.evaluate(() => document.querySelector('#phone-lock').click());
await page.waitForSelector('.phone-show');
await page.fill('.ledger-lock [name=secret]', secret);
await page.click('.phone-show');
assert.equal(await page.getAttribute('.ledger-lock [name=secret]', 'type'), 'text');
await shot('shown');
await page.click('.ledger-lock [type=submit]');
await page.waitForSelector('.hero-summary');
pass('a passphrase can be shown, and still unlocks');
await settings(page);
await shot('settings');
assert.match(await label(page), /^Unlock with/);
await page.click('#phone-bio-toggle');
await finger(1);
await page.waitForFunction(() =>
  /^Turn off/.test(document.querySelector('#phone-bio-toggle')?.textContent ?? ''),
);
pass('fingerprint unlock turned on from Settings');

await stop();
page = await open();
await page.waitForSelector('#phone-biometric');
await pause(1200);
await shot('prompt');
await finger(2);
await pause(800);
assert.equal(await page.$('.content'), null);
await finger(1);
await page.waitForSelector('.hero-summary');
pass('a wrong finger stays locked, the right one opens the budget');

/* Back button */
await settings(page);
await back();
assert.equal(await page.getAttribute('.mobile-bottom-nav .active', 'data-view'), 'overview');
await page.click('.mobile-more-trigger');
await pause(300);
await back();
assert.equal(await page.$('.mobile-more-sheet:not([hidden])'), null);
await page.click('.mobile-add');
await page.waitForSelector('#quick-amount');
await back();
if (await page.$('.quick-overlay')) await back(); // The first press may only close the keyboard.
assert.equal(await page.$('.quick-overlay'), null);
assert.equal(front(), APP);
await back();
assert.notEqual(front(), APP);
assert.ok(shell('pidof ' + APP));
pass('Back closes a sheet, returns Home, then leaves without closing Ember');

await stop();
page = await open();
await page.waitForSelector('#phone-biometric');
await pause(1500);
await back(); // Dismisses the fingerprint box.
await unlock(page, secret);
await settings(page);
await page.click('#rotate-key');
await page.fill('.ledger-lock [name=secret]', secret);
await page.click('.ledger-lock [type=submit]');
await page.waitForSelector('#safety-code');
const code = await setPhrase(page, next);
await pause(800);
assert.equal(await page.$('#phone-biometric'), null);
await page.fill('.ledger-lock [name=secret]', secret);
await page.click('.ledger-lock [type=submit]');
await page.waitForFunction(() =>
  /Could not unlock/.test(document.querySelector('.ledger-lock [role=alert]').textContent),
);
await unlock(page, next);
await page.waitForSelector('.hero-summary');
pass('changing the passphrase cancels the old fingerprint shortcut and the old passphrase');

await stop();
page = await open();
await page.waitForSelector('.ledger-lock [name=secret]');
await page.click('.ledger-lock [data-other]');
await page.fill('.ledger-lock [name=secret]', code);
await page.click('.ledger-lock [type=submit]');
await page.waitForSelector('#safety-code');
await setPhrase(page, secret);
await unlock(page, secret);
await page.waitForSelector('.hero-summary');
pass('a forgotten passphrase was replaced with the safety pass');
await close();
