import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createState, validateBackup, getProfile, calculate } from '../core.mjs';
import { monthToday, startPlan, spending, demoState } from '../plan.mjs';
const seed = JSON.parse(readFileSync('data/seed.json', 'utf8'));
test('first run uses local month and never overwrites saved plan', () => {
  assert.equal(monthToday(new Date(2026, 11, 31, 23)), '2026-12');
  const s = createState(seed);
  startPlan(s, seed, {
    month: '2027-05',
    currency: 'EUR',
    income: '3000',
    housing: '1200',
    save: '500',
    food: '315',
  });
  validateBackup(s);
  assert.equal(s.currency, 'EUR');
  const result = calculate(getProfile(s, seed, s.selectedMonth, s.selectedProfile));
  assert.equal(result.income, 300000);
  assert.equal(result.groups.find((g) => g.id === 'bills').items[0].planned, 120000);
  assert.throws(() => startPlan(s, seed, { month: '2027-05', currency: 'USD', income: '5' }));
  assert.equal(s.currency, 'EUR');
});
test('demo uses fictional records with balances and distinct category spending', () => {
  const s = demoState(seed);
  validateBackup(s);
  const p = getProfile(s, seed, s.selectedMonth, s.selectedProfile);
  const r = spending(calculate(p));
  assert.ok(r.plan > r.spent && r.spent > 0);
  assert.equal(r.left, r.plan - r.spent);
  assert.equal(s.accounts.length, 2);
});
test('unplanned expenses and refunds stay visible', () => {
  assert.deepEqual(
    spending({
      groups: [
        {
          id: 'living',
          items: [
            { planned: 100, actual: 20 },
            { planned: null, actual: 120 },
          ],
        },
        { id: 'income', items: [{ planned: 999, actual: 999 }] },
      ],
    }),
    { plan: 100, spent: 140, left: -40 },
  );
});
