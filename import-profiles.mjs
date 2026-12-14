// Saved bank import settings (PRD F2), kept in the ledger's version 2 `importProfiles` so the
// lock, backups and restore cover them. Pure: no DOM. core.mjs validates with this module.
import { DATE_FORMATS } from './parse.mjs';

// Before 2.0.0 the settings lived in plaintext localStorage under these keys. They are read once,
// moved into the ledger through the normal commit, then removed (B-6).
export const PROFILES_KEY = 'ember-import-profiles';
export const DAMAGED_KEY = 'ember-import-profiles-damaged';
const LEGACY_VERSION = 1;
export const PROFILE_LIMIT = 50;
const PROFILE_KEYS = [
  'id',
  'name',
  'headerHash',
  'accountId',
  'mapping',
  'dateFormat',
  'decimal',
  'delimiter',
  'signConvention',
  'skipRows',
];
const MAPPING_KEYS = [
  'date',
  'description',
  'amount',
  'debit',
  'credit',
  'direction',
  'category',
  'account',
];
const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

const isPlainObject = (value) => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};
const shortText = (value, max) =>
  typeof value === 'string' && value.length >= 1 && value.length <= max;
const profileNameKey = (name) => String(name).trim().toLowerCase();

function validMapping(m) {
  if (!isPlainObject(m)) return false;
  if (Object.keys(m).some((key) => !MAPPING_KEYS.includes(key))) return false;
  if (!shortText(m.date, 200) || !shortText(m.description, 200)) return false;
  const amountOk =
    m.amount !== undefined &&
    shortText(m.amount, 200) &&
    m.debit === undefined &&
    m.credit === undefined;
  const debitCreditOk =
    m.amount === undefined && shortText(m.debit, 200) && shortText(m.credit, 200);
  if (!amountOk && !debitCreditOk) return false;
  if (m.direction !== undefined && (m.amount === undefined || !shortText(m.direction, 200)))
    return false;
  for (const key of ['category', 'account'])
    if (m[key] !== undefined && !shortText(m[key], 200)) return false;
  return true;
}

/** True when a saved import profile has exactly the expected shape. */
export function validImportProfile(p) {
  if (!isPlainObject(p)) return false;
  const keys = Object.keys(p);
  if (keys.some((key) => !PROFILE_KEYS.includes(key))) return false;
  if (PROFILE_KEYS.some((key) => !keys.includes(key))) return false;
  if (typeof p.id !== 'string' || !/^ip-[a-z0-9]{8,24}$/.test(p.id)) return false;
  if (typeof p.name !== 'string' || p.name.trim().length < 1 || p.name.trim().length > 60)
    return false;
  if (typeof p.headerHash !== 'string' || !/^sha256:[0-9a-f]{64}$/.test(p.headerHash)) return false;
  if (p.accountId !== null && !shortText(p.accountId, 80)) return false;
  if (!validMapping(p.mapping)) return false;
  if (!DATE_FORMATS.includes(p.dateFormat)) return false;
  if (p.decimal !== '.' && p.decimal !== ',') return false;
  if (![',', ';', '\t'].includes(p.delimiter)) return false;
  if (p.signConvention !== 'bank' && p.signConvention !== 'reverse') return false;
  if (!Number.isInteger(p.skipRows) || p.skipRows < 0 || p.skipRows > 500) return false;
  return true;
}

/** The list with this profile first, replacing one with the same id or name. Pure. */
export function saveImportProfile(list, profile) {
  if (!validImportProfile(profile)) throw new Error('These import settings are incomplete.');
  const nameKey = profileNameKey(profile.name);
  const kept = (Array.isArray(list) ? list : []).filter(
    (p) => p.id !== profile.id && profileNameKey(p.name) !== nameKey,
  );
  return [structuredClone(profile), ...kept].slice(0, PROFILE_LIMIT);
}

