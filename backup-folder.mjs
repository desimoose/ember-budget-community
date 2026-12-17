import { validateBackup } from './core.mjs';
import { sendFile } from './vault.mjs';

export const KEEP = 30;
// An optional -2 to -99 marks a second file on the same day, written when today's
// file is not one Ember can show it wrote (folder chosen again, record lost).
export const NAME_PATTERN =
  /^Ember-backup-([a-z0-9]{8})-(\d{4})-(\d{2})-(\d{2})(?:-([1-9]\d?))?\.ledger$/;

const DEVICE_PATTERN = /^[a-z0-9]{8}$/;
const DEVICE_KEY = 'ember-device-id';
const DB_NAME = 'ember-backup-folder';
const STORE = 'folder';
const RECORD_KEY = 'current';
const encoder = new globalThis.TextEncoder();

// Same encoding as vault.mjs, which is not exported.
function encode(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 16384)
    s += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return globalThis.btoa(s);
}

// Memory only. Never persisted.
let session = null;

export function supported(win = globalThis) {
  return 'showDirectoryPicker' in win;
}

export function deviceId(storage = globalThis.localStorage) {
  const stored = storage.getItem(DEVICE_KEY);
  if (typeof stored === 'string' && DEVICE_PATTERN.test(stored)) return stored;
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const id = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
  storage.setItem(DEVICE_KEY, id);
  return id;
}

export function backupName(device, date = new Date()) {
  if (!DEVICE_PATTERN.test(device)) throw new Error('Bad device ID.');
  const yyyy = String(date.getFullYear()).padStart(4, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `Ember-backup-${device}-${yyyy}-${mm}-${dd}.ledger`;
}

// Two non-extractable keys from one passphrase: an AES key with a fresh salt per
// session (recorded in every file, as vault.mjs does), and an HMAC key with a fixed
// per-device salt, so the "unchanged since the last backup" digest kept in
// IndexedDB says nothing about the ledger to anyone without the passphrase.
export async function deriveSessionKey(passphrase, device) {
  if (passphrase.trim().length < 12) throw Error('Use at least 12 characters.');
  device ??= deviceId();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const base = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, [
    'deriveKey',
  ]);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', iterations: 600000, salt },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt'],
  );
  const mac = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      iterations: 600000,
      salt: encoder.encode('ember-folder-digest:' + device),
    },
    base,
    { name: 'HMAC', hash: 'SHA-256', length: 256 },
    false,
    ['sign'],
  );
  return { key, salt, mac };
}

export async function sealWithKey(raw, current) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    current.key,
    encoder.encode(raw),
  );
  return JSON.stringify({
    version: 1,
    salt: encode(current.salt),
    iv: encode(iv),
    data: encode(new Uint8Array(bytes)),
  });
}

export function unlockBackups(next) {
  session = next;
}

export function lockBackups() {
  session = null;
}

export function hasKey() {
  return session !== null;
}

export async function prune(dir, device, keep = KEEP, protect = null) {
  const candidates = [];
  for await (const entry of dir.values()) {
    if (entry.kind !== 'file') continue;
    const match = NAME_PATTERN.exec(entry.name);
    if (!match || match[1] !== device) continue;
    // The file just written always survives, whatever dates the other names carry.
    if (entry.name === protect) {
      keep -= 1;
      continue;
    }
    const order = `${match[2]}-${match[3]}-${match[4]}-${(match[5] ?? '1').padStart(2, '0')}`;
    candidates.push({ name: entry.name, order });
  }
  // Newest day first, and within a day the highest suffix first.
  candidates.sort((a, b) => (a.order < b.order ? 1 : a.order > b.order ? -1 : 0));
  const removed = candidates.slice(keep).map((c) => c.name);
  for (const name of removed) await dir.removeEntry(name);
  return removed;
}

