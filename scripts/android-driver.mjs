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
  });
export const shell = (command) => adb('shell', command).trim();
export const pause = (ms) => new Promise((done) => setTimeout(done, ms));
let device;
export async function open({ fresh = false } = {}) {
  if (!/^emulator-/.test(serial) && fresh) throw Error('Clearing app data is only allowed on an emulator.');
  device ??= (await _android.devices()).find((d) => d.serial() === serial);
  if (!device) throw Error('Start an Android emulator first.');
  if (fresh) shell('pm clear ' + APP);
  shell(`am start -W -n ${APP}/.MainActivity`);
  const view = await device.webView({ pkg: APP });
  const page = await view.page();
  page.setDefaultTimeout(20000);
  return page;
}
export const stop = () => shell('am force-stop ' + APP);
export const close = () => device?.close();
