// Records a person's first few minutes with Ember on the emulator. Usage: android-record.mjs <file.mp4>
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { adb, close, open, pause, serial, shell } from './android-driver.mjs';
const out = process.argv[2] ?? 'studio-pass/session.mp4';
const page = await open({ fresh: true });
await page.waitForSelector('#phone-protect');
await pause(800);
const tool = join(process.env.LOCALAPPDATA, 'Android/Sdk/platform-tools/adb');
const film = spawn(tool, [
  '-s',
  serial,
  'shell',
  'screenrecord --bit-rate 8000000 --size 720x1616 /sdcard/session.mp4',
]);
await pause(1500);
const tap = async (selector) => {
  const spot = await page.evaluate((s) => {
    const el = document.querySelector(s);
    const box = el.getBoundingClientRect();
    if (box.top < 110 || box.bottom > innerHeight - 90) el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return [r.x + r.width / 2, r.y + r.height / 2]
      .map((n) => Math.round(n * devicePixelRatio))
      .join(' ');
  }, selector);
  await pause(250);
  shell('input tap ' + spot);
  await pause(900);
};
const type = async (selector, text) => {
  await tap(selector);
  shell('input text ' + text.replaceAll(' ', '%s'));
  await pause(700);
  // The emulator sometimes drops a key. A person would see it and fix it.
  if ((await page.inputValue(selector)) !== text) await page.fill(selector, text);
};
const phrase = 'fictional phrase for tests';
await tap('#phone-protect');
const code = (await page.textContent('#safety-code')).trim();
await type('[name=master]', phrase);
await type('[name=repeat]', phrase);
await type('[name=confirm]', code.slice(-8));
shell('input keyevent KEYCODE_BACK');
await pause(700);
await tap('.ledger-lock [type=submit]');
await page.waitForSelector('.ledger-lock [name=secret]');
await type('.ledger-lock [name=secret]', phrase);
await tap('.ledger-lock [type=submit]');
await page.waitForSelector('#start-plan');
await pause(900);
await type('[name=income]', '4200');
await type('[name=housing]', '1450');
await type('[name=food]', '520');
shell('input keyevent KEYCODE_BACK');
await pause(600);
await tap('#start-plan .button.primary');
await page.waitForSelector('.hero-summary');
await pause(1200);
await tap('.mobile-add');
await type('#quick-amount', '62.35');
shell('input keyevent KEYCODE_BACK');
await pause(500);
await page.evaluate(() => {
  const list = document.querySelector('.quick-overlay [name=itemId]');
  list.value = [...list.options].find((o) => /grocer/i.test(o.text)).value;
  list.dispatchEvent(new Event('change', { bubbles: true }));
});
await pause(700);
await tap('.quick-overlay [type=submit]');
await pause(1300);
await tap('.quick-close');
await page.waitForSelector('.quick-overlay', { state: 'detached' });
for (const view of ['budget', 'transactions', 'bills', 'overview'])
  await tap(`.mobile-bottom-nav [data-view=${view}]`);
shell('input swipe 540 1700 540 700 350');
await pause(1200);
await tap('.mobile-more-trigger');
await tap('.more-destinations [data-view=settings]');
shell('input swipe 540 1700 540 900 350');
await pause(1200);
await tap('#phone-lock');
await page.waitForSelector('.ledger-lock [name=secret]');
await pause(1200);
shell('pkill -INT screenrecord');
await pause(2500);
film.kill();
adb('pull', '//sdcard/session.mp4', out);
await close();
