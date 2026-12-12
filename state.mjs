import { createState, validateBackup } from './core.mjs';

export const STORAGE_KEY = 'ember-budget-v1';

export function loadState(storage, seed) {
  const raw = storage.getItem(STORAGE_KEY);
  if (raw === null) return { state: createState(seed), raw, persistenceBlocked: false };

  try {
    return { state: validateBackup(JSON.parse(raw)), raw, persistenceBlocked: false };
  } catch (error) {
    return {
      state: createState(seed),
      raw,
      persistenceBlocked: true,
      error,
    };
  }
}

export function readFreshState(storage, seed) {
  const raw = storage.getItem(STORAGE_KEY);
  return raw === null ? createState(seed) : validateBackup(JSON.parse(raw));
}

export function setProfileName(state, profileId, name) {
  if (!/^profile-[1-3]$/.test(profileId)) throw new Error('Unknown profile.');
  const cleanName = String(name).trim();
  if (!cleanName || cleanName.length > 100) throw new Error('Enter a name up to 100 characters.');
  state.profileNames ??= {};
  state.profileNames[profileId] = cleanName;
  for (const [key, profile] of Object.entries(state.months)) {
    if (key.endsWith(`|${profileId}`)) profile.name = cleanName;
  }
}

export function backupPayload(loaded, state) {
  if (loaded.persistenceBlocked) {
    return {
      filename: 'ember-budget-unvalidated-backup.txt',
      contents: loaded.raw ?? '',
      type: 'text/plain;charset=utf-8',
      unvalidated: true,
    };
  }
  return {
    filename: `ember-budget-${state.selectedMonth}.json`,
    contents: JSON.stringify(state, null, 2),
    type: 'application/json',
    unvalidated: false,
  };
}