async function keyedDigest(mac, text) {
  const bytes = await crypto.subtle.sign('HMAC', mac, encoder.encode(text));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function readName(dir, name) {
  try {
    const file = await (await dir.getFileHandle(name)).getFile();
    return file.size > 16000000
      ? { taken: true, text: null }
      : { taken: true, text: await file.text() };
  } catch (error) {
    if (error?.name === 'NotFoundError') return { taken: false, text: '' };
    if (error?.name === 'TypeMismatchError') return { taken: true, text: null };
    throw error;
  }
}

// Today's file is rewritten only when it still holds exactly what Ember last wrote.
// Otherwise the first free (or empty) same-day name is used, so nothing Ember cannot
// account for is ever overwritten and a lost record never stops backups.
async function pickName(dir, device, now, last) {
  const base = backupName(device, now);
  const stem = base.slice(0, -'.ledger'.length);
  const today = (name) => name === base || new RegExp(`^${stem}-[1-9]\\d?\\.ledger$`).test(name);
  if (last?.name && today(last.name)) {
    const found = await readName(dir, last.name);
    if (found.text === last.text) return { name: last.name, expected: last.text };
  }
  for (let n = 1; n < 100; n++) {
    const name = n === 1 ? base : `${stem}-${n}.ledger`;
    const found = await readName(dir, name);
    if (!found.taken || found.text === '') return { name, expected: '' };
  }
  throw Error('The backup folder already holds 99 Ember files for today.');
}

export async function writeBackup({
  dir,
  raw,
  blocked,
  session: active,
  device,
  now = new Date(),
  last = null,
}) {
  if (blocked) return { skipped: 'blocked' };
  if (!active) return { skipped: 'no-key' };
  validateBackup(JSON.parse(raw));
  const digest = await keyedDigest(active.mac, raw);
  // Skip only when the last file is still in the folder with exactly what Ember wrote.
  if (last?.digest === digest && (await readName(dir, last.name)).text === last.text)
    return { skipped: 'unchanged' };
  const { name, expected } = await pickName(dir, device, now, last);
  const text = await sealWithKey(raw, active);
  const fh = await dir.getFileHandle(name, { create: true });
  try {
    await sendFile(fh, expected, text);
  } catch (error) {
    // Do not leave an empty Ember-named file behind to count toward the 30.
    if (expected === '') {
      try {
        if ((await fh.getFile()).size === 0) await dir.removeEntry(name);
      } catch {
        /* Best effort. */
      }
    }
    if (/Shared file changed/.test(error?.message))
      throw Error(
        'The backup file changed while Ember was writing it. The next backup uses a new file.',
      );
    throw error;
  }
  const result = { name, text, digest, time: now.getTime() };
  // The file is written. A failed prune must not lose the record of it.
  try {
    await prune(dir, device, KEEP, name);
  } catch (error) {
    result.pruneError = error?.message || 'Older backups could not be removed.';
  }
  return result;
}

// Browser only. IndexedDB is opened lazily so importing this module in Node is safe.
let dbPromise = null;

function openDb() {
  return (dbPromise ??= new Promise((resolve, reject) => {
    const req = globalThis.indexedDB.open(DB_NAME, 1);
    const fail = (error) => {
      clearTimeout(deadline);
      dbPromise = null;
      reject(error);
    };
    const deadline = setTimeout(() => fail(Error('Backup folder settings timed out.')), 12000);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onblocked = () => fail(Error('Close other Ember tabs.'));
    req.onerror = () => fail(req.error);
    req.onsuccess = () => {
      clearTimeout(deadline);
      req.result.onversionchange = () => {
        req.result.close();
        dbPromise = null;
      };
      resolve(req.result);
    };
  }));
}

async function store(mode) {
  const db = await openDb();
  return db.transaction(STORE, mode).objectStore(STORE);
}

function request(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadFolder() {
  return (await request((await store('readonly')).get(RECORD_KEY))) ?? null;
}

export async function saveFolder(record) {
  await request((await store('readwrite')).put(record, RECORD_KEY));
}

export async function forgetFolder() {
  await request((await store('readwrite')).delete(RECORD_KEY));
  lockBackups();
}

export async function permission(handle, ask = false) {
  const opts = { mode: 'readwrite' };
  let state = await handle.queryPermission(opts);
  if (state !== 'granted' && ask) state = await handle.requestPermission(opts);
  return state;
}

export async function backupNow({ raw, blocked }) {
  if (blocked) return { skipped: 'blocked' };
  const record = await loadFolder();
  if (!record) return { skipped: 'no-folder' };
  if ((await permission(record.handle)) !== 'granted') return { skipped: 'no-permission' };
  const result = await writeBackup({
    dir: record.handle,
    raw,
    blocked,
    session,
    device: deviceId(),
    last: record.last,
  });
  if (result.name) await saveFolder({ ...record, last: result });
  return result;
}
