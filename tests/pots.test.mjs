import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createState, getProfile, validateBackup, calculate } from '../core.mjs';
import { createPot, movePot, progress } from '../ledger.mjs';
test('pots keep opening money separate and track deposits and releases across months', () => {
  const seed = JSON.parse(readFileSync('data/seed.json', 'utf8'));
  const s = createState(seed);
  const p = getProfile(s, seed, s.selectedMonth, s.selectedProfile);
  const start = calculate(p).actualAllocated;
  const g = createPot(s, p, 'Vacation', 100000, 10000);
  assert.equal(calculate(p).actualAllocated, start);
  assert.throws(() => createPot(s, p, ' vacation ', 50000, 0));
  movePot(s, p, g.itemId, 25000, false, 'test-entry');
  movePot(s, p, g.itemId, 25000, false, 'test-entry');
  assert.equal(progress(s, g), 35000);
  assert.equal(calculate(p).actualAllocated, start + 25000);
  s.selectedMonth = '2027-02';
  const feb = getProfile(s, seed, s.selectedMonth, p.id);
  movePot(s, feb, g.itemId, 5000, true, 'release');
  assert.equal(progress(validateBackup(s), g), 30000);
  assert.throws(() => movePot(s, feb, g.itemId, 30001, true, 'too-much'));
  assert.equal(progress(s, g), 30000);
  s.selectedMonth = '2027-01';
  assert.throws(() => movePot(s, p, g.itemId, 30001, true, 'too-early'));
  assert.equal(progress(s, g), 35000);
  const edited = structuredClone(s);
  edited.months['2027-02|profile-1'].transactions[0].amount = 20000;
  assert.doesNotThrow(() => validateBackup(edited));
  edited.months['2027-01|profile-1'].transactions = [];
  assert.throws(() => validateBackup(edited), /overdraw/);
  p.closed = {};
  assert.throws(() => movePot(s, p, g.itemId, 10, false, 'closed'));
});

import * as ledger from '../ledger.mjs';

const weekly = { payday: '2027-01-01', cadence: 'weekly', deadline: '2027-02-05' };
function plannedPot() {
  const seed = JSON.parse(readFileSync('data/seed.json', 'utf8'));
  const s = createState(seed);
  const p = getProfile(s, seed, s.selectedMonth, s.selectedProfile);
  const g = createPot(s, p, 'Holiday', 60000, 15000, { ...weekly });
  return { s, p, g };
}

test('missed paydays raise the next contribution without moving money', () => {
  const { s, g } = plannedPot();
  const before = structuredClone(s);
  assert.deepEqual(ledger.potPlan(s, g, new Date(2027, 0, 1)), {
    next: '2027-01-01',
    count: 6,
    cents: 7500,
  });
  assert.deepEqual(ledger.potPlan(s, g, new Date(2027, 0, 2)), {
    next: '2027-01-08',
    count: 5,
    cents: 9000,
  });
  assert.deepEqual(s, before);
  assert.deepEqual(validateBackup(s).goals[0].plan, weekly);
});

test('payday plans skip a recorded contribution today, handle rounding and stop when complete', () => {
  const { s, p, g } = plannedPot();
  movePot(s, p, g.itemId, 7500, false, 'contribution');
  p.transactions[0].date = '2027-01-01';
  const today = new Date(2027, 0, 1);
  assert.deepEqual(ledger.potPlan(s, g, today), { next: '2027-01-08', count: 5, cents: 7500 });
  g.target++;
  assert.equal(ledger.potPlan(s, g, today).cents, 7501);
  g.target = 22500;
  assert.equal(ledger.potPlan(s, g, today), null);
});

test('month-end cadence recovers the original day after February, including leap years', () => {
  const { s, g } = plannedPot();
  g.plan = { payday: '2028-01-31', cadence: 'monthly', deadline: '2028-03-30' };
  assert.deepEqual(ledger.potPlan(s, g, new Date(2028, 1, 1)), {
    next: '2028-02-29',
    count: 1,
    cents: 45000,
  });
  assert.equal(ledger.potPlan(s, g, new Date(2028, 2, 1)).count, 0);
  g.plan.deadline = '2028-03-31';
  assert.equal(ledger.potPlan(s, g, new Date(2028, 2, 1)).next, '2028-03-31');
  g.plan.cadence = 'biweekly';
  assert.equal(ledger.potPlan(s, g, new Date(2028, 2, 1)).next, '2028-03-13');
  assert.equal(ledger.potPlan(s, g, new Date(2028, 3, 1)).count, 0);
});

test('invalid pot plans cannot be created or restored, legacy pots remain valid', () => {
  const { s, p, g } = plannedPot();
  for (const invalid of [
    null,
    { payday: '2027-02-29' },
    { deadline: '2026-12-31' },
    { extra: 'bad' },
    { cadence: 'sometimes' },
  ]) {
    g.plan = invalid && { ...weekly, ...invalid };
    assert.throws(() => validateBackup(s));
    assert.throws(() => createPot(s, p, 'Invalid', 1000, 0, g.plan), /payday/i);
  }
  delete g.plan;
  assert.equal(ledger.potPlan(s, g), null);
  assert.doesNotThrow(() => validateBackup(s));
});
