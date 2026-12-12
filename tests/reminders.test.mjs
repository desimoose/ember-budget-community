import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createState, getProfile, validateBackup } from '../core.mjs';
import { billReminders, markCoveredBill, reconcileAutoPaid } from '../ledger.mjs';

function sample() {
  const seed = JSON.parse(readFileSync('data/seed.json', 'utf8'));
  const state = createState(seed);
  const p = getProfile(state, seed, '2028-02', 'profile-1');
  const item = p.groups.find((g) => g.id === 'bills').items[0];
  state.schedules = [{ profile: p.id, itemId: item.id, active: [2], day: 31, reminderDays: 3 }];
  return { state, p, item, rule: state.schedules[0] };
}
test('reminders use local calendar days, clamp February and respect payment and profile', () => {
  const { state, p, item, rule } = sample();
  const due = (m, d) => billReminders(state, new Date(2028, m - 1, d, 23, 50)).map((x) => x.days);
  assert.deepEqual(due(2, 25), []);
  assert.deepEqual(due(2, 26), [3]);
  assert.deepEqual(due(2, 29), [0]);
  assert.deepEqual(due(3, 1), [-1]);
  p.closed = { opening: 0, ending: 0 };
  assert.deepEqual(due(3, 1), []);
  delete p.closed;
  p.paid = [item.id];
  assert.deepEqual(due(3, 1), []);
  p.paid = [];
  rule.active = [3];
  assert.deepEqual(due(3, 1), []);
  rule.active = [2];
  rule.day = 1;
  assert.deepEqual(due(1, 31), [1]);
  state.selectedProfile = 'profile-2';
  assert.deepEqual(due(2, 1), []);
});
test('backup preserves reminders, rejects invalid leads, old schedules stay silent', () => {
  const { state, rule } = sample();
  assert.equal(validateBackup(state).schedules[0].reminderDays, 3);
  for (const n of [-1, 32, '1', 0.5, null]) {
    rule.reminderDays = n;
    assert.throws(() => validateBackup(state));
  }
  rule.reminderDays = 0;
  assert.equal(billReminders(state, new Date(2028, 1, 28)).length, 0);
  assert.equal(billReminders(state, new Date(2028, 1, 29)).length, 1);
  delete rule.reminderDays;
  assert.deepEqual(billReminders(validateBackup(state), new Date(2028, 1, 29)), []);
});

test('changing a payment restores the reminder without undoing manual marks', () => {
  const { state, p, item } = sample();
  item.planned = 5000;
  item.actual = null;
  const payment = {
    id: 'sample-payment',
    date: '2028-02-10',
    itemId: item.id,
    amount: 5000,
    note: 'example',
  };
  p.transactions = [payment];
  markCoveredBill(p, item.id);
  assert.deepEqual(validateBackup(state).months['2028-02|profile-1'].autoPaid, [item.id]);
  const alerts = () => billReminders(state, new Date(2028, 1, 29)).length;
  assert.equal(alerts(), 0);
  for (const change of [
    () => (p.transactions = []),
    () => p.transactions.push({ ...payment, id: 'refund', amount: 1, refund: true }),
    () => (p.transactions[0].amount = 4999),
    () => (p.transactions[0].itemId = 'other'),
  ]) {
    p.transactions = [{ ...payment }];
    markCoveredBill(p, item.id);
    change();
    reconcileAutoPaid(state);
    assert.equal(alerts(), 1);
  }
  p.transactions = [];
  p.paid = [item.id];
  reconcileAutoPaid(state);
  assert.equal(alerts(), 0);
  p.paid = [];
  p.autoPaid = [item.id];
  assert.throws(() => validateBackup(state));
});
