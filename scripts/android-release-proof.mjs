// Uses the finished release build by touch alone. Release builds refuse browser tooling, and code
// shrinking can break native features that work in a debug build. Usage: node ... <signed.apk>
import assert from 'node:assert/strict';
import { APP, adb, pause, serial, shell } from './android-driver.mjs';
if (!/^emulator-/.test(serial))
  throw Error('This test clears Ember’s data, so it runs only on an emulator.');
const apk = process.argv[2];
const pass = (text) => console.log('PASS', text);
const nodes = () => {
  for (let i = 0; i < 6; i++) {
    try {
      shell('uiautomator dump /sdcard/view.xml');
      return [...adb('shell', 'cat', '/sdcard/view.xml').matchAll(/<node [^>]*>/g)].map(([n]) => {
        const get = (k) => n.match(new RegExp(` ${k}="([^"]*)"`))?.[1] ?? '';
        const [x1, y1, x2, y2] = get('bounds').match(/\d+/g).map(Number);
        return {
          text: get('text') || get('content-desc'),
          kind: get('class'),
          x: (x1 + x2) >> 1,
          y: (y1 + y2) >> 1,
          tall: y2 - y1,
        };
      });
    } catch {
      /* Still moving. */
    }
  }
  throw Error('Could not read the screen.');
};
async function find(match, tries = 25) {
  let seen;
  for (let i = 0; i < tries; i++) {
    seen = nodes();
    const hit = seen.find((n) => n.tall > 0 && match(n));
    if (hit) return hit;
    await pause(300);
  }
  throw Error(
    'Not found. Saw: ' +
      seen
        .map((n) => n.text)
        .filter(Boolean)
        .join(' | ')
        .slice(0, 600),
  );
}
const tap = async (match) => {
  let n = await find(match);
  if (n.y > 2150) {
    // Scroll it clear of the bottom edge, as a thumb would.
    shell('input swipe 540 1500 540 900 300');
    await pause(700);
    n = await find(match);
  }
  // Tap only once it has stopped moving: closing the keyboard shifts the page.
  for (let again = await find(match); again.y !== n.y; again = await find(match)) n = again;
  shell(`input tap ${n.x} ${n.y}`);
  await pause(500);
  return n;
};
// uiautomator can report old positions for a moment after a web page scrolls, so look again.
const tapUntil = async (match, next) => {
  for (let i = 0; i < 3; i++) {
    await tap(match);
    try {
      return await find(next, 4);
    } catch {
      /* Read the screen again and retry. */
    }
  }
  return find(next, 1);
};
const words = (re) => (n) => re.test(n.text);
const fields = () => nodes().filter((n) => /EditText/.test(n.kind) && n.tall > 20);
const type = async (n, text) => {
  shell(`input tap ${n.x} ${n.y}`);
  await pause(700);
  shell('input text ' + text.replaceAll(' ', '%s'));
  await pause(300);
};
const hideKeyboard = async () => {
  if (/mInputShown=true/.test(shell('dumpsys input_method'))) {
    shell('input keyevent KEYCODE_BACK');
    await pause(600);
  }
};
adb('install', '-r', apk);
await pause(6000); // Clearing data while Android finishes an install kills the next start.
shell('pm clear ' + APP);
const backups = () => (shell('ls /sdcard/Download').match(/^Ember-/gm) ?? []).length;
const already = backups();
await pause(1500);
shell(`am start -W -n ${APP}/.MainActivity`);
await tap(words(/^Choose a passphrase$/));
const phrase = 'fictional phrase for tests';
await pause(1500);
await hideKeyboard();
const code = (await find(words(/^([0-9A-F]{8}-){7}[0-9A-F]{8}$/))).text;
await type(fields()[0], phrase);
await hideKeyboard();
await type(fields()[1], phrase);
await hideKeyboard();
await type(fields().at(-1), code.slice(-8));
await hideKeyboard();
await tapUntil(words(/^Encrypt and lock$/), words(/^Unlock Ember$/));
await type(fields()[0], phrase);
await hideKeyboard();
await tap((n) => n.text === 'Unlock' && /Button/.test(n.kind));
await find(words(/^Plan your first month$/));
pass('release build: first run, encryption and unlock work by touch');

const image = adb('exec-out', 'screencap', '-p');
assert.ok(image.length < 40000, 'the screenshot shows something: ' + image.length + ' bytes');
pass('release build: screenshots come out blank');

await tap(words(/^More/));
await tap(words(/^Settings$/));
await find(words(/^Encrypted backup$/));
await tapUntil(words(/^Save a backup/), words(/^Type it again$/));
shell('input swipe 540 1500 540 1100 400');
await pause(600);
// Reads each field back after typing. The emulator can drop a key, or tap where the field used to be.
for (const index of [0, 1])
  for (let i = 0; i < 4 && fields()[index].text !== 'fictional backup phrase'; i++) {
    const field = fields()[index];
    shell(`input tap ${field.x} ${field.y}`);
    await pause(900);
    shell('input keycombination 113 29');
    shell('input keyevent KEYCODE_DEL');
    shell('input text fictional%sbackup%sphrase');
    await pause(500);
    await hideKeyboard();
  }
await tapUntil(words(/^Save backup file$/), (n) => /^save$/i.test(n.text));
await tap((n) => /^save$/i.test(n.text));
await find(words(/Backup saved and checked/));
assert.equal(backups(), already + 1);
pass('release build: backup file saved and read back');

shell('am force-stop ' + APP);
shell(`am start -W -n ${APP}/.MainActivity`);
await find(words(/^Unlock Ember$/));
assert.doesNotMatch(shell('dumpsys package ' + APP), /android\.permission\.INTERNET/);
pass('release build: locked again after closing, and holds no internet permission');
