import { STORAGE_KEY } from './state.mjs';
import { storeLedger } from './platform.mjs';
import { identity, sealLedger, readLedger, protect, reveal } from './lockbox.mjs';
let session;
export const encrypted = () => !!session;
export function parseVault(value) {
  if (!value) return null;
  let result;
  try {
    result = JSON.parse(value);
  } catch {
    return null;
  }
  return result?.emberVault ? result : null;
}
// Compares the stored ledger with the phone's private copy before Ember reads or writes anything.
// Android can drop the last few seconds of web storage when the app is closed, so a copy with a
// higher save number is simply the later save. A person is asked only when that is not clear.
export function decideCopy(raw, seq, copy) {
  const record = parseVault(raw);
  // A copy that exists but will not open is never treated as absent, or it would be written over.
  if (copy?.unreadable) return record ? 'refresh' : 'unreadable';
  if (!copy?.raw) return record ? 'refresh' : 'none';
  if (raw === copy.raw) return seq === copy.seq ? 'none' : 'renumber';
  if (raw === null) return 'missing';
  let readable = true;
  try {
    readable = JSON.parse(raw) !== null;
  } catch {
    readable = false;
  }
  if (!readable) return 'damaged';
  if (copy.seq > seq) return 'catchup';
  // Protection was interrupted. Unlocking finishes it, and that final write replaces the copy.
  if (!record || record.pending) return record ? 'none' : 'damaged';
  return seq > copy.seq ? 'refresh' : 'differs';
}
export const current = () => localStorage.getItem(STORAGE_KEY);
export function activate(record, key) {
  forget();
  session = { id: identity(record), key };
}
export function forget() {
  session?.key.fill(0);
  session = null;
}
export function sameSession(raw = current()) {
  const record = parseVault(raw);
  return session ? !!record && !record.pending && session.id === identity(record) : !record;
}
function check(raw) {
  if (!sameSession(raw)) throw Error('Ledger lock changed. Reload before continuing.');
}
export const ledgerStore = {
  getItem() {
    const raw = current();
    check(raw);
    return session ? readLedger(session.key, parseVault(raw)) : raw;
  },
  setItem(name, text, expected) {
    if (name !== STORAGE_KEY) throw Error('Unknown ledger key.');
    const raw = current();
    check(raw);
    if (
      expected !== undefined &&
      (session ? readLedger(session.key, parseVault(raw)) : raw) !== expected
    )
      throw Error('Budget changed in another tab. Reload before saving.');
    if (!session) return storeLedger(name, text);
    const record = parseVault(raw);
    record.data = sealLedger(session.key, text, record);
    storeLedger(name, JSON.stringify(record));
  },
};
// For fingerprint or face unlock only: hands the key to the phone's own key store.
export const sessionKey = () => session && { id: session.id, key: session.key.slice() };
// Device credentials must never share the backup/checkpoint encryption context.
export function syncCredentials(value) {
  check(current());
  if (!session) throw Error('Unlock first.');
  return typeof value === 'string'
    ? JSON.parse(reveal(session.key, value, 'sync-link'))
    : protect(session.key, JSON.stringify(value), 'sync-link');
}
export function packCopy(record, key) {
  if (!key) {
    check(current());
    key = session?.key;
  }
  return key ? { sealed: protect(key, JSON.stringify(record), 'copy') } : record;
}
export function unpackCopy(record) {
  check(current());
  if (!session) {
    if (record.sealed) throw Error('Locked history.');
    return record;
  }
  return JSON.parse(reveal(session.key, record.sealed, 'copy'));
}
export function migrateCopy(entry, key, previous) {
  if (!entry.sealed) {
    if (previous || typeof entry.raw !== 'string') throw Error('Unexpected recovery data.');
    return packCopy(entry, key);
  }
  try {
    reveal(key, entry.sealed, 'copy');
    return entry;
  } catch {
    if (!previous) throw Error('Unable to read recovery history.');
    return packCopy(JSON.parse(reveal(previous, entry.sealed, 'copy')), key);
  }
}
