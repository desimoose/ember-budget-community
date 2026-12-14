import test from 'node:test';
import assert from 'node:assert/strict';
import { createState, getProfile, validateBackup } from '../core.mjs';
import { readAnyVersion } from '../schema.mjs';
import seed from '../data/seed.json' with { type: 'json' };
import * as f from '../focus.mjs';
function sample() {
  const s = createState(seed),
    p = getProfile(s, seed, s.selectedMonth, s.selectedProfile);
  const item = p.groups[0].items[0];
  p.transactions = [
    {
      id: 'coffee',
      date: '2027-01-02',
      note: 'Café receipt',
      amount: 250,
      itemId: item.id,
      refund: false,
    },
  ];
  return { s, p, item };
}
test('search spans this budget across months including split notes and never another profile', () => {
  const { s, p } = sample();
  s.months['2026-12|profile-1'] = {
    ...p,
    transactions: [{ id: 'other', date: '2026-12-01', splits: [{ note: 'CAFE', itemId: 'foo' }] }],
  };
  s.months['2026-12|profile-2'] = { ...p, id: 'profile-2' };
  assert.deepEqual(
    f.findEntries(s, 'cafe').map((i) => i.id),
    ['coffee', 'other'],
  );
  assert.equal(f.findEntries(s, '  ').length, 0);
});
test('line preferences survive restore, invalid and duplicate metadata fail closed', () => {
  const { s, item } = sample();
  f.saveLine(s, item.id, 'My note', true);
  const restored = readAnyVersion(JSON.stringify(s)).state;
  assert.equal(restored.linePreferences[0].note, 'My note');
  assert.equal(restored.version, 4);
  assert.equal(f.findEntries(restored, 'my note')[0].id, item.id);
  assert.throws(() =>
    validateBackup({ ...s, linePreferences: [...s.linePreferences, ...s.linePreferences] }),
  );
  assert.throws(() => f.saveLine(s, item.id, 'x'.repeat(501), false));
  f.saveLine(s, item.id, '', false);
  assert.equal(s.linePreferences.length, 0);
});
test('undo checks the saved row before reversing an edit', () => {
  const { s, item } = sample();
  item.planned = 123;
  const receipt = {
    month: s.selectedMonth,
    profile: s.selectedProfile,
    id: item.id,
    field: 'planned',
    before: null,
    after: 123,
  };
  f.reverseCell(s, receipt);
  assert.equal(item.planned, null);
  item.planned = 456;
  assert.throws(() => f.reverseCell(s, receipt));
  assert.equal(item.planned, 456);
});
