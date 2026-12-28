import { readLedger, sealLedger, reveal, protect } from './lockbox.mjs';
import { packCopy, unpackCopy, migrateCopy, current } from './secure-store.mjs';
import { STORAGE_KEY } from './state.mjs';
import { readAnyVersion, UPGRADE_LABEL } from './schema.mjs';
import { demo } from './workspace.mjs';
import { storeLedger } from './platform.mjs';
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
  if (secret.trim().length < 12) throw Error('Use at least 12 characters.');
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
    const deadline = setTimeout(() => reject(Error('Recovery history timed out.')), 12000);
    req.addEventListener('success', () => clearTimeout(deadline));
    req.addEventListener('error', () => clearTimeout(deadline));
    req.onupgradeneeded = () => req.result.createObjectStore('copies', { autoIncrement: true });
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(Error('Close other Ember tabs.'));
    req.onsuccess = () => {
      req.result.onversionchange = () => {
        req.result.close();
        db = null;
      };
      resolve(req.result);
    };
  }));
}
export async function copies(raw, label = '', { pinned = false } = {}) {
  if (demo) return [];
  const database = await open();
  return new Promise((resolve, reject) => {
    const tx = database.transaction('copies', raw ? 'readwrite' : 'readonly'),
      store = tx.objectStore('copies');
    const keys = store.getAllKeys(),
      all = store.getAll();
    let list,
      skipped = 0;
    all.onsuccess = () => {
      const records = [];
      for (const [i, row] of all.result.entries()) {
        try {
          const rec = unpackCopy(row);
          if (typeof rec.raw !== 'string' || !Number.isFinite(rec.time)) throw Error();
          records.push({
            key: keys.result[i],
            raw: rec.raw,
            time: rec.time,
            label: rec.label ?? '',
            pinned: !!rec.pinned,
          });
        } catch {
          skipped++;
        }
      }
      list = records.slice();
      if (raw) {
        const autoRecords = records.filter((r) => r.label === '');
        const lastAuto = autoRecords.at(-1);
        const last = label ? records.at(-1) : lastAuto;
        const willAdd = pinned
          ? !records.some((r) => r.pinned && r.raw === raw)
          : !last || last.raw !== raw || last.label !== label;
        const addIfNeeded = (callback) => {
          if (willAdd) {
            const record = pinned
              ? { raw, time: Date.now(), label, pinned: true }
              : { raw, time: Date.now(), label };
            const addReq = store.add(packCopy(record));
            addReq.onsuccess = () => {
              const newKey = addReq.result;
              callback([
                ...records,
                { key: newKey, raw, time: record.time, label, pinned: !!pinned },
              ]);
            };
          } else {
            callback(records);
          }
        };
        addIfNeeded((allRecords) => {
          // Pinned copies are never evicted by the 10-copy limit.
          const auto = allRecords.filter((r) => r.label === '' && !r.pinned);
          const named = allRecords.filter((r) => r.label !== '' && !r.pinned);
          auto.sort((a, b) => a.key - b.key);
          named.sort((a, b) => a.key - b.key);
          const autoToDelete = auto.slice(0, Math.max(0, auto.length - 10));
          const namedToDelete = named.slice(0, Math.max(0, named.length - 10));
          for (const rec of [...autoToDelete, ...namedToDelete]) store.delete(rec.key);
        });
      }
    };
    tx.oncomplete = () => {
      if (skipped) list.skipped = skipped;
      resolve(list.reverse());
    };
    tx.onabort = () => reject(tx.error);
  });
}
// Deletes exactly one recovery record by key. Used only when the user deletes the pinned copy.
export async function deleteCopy(key) {
  const database = await open();
  return new Promise((resolve, reject) => {
    const tx = database.transaction('copies', 'readwrite');
    tx.objectStore('copies').delete(key);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}

// Keeps the stored version 1 text as a pinned recovery copy. Resolves true only when the
// copy is really there after the write. IndexedDB errors reject. Demo mode returns false.
export async function pinUpgradeCopy(raw) {
  return pinCopy(raw, UPGRADE_LABEL);
}
// Keeps `raw` as a pinned (never evicted) recovery copy and resolves true only when it is
// really there after the write.
export async function pinCopy(raw, label) {
  await copies(raw, label, { pinned: true });
  const list = await copies();
  return list.some((r) => r.raw === raw && r.pinned === true);
}

export async function sendFile(handle, expected, next) {
  const current = await handle.getFile();
  if (current.size > 16000000 || (await current.text()) !== expected)
    throw Error('Shared file changed. Load it again or save a separate copy.');
  const writer = await handle.createWritable({ mode: 'exclusive' });
  try {
    const latest = await handle.getFile();
    if (latest.size > 16000000 || (await latest.text()) !== expected)
      throw Error('Shared file changed. Save a separate copy.');
    await writer.write(next);
    await writer.close();
  } catch (error) {
    try {
      await writer.abort();
    } catch {
      /* Already closed. */
    }
    throw error;
  }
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
        const entry = row.value;
        const converted = migrateCopy(entry, key, previous);
        if (converted !== entry) row.update(converted);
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
  const raw = readLedger(key, record);
  // A reset changes the local encryption key. Rewrap the device link before
  // clearing pending, so retrying an interrupted migration remains safe.
  const linked = localStorage.getItem('ember-linked-v1');
  if (previous && linked) {
    let credentials;
    try {
      credentials = reveal(previous, linked, 'sync-link');
    } catch {
      /* Already migrated or unreadable. Never block access to local budgets. */
    }
    if (credentials)
      localStorage.setItem('ember-linked-v1', protect(key, credentials, 'sync-link'));
  }
  delete record.pending;
  record.emberVault = 2;
  record.data = sealLedger(key, raw, record);
  storeLedger(STORAGE_KEY, JSON.stringify(record));
  return record;
}

export async function lastHealthyCopy(key) {
  const database = await open();
  return new Promise((resolve, reject) => {
    const tx = database.transaction('copies', 'readonly');
    const cursor = tx.objectStore('copies').openCursor(null, 'prev');
    cursor.onsuccess = () => {
      const row = cursor.result;
      if (!row) {
        resolve(null);
        return;
      }
      try {
        const entry = JSON.parse(reveal(key, row.value.sealed, 'copy'));
        readAnyVersion(entry.raw);
        resolve(entry);
      } catch {
        row.continue();
      }
    };
    tx.onabort = () => reject(tx.error);
  });
}
