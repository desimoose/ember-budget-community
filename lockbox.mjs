import { argon2id, xchacha20poly1305 } from './vendor/crypto.mjs';
const encoder = new globalThis.TextEncoder();
const decoder = new globalThis.TextDecoder('utf-8', { fatal: true });
const bytes = (n) => crypto.getRandomValues(new Uint8Array(n));
function encode(b) {
  let text = '';
  for (let i = 0; i < b.length; i += 16384)
    text += String.fromCharCode(...b.subarray(i, i + 16384));
  return globalThis.btoa(text);
}
const decode = (s) => Uint8Array.from(globalThis.atob(s), (c) => c.charCodeAt(0));
export function safetyPass() {
  return Array.from(bytes(32), (v) => v.toString(16).padStart(2, '0'))
    .join('')
    .match(/.{8}/g)
    .join('-')
    .toUpperCase();
}
function recoveryKey(text) {
  const cleaned = text.replace(/[\s-]/g, '');
  if (!/^[0-9a-f]{64}$/i.test(cleaned)) throw Error('Invalid safety pass.');
  return Uint8Array.from(cleaned.match(/../g), (x) => parseInt(x, 16));
}
async function derive(secret, salt) {
  if (decode(salt).length !== 16) throw Error('Invalid salt.');
  return argon2id({
    password: encoder.encode(secret),
    salt: decode(salt),
    parallelism: 1,
    iterations: 3,
    memorySize: 65536,
    hashLength: 32,
    outputType: 'binary',
  });
}
const purpose = (name) => encoder.encode('ember/v1/' + name);
export function protect(key, text, name) {
  const nonce = bytes(24);
  const clear = encoder.encode(text);
  try {
    const ciphertext = xchacha20poly1305(key, nonce, purpose(name)).encrypt(clear);
    return encode(nonce) + encode(ciphertext);
  } finally {
    clear.fill(0);
  }
}
export function reveal(key, box, name) {
  const nonce = decode(box.slice(0, 32));
  const clear = xchacha20poly1305(key, nonce, purpose(name)).decrypt(decode(box.slice(32)));
  try {
    return decoder.decode(clear);
  } finally {
    clear.fill(0);
  }
}
export function identity(r) {
  const fields = [r.emberVault, r.salt, r.master, r.safety];
  if (r.emberVault === 2) fields.push(r.pending ?? null);
  return JSON.stringify(fields);
}
export function sealLedger(key, raw, r) {
  return protect(key, raw, 'ledger/' + identity(r));
}
export function readLedger(key, r) {
  return reveal(key, r.data, 'ledger/' + identity(r));
}
export async function makeVault(raw, secret, pass, previous) {
  if (secret.trim().length < 15) throw Error('Use at least 15 characters.');
  const salt = encode(bytes(16)),
    key = bytes(32);
  const master = await derive(secret, salt),
    recovery = recoveryKey(pass);
  try {
    const record = {
      emberVault: 2,
      salt,
      master: protect(master, encode(key), 'master'),
      safety: protect(recovery, encode(key), 'safety'),
    };

    // A durable migration marker allows interrupted history conversion to resume.
    record.pending = protect(key, previous ? encode(previous) : 'plain', 'migration');
    record.data = sealLedger(key, raw, record);
    return { record, key };
  } finally {
    master.fill(0);
    recovery.fill(0);
  }
}
export async function unwrap(record, secret, safety = false) {
  if (![1, 2].includes(record.emberVault)) throw Error('Unsupported vault.');
  const wrapping = safety ? recoveryKey(secret) : await derive(secret, record.salt);
  try {
    const role = safety ? 'safety' : 'master';
    return decode(reveal(wrapping, record[role], role));
  } finally {
    wrapping.fill(0);
  }
}

export function decodeLedger(record, key) {
  const raw = readLedger(key, record);
  const prior = record.pending ? reveal(key, record.pending, 'migration') : null;
  return { key, raw, previous: prior && prior !== 'plain' ? decode(prior) : null };
}
export async function openVault(record, secret, safety = false) {
  const key = await unwrap(record, secret, safety);
  try {
    return decodeLedger(record, key);
  } catch (error) {
    key.fill(0);
    throw error;
  }
}
