// Added to the app only by the test workflow, never to a release. Checks inside the real web view
// what cannot be checked on Windows, then leaves its result in the app's private folder.
import { callNative } from './platform.mjs';
import { makeVault, openVault, safetyPass } from './lockbox.mjs';
import { seal, unseal } from './vault.mjs';
const result = {};
const check = async (name, work) => {
  try {
    result[name] = (await work()) || 'ok';
  } catch (error) {
    result[name] = 'FAILED ' + (error?.message || error);
  }
};
const must = (ok) => {
  if (!ok) throw Error('not true');
};
await check('secure context', () => must(isSecureContext));
await check('web locks', () => navigator.locks.request('selftest', () => {}));
await check('vault', async () => {
  const start = performance.now();
  const { record } = await makeVault('{"a":1}', 'a fictional phrase', safetyPass());
  must((await openVault(record, 'a fictional phrase')).raw === '{"a":1}');
  return 'ok ' + Math.round(performance.now() - start) + 'ms';
});
await check('backup file', async () => must((await unseal(await seal('{"a":1}', 'a fictional phrase'), 'a fictional phrase')) === '{"a":1}'));
await check('indexeddb', () => new Promise((ok, no) => {
  const r = indexedDB.open('selftest', 1);
  r.onsuccess = () => ok();
  r.onerror = () => no(r.error);
}));
await check('no internet', async () => {
  const reached = await fetch('https://example.com').then(() => true, () => false);
  must(!reached);
});
await check('safety copy', async () => {
  const raw = '{"emberVault":2,"data":"x"}';
  await callNative('writeCopy', { seq: 7, raw });
  const copy = await callNative('readCopy');
  must(copy.seq === 7 && copy.raw === raw);
  let refused = false;
  await callNative('writeCopy', { seq: 8, raw: '{"version":3}' }).catch(() => (refused = true));
  must(refused);
  await callNative('removeCopy');
});
await check('biometric status', async () => 'ok ' + JSON.stringify(await callNative('biometricStatus')));
await check('screen', async () => {
  for (let i = 0; i < 50 && !document.querySelector('#phone-protect'); i++) await new Promise((r) => setTimeout(r, 100));
  must(document.querySelector('#phone-protect'));
  must(document.documentElement.scrollWidth <= innerWidth);
});
await callNative('writeCopy', { seq: 1, raw: JSON.stringify({ emberVault: 2, selftest: result }) });
