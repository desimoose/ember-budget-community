import test from 'node:test';
import assert from 'node:assert/strict';
import { createState, getProfile, validateBackup } from '../core.mjs';
import seed from '../data/seed.json' with { type: 'json' };
import {
  PROFILES_KEY,
  DAMAGED_KEY,
  migrateLegacyProfiles,
  saveImportProfile,
  deleteImportProfile,
} from '../import-profiles.mjs';

const HASH = `sha256:${'a'.repeat(64)}`;
const profile = (overrides = {}) => ({
  id: 'ip-abcdefgh1234',
  name: 'Fictional chequing',
  headerHash: HASH,
  accountId: null,
  mapping: { date: 'Date', description: 'Description', amount: 'Amount' },
  dateFormat: 'MM/DD/YYYY',
  decimal: '.',
  delimiter: ',',
  signConvention: 'bank',
  skipRows: 0,
  ...overrides,
});

function memoryStorage(entries = {}) {
  const data = new Map(Object.entries(entries));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

function ledger() {
  const state = createState(seed);
  getProfile(state, seed, state.selectedMonth, state.selectedProfile);
  return validateBackup(JSON.parse(JSON.stringify(state)));
}

// The app's commit path in small: change a copy, validate, then save. Returns true only on save.
function committer(saved) {
  return (change) => {
    try {
      const next = structuredClone(saved.state);
      change(next);
      saved.state = validateBackup(JSON.parse(JSON.stringify(next)));
      return true;
    } catch {
      return false;
    }
  };
}

test('B-6: a profile saved under the old key moves into the ledger and the old key is removed', () => {
  const storage = memoryStorage({
    [PROFILES_KEY]: JSON.stringify({ version: 1, profiles: [profile()] }),
    [DAMAGED_KEY]: '{not json',
  });
  const saved = { state: ledger() };
  assert.equal(
    migrateLegacyProfiles(storage, committer(saved), () => saved.state),
    1,
  );
  assert.deepEqual(saved.state.importProfiles, [profile()]);
  assert.equal(storage.data.has(PROFILES_KEY), false);
  // Settings an older Ember could not read are never deleted (integration review item 7).
  assert.equal(storage.data.has(DAMAGED_KEY), false);
  assert.deepEqual(saved.state.importProfileArchive, ['{not json']);
  // Once only: a second start finds nothing to move.
  assert.equal(
    migrateLegacyProfiles(storage, committer(saved), () => saved.state),
    null,
  );
  assert.equal(saved.state.importProfiles.length, 1);
});

test('B-6: when the ledger save fails the old keys stay, so nothing is lost', () => {
  const raw = JSON.stringify({ version: 1, profiles: [profile()] });
  const storage = memoryStorage({ [PROFILES_KEY]: raw });
  assert.equal(
    migrateLegacyProfiles(storage, () => false),
    null,
  );
  assert.equal(storage.data.get(PROFILES_KEY), raw);
});

test('B-6: profiles already in the ledger win over an old copy with the same id or name', () => {
  const storage = memoryStorage({
    [PROFILES_KEY]: JSON.stringify({
      version: 1,
      profiles: [
        profile({ skipRows: 3 }),
        profile({ id: 'ip-bbbbbbbb2222', name: 'fictional CHEQUING ' }),
        profile({ id: 'ip-cccccccc3333', name: 'Fictional savings' }),
        profile({ id: 'ip-dddddddd4444', name: 'Broken', dateFormat: 'nope' }),
      ],
    }),
  });
  const saved = { state: { ...ledger(), importProfiles: [profile()] } };
  const original = storage.getItem(PROFILES_KEY);
  assert.equal(
    migrateLegacyProfiles(storage, committer(saved), () => saved.state),
    1,
  );
  assert.deepEqual(saved.state.importProfileArchive, [original]);
  assert.deepEqual(
    saved.state.importProfiles.map((p) => [p.id, p.skipRows]),
    [
      ['ip-abcdefgh1234', 0],
      ['ip-cccccccc3333', 0],
    ],
  );
});

test('the ledger refuses a damaged or duplicated import profile', () => {
  const base = ledger();
  assert.throws(
    () => validateBackup({ ...base, importProfiles: [profile({ extra: 1 })] }),
    /invalid import profile/,
  );
  assert.throws(
    () =>
      validateBackup({
        ...base,
        importProfiles: [
          profile(),
          profile({ id: 'ip-zzzzzzzz9999', name: ' FICTIONAL chequing' }),
        ],
      }),
    /duplicate import profile/,
  );
  assert.throws(
    () =>
      validateBackup({
        ...base,
        importProfiles: Array.from({ length: 51 }, (_, i) =>
          profile({ id: `ip-${String(i).padStart(8, '0')}`, name: `P ${i}` }),
        ),
      }),
    /invalid import profiles/,
  );
  assert.deepEqual(validateBackup({ ...base, importProfiles: [profile()] }).importProfiles, [
    profile(),
  ]);
});

test('saving and deleting profiles are pure list changes', () => {
  const list = [profile()];
  const next = saveImportProfile(list, profile({ id: 'ip-bbbbbbbb2222', name: 'Second' }));
  assert.deepEqual(
    next.map((p) => p.name),
    ['Second', 'Fictional chequing'],
  );
  assert.equal(list.length, 1, 'input untouched');
  assert.deepEqual(
    deleteImportProfile(next, 'ip-abcdefgh1234').map((p) => p.name),
    ['Second'],
  );
  assert.throws(() => saveImportProfile(list, profile({ extra: true })), {
    message: 'These import settings are incomplete.',
  });
});

test('unreadable text is preserved in the ledger, even when only the damaged key remains', () => {
  for (const key of [PROFILES_KEY, DAMAGED_KEY]) {
    const raw = '{not json';
    const storage = memoryStorage({ [key]: raw });
    const saved = { state: ledger() };
    assert.equal(
      migrateLegacyProfiles(storage, committer(saved), () => saved.state),
      0,
    );
    assert.equal(storage.data.size, 0);
    assert.deepEqual(validateBackup(saved.state).importProfileArchive, [raw]);
  }
});

test('failed readback or a newer source leaves plaintext intact and retry does not duplicate', () => {
  const storage = memoryStorage({ [DAMAGED_KEY]: 'old' });
  const saved = { state: ledger() };
  assert.equal(
    migrateLegacyProfiles(storage, committer(saved), () => ({})),
    null,
  );
  assert.equal(storage.getItem(DAMAGED_KEY), 'old');
  assert.deepEqual(saved.state.importProfileArchive, ['old']);
  assert.equal(
    migrateLegacyProfiles(storage, committer(saved), () => {
      storage.setItem(DAMAGED_KEY, 'new');
      return saved.state;
    }),
    null,
  );
  assert.equal(storage.getItem(DAMAGED_KEY), 'new');
  assert.equal(
    migrateLegacyProfiles(storage, committer(saved), () => saved.state),
    0,
  );
  assert.deepEqual(saved.state.importProfileArchive, ['old', 'new']);
  assert.equal(storage.data.size, 0);
});

test('archive must contain only unique opaque strings', () => {
  const base = ledger();
  for (const archive of [null, {}, [1], ['ok', 'ok'], [{ name: 'item' }]]) {
    assert.throws(
      () => validateBackup({ ...base, importProfileArchive: archive }),
      /invalid import profile archive/,
    );
  }
});

test('invalid profiles and any past the limit preserve the exact original in the ledger', () => {
  const many = Array.from({ length: 52 }, (_, i) =>
    profile({ id: `ip-${String(i).padStart(8, '0')}`, name: `Fictional ${i}` }),
  );
  const broken = profile({ id: 'ip-broken0001', name: 'Broken', dateFormat: 'nope' });
  const storage = memoryStorage({
    [PROFILES_KEY]: JSON.stringify({ version: 1, profiles: [...many, broken] }),
    [DAMAGED_KEY]: 'older damaged text',
  });
  const original = storage.getItem(PROFILES_KEY);
  const saved = { state: ledger() };
  assert.equal(
    migrateLegacyProfiles(storage, committer(saved), () => saved.state),
    50,
  );
  assert.equal(saved.state.importProfiles.length, 50);
  assert.equal(storage.data.size, 0);
  assert.deepEqual(saved.state.importProfileArchive, ['older damaged text', original]);
});
test('retrying after blocked key removal keeps the committed ledger identical and warns', () => {
  const raw = JSON.stringify({ version: 1, profiles: [profile()] });
  const storage = memoryStorage({ [PROFILES_KEY]: raw });
  const saved = { state: ledger() };
  const remove = storage.removeItem;
  storage.removeItem = () => {};
  let warning;
  assert.equal(
    migrateLegacyProfiles(
      storage,
      committer(saved),
      () => saved.state,
      (text) => {
        warning = text;
      },
    ),
    null,
  );
  assert.match(warning, /unencrypted/);
  assert.equal(storage.getItem(PROFILES_KEY), raw);
  const prior = structuredClone(saved.state);
  storage.removeItem = remove;
  assert.equal(
    migrateLegacyProfiles(storage, committer(saved), () => saved.state),
    0,
  );
  assert.deepEqual(structuredClone(saved.state), prior);
  assert.equal(storage.data.size, 0);
});
