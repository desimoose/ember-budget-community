// Drives the real Android app through its web view. Debug builds only: release builds refuse this.
import { _android } from 'playwright';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
export const APP = 'io.github.desimoose.ember';
const sdk = process.env.ANDROID_HOME || join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk');
export const serial = process.env.EMBER_ANDROID || 'emulator-5580';
export const adb = (...args) =>
  execFileSync(join(sdk, 'platform-tools', 'adb'), ['-s', serial, ...args], {
    encoding: args[0] === 'exec-out' ? 'buffer' : 'utf8',
    maxBuffer: 1 << 27,
    timeout: 20000,
  });
export const shell = (command) => adb('shell', command).trim();
export const pause = (ms) => new Promise((done) => setTimeout(done, ms));
let device;
// Connect only after the app is up: attaching to a process that is being closed hangs for good.
export async function open({ fresh = false } = {}) {
  if (!/^emulator-/.test(serial) && fresh)
    throw Error('Clearing app data is only allowed on an emulator.');
  await close();
  if (fresh) shell('pm clear ' + APP);
  // The emulator sometimes stalls on the first start after an install.
  const start = `am start -W -n ${APP}/.MainActivity`;
  try {
    shell(start);
  } catch {
    shell('am force-stop ' + APP);
    shell(start);
  }
  for (let i = 0; !shell(`pidof ${APP} || true`) && i < 50; i++) await pause(100);
  const pid = shell('pidof ' + APP);
  for (let i = 0; !shell('cat /proc/net/unix').includes('webview_devtools_remote_' + pid); i++) {
    if (i > 50) throw Error('The app did not open a debuggable web view.');
    await pause(100);
  }
  device = (await _android.devices()).find((d) => d.serial() === serial);
  if (!device) throw Error('Start an Android emulator first.');
  const page = await (await device.webView({ pkg: APP })).page();
  page.setDefaultTimeout(15000);
  // Playwright pretends every page is in light mode and full motion unless told not to.
  await page.emulateMedia({ colorScheme: null, reducedMotion: null });
  return page;
}
export async function close() {
  const old = device;
  device = null;
  await old?.close();
}
export async function stop() {
  shell('am force-stop ' + APP);
  await close();
}
