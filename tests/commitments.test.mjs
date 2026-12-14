import test from 'node:test';
import assert from 'node:assert/strict';
import { createState, getProfile, validateBackup } from '../core.mjs';
import { scheduledDay, fillScheduledPlans, billReminders, dueToday } from '../ledger.mjs';
import seed from '../data/seed.json' with { type: 'json' };

const s = createState(seed);
const p = getProfile(s, seed, '2027-01', s.selectedProfile);
const item = p.groups.find((g) => g.id === 'debt').items[0];
const r = {
  profile: p.id,
  itemId: item.id,
  amount: 18000,
  day: 31,
  active: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  startMonth: '2027-02',
  endMonth: '2027-04',
  reminderDays: 3,
};
s.schedules = [r];
test('a monthly instalment runs only from the first month through its last', () => {
  const due = (m) => scheduledDay(m, r.day, r.active, r);
  assert.deepEqual(['2027-01', '2027-02', '2027-04', '2027-05'].map(due), [null, 28, 30, null]);
  const copy = structuredClone(p);
  copy.groups.find((g) => g.id === 'debt').items[0].planned = null;
  fillScheduledPlans(copy, [r], '2027-05');
  assert.equal(copy.groups.find((g) => g.id === 'debt').items[0].planned, null);
  assert.deepEqual(billReminders(s, new Date(2027, 0, 31)), []);
  assert.deepEqual(dueToday(s, p, new Date(2027, 0, 31)), []);
});
test('backup preserves term, refuses invalid or backwards ranges', () => {
  assert.deepEqual(validateBackup(structuredClone(s)).schedules, [r]);
  for (const endMonth of ['2027-13', '2027-01', 'today'])
    assert.throws(() => validateBackup({ ...structuredClone(s), schedules: [{ ...r, endMonth }] }));
});
test('annual insurance first renews in the chosen year', () => {
  assert.equal(scheduledDay('2026-02', 15, [2], r), null);
  assert.equal(scheduledDay('2027-02', 15, [2], r), 15);
  assert.equal(scheduledDay('2027-03', 15, [2], r), null);
});
