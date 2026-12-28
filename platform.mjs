// The one place that knows whether Ember runs inside the phone app. The website, the Windows app
// and self-hosted copies take the browser path everywhere below.
const bridge = globalThis.Capacitor;
export const native = bridge?.isNativePlatform?.() === true;
export const device = native ? 'phone' : 'browser';
export const callNative = (method, options = {}) => bridge.nativePromise('Ember', method, options);
// Phone-only screens. They ship only in the phone build, so nothing else may import them.
export const phone = () => import('./phone.mjs');

const SEQ = 'ember-save-seq';
export const saveSeq = () => Number(localStorage.getItem(SEQ)) || 0;
export const setSaveSeq = (value) => localStorage.setItem(SEQ, String(value));

// Resolves true once the file was handed over, false when the person cancelled. A browser cannot
// say whether a download finished, so it answers true as soon as the download is requested.
export let lastSaveChecked = false;
export async function saveFile(name, contents, type = 'application/octet-stream') {
  const blob = contents instanceof Blob ? contents : new Blob([contents], { type });
  if (native) {
    // `checked` means the phone read the file back and it matched.
    const { saved, checked } = await callNative('saveFile', { name, type, data: await blob.text() });
    lastSaveChecked = checked === true;
    return saved;
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  return true;
}

// Every write of the real ledger goes through here. On a phone the newest encrypted ledger is also
// kept in a private file outside the web view. A readable ledger is never copied: the phone asks
// for a passphrase before the first budget, and a half-converted record waits for its final write.
export let copyFailed = false;
export function storeLedger(key, text) {
  localStorage.setItem(key, text);
  if (!native) return;
  let record;
  try {
    record = JSON.parse(text);
  } catch {
    return;
  }
  if (!record?.emberVault || record.pending) return;
  const seq = saveSeq() + 1;
  try {
    setSaveSeq(seq);
  } catch {
    /* The copy still carries the higher number. */
  }
  writeCopy(seq, text);
}
// The native side writes in the order it is asked, so a later save always wins.
export async function writeCopy(seq, raw) {
  try {
    await callNative('writeCopy', { seq, raw });
    copyFailed = false;
  } catch {
    copyFailed = true;
  }
}
