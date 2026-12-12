import { packCopy, unpackCopy, migrateCopy, current } from './secure-store.mjs';
import { STORAGE_KEY } from './state.mjs';
import { demo } from './workspace.mjs';
const encoder = new globalThis.TextEncoder();
function encode(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 16384)
    s += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return globalThis.btoa(s);
}
const decode = (s) => Uint8Array.from(globalThis.atob(s), (c) => c.charCodeAt(0));
async function getKey(secret, salt) {
  if (secret.length < 12) throw Error('Use at least 12 characters.');
  const base = await crypto.subtle.importKey('raw', encoder.encode(secret), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', iterations: 600000, salt },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}
export async function seal(raw, secret) {
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    await getKey(secret, salt),
    encoder.encode(raw),
  );
  return JSON.stringify({
    version: 1,
    salt: encode(salt),
    iv: encode(iv),
    data: encode(new Uint8Array(bytes)),
  });
}
export async function unseal(text, secret) {
  try {
    const { version, salt, iv, data } = JSON.parse(text);
    if (version !== 1 || decode(salt).length !== 16 || decode(iv).length !== 12) throw Error();
    return new globalThis.TextDecoder().decode(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: decode(iv) },
        await getKey(secret, decode(salt)),
        decode(data),
      ),
    );
  } catch {
    throw Error('Check your passphrase and encrypted file.');
  }
}
let db;
function open() {
  return (db ??= new Promise((resolve, reject) => {
    const req = globalThis.indexedDB.open('ember-recovery', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('copies', { autoIncrement: true });
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  }));
}
export async function copies(raw, label = '') {
  if (demo) return [];
  const database = await open();
  return new Promise((resolve, reject) => {
    const tx = database.transaction('copies', raw ? 'readwrite' : 'readonly'),
      store = tx.objectStore('copies');
    const keys = store.getAllKeys(),
      all = store.getAll();
    let list;
    all.onsuccess = () => {
      try {
        list = all.result.map(unpackCopy);
      } catch {
        tx.abort();
        return;
      }
      if (raw) {
        const existingKeys = keys.result;
        const existingRecords = list;
        const records = existingRecords.map((rec, i) => ({
          key: existingKeys[i],
          raw: rec.raw,
          time: rec.time,
          label: rec.label ?? '',
        }));
        const autoRecords = records.filter((r) => r.label === '');
        const lastAuto = autoRecords.at(-1);
        const willAdd = label !== '' || !lastAuto || lastAuto.raw !== raw;
        const addIfNeeded = (callback) => {
          if (willAdd) {
            const addReq = store.add(packCopy({ raw, time: Date.now(), label }));
            addReq.onsuccess = () => {
              const newKey = addReq.result;
              callback([...records, { key: newKey, raw, time: Date.now(), label }]);
            };
          } else {
            callback(records);
          }
        };
        addIfNeeded((allRecords) => {
          const auto = allRecords.filter((r) => r.label === '');
          const named = allRecords.filter((r) => r.label !== '');
          auto.sort((a, b) => a.key - b.key);
          named.sort((a, b) => a.key - b.key);
          const autoToDelete = auto.slice(0, Math.max(0, auto.length - 10));
          const namedToDelete = named.slice(0, Math.max(0, named.length - 10));
          for (const rec of [...autoToDelete, ...namedToDelete]) store.delete(rec.key);
        });
      }
    };
    tx.oncomplete = () => resolve(list.reverse());
    tx.onabort = () => reject(tx.error);
  });
}
export async function sendFile(handle, expected, next) {
  const current = await handle.getFile();
  if (current.size > 16000000 || (await current.text()) !== expected)
    throw Error('Shared file changed. Load it again or save a separate copy.');
  const writer = await handle.createWritable({ mode: 'exclusive' });
  await writer.write(next);
  await writer.close();
}

// Stage the authenticated ledger first. The single IndexedDB transaction either
// rewrites all checkpoints or none. Unlock can resume after an interruption.
export async function finishMigration(expected, key, previous) {
  const database = await open();
  await new Promise((resolve, reject) => {
    const tx = database.transaction('copies', 'readwrite');
    const cursor = tx.objectStore('copies').openCursor();
    cursor.onsuccess = () => {
      try {
        if (current() !== expected) throw Error('Ledger changed.');
        const row = cursor.result;
        if (!row) return;
        row.update(migrateCopy(row.value, key, previous));
        row.continue();
      } catch {
        tx.abort();
      }
    };
    tx.oncomplete = resolve;
    tx.onabort = () => reject(Error('Recovery history conversion failed.'));
  });
  if (current() !== expected) throw Error('Ledger changed.');
  const record = JSON.parse(expected);
  delete record.pending;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
  return record;
}