/** The list without the profile with this id. Pure. */
export function deleteImportProfile(list, id) {
  return (Array.isArray(list) ? list : []).filter((p) => p.id !== id);
}

/** Profiles whose saved header hash matches, in list order. */
export function findImportProfiles(profiles, headerHash) {
  if (!Array.isArray(profiles)) return [];
  return profiles.filter((p) => p && p.headerHash === headerHash);
}

/** A new profile id: 'ip-' followed by 12 random characters from [a-z0-9]. */
export function newProfileId() {
  let out = '';
  const byte = new Uint8Array(1);
  while (out.length < 12) {
    globalThis.crypto.getRandomValues(byte);
    // 252 is the largest multiple of 36 below 256, so the modulo is unbiased.
    if (byte[0] < 252) out += ID_ALPHABET[byte[0] % 36];
  }
  return `ip-${out}`;
}

/** Valid profiles from the old localStorage key, as copies. Never throws; bad data gives []. */
export function loadImportProfiles(storage) {
  try {
    const raw = storage.getItem(PROFILES_KEY);
    if (typeof raw !== 'string') return [];
    const data = JSON.parse(raw);
    if (!isPlainObject(data) || data.version !== LEGACY_VERSION || !Array.isArray(data.profiles))
      return [];
    return data.profiles.filter(validImportProfile).map((p) => structuredClone(p));
  } catch {
    return [];
  }
}

// Save through the normal ledger lock. Read back through that same lock before touching
// either legacy key. Preserve an incomplete source verbatim, including malformed JSON,
// duplicate IDs and fields we cannot parse. Never execute or reactivate archived text.
export function migrateLegacyProfiles(storage, commit, readBack, warn = () => {}) {
  try {
    const raw = storage.getItem(PROFILES_KEY);
    const earlier = storage.getItem(DAMAGED_KEY);
    if (raw === null && earlier === null) return null;
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      // Unparseable input is archived verbatim below.
    }
    const candidates =
      isPlainObject(data) && data.version === LEGACY_VERSION && Array.isArray(data.profiles)
        ? data.profiles
        : null;
    let expected, count;
    const snapshot = (state) => JSON.stringify([state.importProfiles, state.importProfileArchive]);
    const saved = commit((latest) => {
      const profiles = (latest.importProfiles ??= []);
      const ids = new Map(profiles.map((p) => [p.id, JSON.stringify(p)]));
      const names = new Set(profiles.map((p) => profileNameKey(p.name)));
      const archive = new Set(latest.importProfileArchive);
      if (earlier !== null) archive.add(earlier);
      count = 0;
      let alreadySaved = 0;
      for (const p of candidates ?? []) {
        if (!validImportProfile(p)) continue;
        const text = JSON.stringify(p);
        if (ids.get(p.id) === text) {
          alreadySaved++;
          continue;
        }
        if (profiles.length >= PROFILE_LIMIT) break;
        if (ids.has(p.id) || names.has(profileNameKey(p.name))) continue;
        ids.set(p.id, text);
        names.add(profileNameKey(p.name));
        profiles.push(structuredClone(p));
        count++;
      }
      if (raw !== null && count + alreadySaved !== candidates?.length) archive.add(raw);
      if (archive.size) latest.importProfileArchive = [...archive];
      expected = snapshot(latest);
    }, '');
    if (!saved || !expected || snapshot(readBack()) !== expected)
      throw Error('Could not verify saved import settings.');
    for (const [key, value] of [
      [PROFILES_KEY, raw],
      [DAMAGED_KEY, earlier],
    ]) {
      if (storage.getItem(key) !== value) throw Error('Import settings changed.');
      if (value !== null) storage.removeItem(key);
      if (storage.getItem(key) !== null) throw Error('Old import settings remain.');
    }
    return count;
  } catch {
    warn(
      'Some old import settings may still be unencrypted. Check free space, close other tabs and reload to retry.',
    );
    return null;
  }
}
