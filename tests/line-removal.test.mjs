import test from 'node:test';
import assert from 'node:assert/strict';
import { createState, validateBackup } from '../core.mjs';
import { deleteBudget } from '../state.mjs';
import { deleteImpact, deleteLine, deleteSection, impactDigest } from '../structure.mjs';

const id = 'profile-1';
const month = '2027-01';

function fixture() {
  const s = createState({ version: 2, profiles: [{ id }, { id: 'profile-2' }] });
  const line = {
    id: 'rail',
    name: 'Rail',
    planned: null,
    actual: null,
    rate: null,
    dueDay: null,
    source: null,
    formula: null,
    countsAs: null,
  };
  s.months[month + '|' + id] = {
    id,
    name: 'Budget 1',
    groups: [
      { id: 'income', kind: 'income', name: 'Income', items: [] },
      { id: 'living', kind: 'living', name: 'Living', items: [line] },
    ],
  };
  s.version = 4;
  s.linePreferences = [{ profile: id, item: 'rail', note: 'Train pass', star: true }];
  validateBackup(s);
  return s;
}

test('a note or favourite alone requires confirmation and a fresh digest', () => {
  const s = fixture();
  const impact = deleteImpact(s, id, month, { lineId: 'rail' });
  assert.deepEqual(impact.linePreferences, s.linePreferences);
  const confirm = () => deleteLine(s, id, month, 'rail', { confirmed: impactDigest(impact) });
  assert.throws(() => deleteLine(s, id, month, 'rail'), /Confirm/);
  const stale = impactDigest(impact);
  s.linePreferences[0].note = '';
  assert.throws(() => deleteLine(s, id, month, 'rail', { confirmed: stale }), /Something changed/);
  confirm();
  assert.deepEqual(validateBackup(s).linePreferences, []);
});

test('removing a section preserves the same item in another budget', () => {
  const s = fixture();
  s.months[month + '|profile-2'] = {
    ...structuredClone(s.months[month + '|' + id]),
    id: 'profile-2',
  };
  const other = { ...s.linePreferences[0], profile: 'profile-2' };
  s.linePreferences.push(other);
  deleteSection(s, id, month, 'living', { confirmed: true });
  assert.deepEqual(validateBackup(s).linePreferences, [other]);
});

test('a surviving earlier or closed month retains preferences', () => {
  for (const key of ['2026-12', '2027-02']) {
    const s = fixture();
    const historical = structuredClone(s.months[month + '|' + id]);
    if (key > month) historical.closed = { opening: 0, ending: 0 };
    s.months[key + '|' + id] = historical;
    deleteLine(s, id, month, 'rail');
    assert.equal(s.linePreferences[0].note, 'Train pass');
    if (key < month) validateBackup(s);
  }
});

test('whole-budget deletion protects notes and favourites even on a blank line', () => {
  const s = fixture();
  assert.throws(() => deleteBudget(s, id, 'Budget 1'), /Archive/);
  assert.equal(s.linePreferences.length, 1);
});

test('a later month can keep the line in a different section', () => {
  const s = fixture();
  const later = structuredClone(s.months[month + '|' + id]);
  later.groups.push({ ...later.groups[1], id: 'transport', name: 'Transport' });
  later.groups[1].items = [];
  s.months['2027-02|' + id] = later;
  deleteSection(s, id, month, 'living');
  assert.equal(validateBackup(s).linePreferences[0].note, 'Train pass');
});

test('backups reject missing and cross-budget preference targets', () => {
  for (const change of [{ item: 'missing' }, { profile: 'profile-2' }]) {
    const s = fixture();
    Object.assign(s.linePreferences[0], change);
    assert.throws(() => validateBackup(s), /category preference/);
  }
});
