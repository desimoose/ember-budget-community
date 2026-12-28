// Photographs the sample month on the real Android app. Usage: android-tour.mjs <folder> [light|dark]
import { mkdir, writeFile } from 'node:fs/promises';
import { adb, close, open, pause, shell } from './android-driver.mjs';
const [folder = 'studio-pass/tour', mode = 'light'] = process.argv.slice(2);
await mkdir(folder, { recursive: true });
shell('cmd uimode night ' + (mode === 'dark' ? 'yes' : 'no'));
const page = await open({ fresh: true });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const shot = (name) => writeFile(`${folder}/${name}.png`, adb('exec-out', 'screencap', '-p'));
await page.waitForSelector('#phone-protect');
await shot('00-welcome');
await page.click('text=Try a sample month');
await page.waitForSelector('.hero-summary');
let n = 0;
for (const view of [
  'overview',
  'budget',
  'transactions',
  'bills',
  'goals',
  'accounts',
  'year',
  'insights',
  'import',
  'close',
  'help',
]) {
  await page.evaluate((v) => window.emberNavigate(v), view);
  await pause(1300);
  await shot(String(++n).padStart(2, '0') + '-' + view);
}
await page.evaluate(() => window.emberNavigate('overview'));
await page.click('.mobile-more-trigger');
await pause(400);
await shot('12-more');
await page.click('.more-close');
await page.click('.mobile-add');
await page.waitForSelector('#quick-amount');
// A real finger tap, so Android's keyboard opens.
const spot = await page.evaluate(() => {
  const r = document.querySelector('#quick-amount').getBoundingClientRect();
  return [r.x + r.width / 2, r.y + r.height / 2]
    .map((n) => Math.round(n * devicePixelRatio))
    .join(' ');
});
shell('input tap ' + spot);
await pause(1500);
await shot('13-add-keyboard');
if (errors.length) throw Error(errors.join('\n'));
await close();
