import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createState, getProfile, validateBackup, calculate } from '../core.mjs';
import { createPot, copyPlan, progress, rows } from '../ledger.mjs';
import { savingStats, prepareMonth, monthSummary } from '../saving.mjs';

function fixture() {
  const seed = JSON.parse(readFileSync('data/seed.json', 'utf8'));
  const s = createState(seed);
  s.selectedMonth = '2027-12';
  const p = getProfile(s, seed, s.selectedMonth, s.selectedProfile);
  p.groups[0].items[0].actual = 10000;
  const g = createPot(s, p, '<Rain>', 10000, 2500);
  return { s, p, g };
}
test('round up once per purchase, skip refunds, full units, debt and pot contributions', () => {
  const { s, p, g } = fixture();
  const [a, b] = p.groups.find((x) => x.kind === 'living').items;
  a.planned = 5000;
  p.transactions = [
    {
      splits: [
        { itemId: a.id, amount: 201 },
        { itemId: b.id, amount: 101 },
      ],
      amount: 302,
    },
    { itemId: a.id, refund: true, amount: 23 },
    { itemId: a.id, amount: 100 },
    { itemId: g.itemId, amount: 55 },
    { itemId: p.groups[3].items[0].id, amount: 103 },
  ];
  const before = structuredClone(s);
  const stats = savingStats(s, p);
  assert.equal(stats.roundUp, 98);
  assert.equal(stats.pots[0].balance, 2555);
  assert.equal(stats.pots[0].next, 2445);
  assert.equal(stats.essentials, 5000);
  assert.deepEqual(s, before);
  assert.match(monthSummary(s, p), /&lt;Rain&gt;/);
});
test('December pot allocation changes only the next plan, survives validation and cannot repeat', () => {
  const { s, p, g } = fixture();
  const before = structuredClone(p);
  const result = prepareMonth(s, g.itemId, 4000);
  assert.deepEqual(p, before);
  const jan = s.months['2028-01|profile-1'];
  assert.equal(result.month, '2028-01');
  assert.equal(calculate(jan).income, 4000);
  assert.equal(calculate(jan).actualIncome, null);
  assert.equal(calculate(jan).actualAllocated, 0);
  assert.equal(rows(jan).find((i) => i.id === g.itemId).planned, 4000);
  assert.equal(progress(validateBackup(s), g), 2500);
  assert.throws(() => prepareMonth(s, g.itemId, 4000), /already/);
  const feb = getProfile(s, null, '2028-02', p.id);
  copyPlan(jan, feb);
  assert.equal(calculate(feb).income, null);
});
test('existing debt plans increase only by the reviewed amount, preserving actuals', () => {
  const { s, p } = fixture();
  const jan = getProfile(s, null, '2028-01', p.id);
  const debt = jan.groups.find((g) => g.kind === 'debt').items[0];
  debt.planned = 2000;
  debt.actual = 1250;
  prepareMonth(s, debt.id, 1200);
  assert.equal(debt.planned, 3200);
  assert.equal(debt.actual, 1250);
  validateBackup(s);
});
test('leave money untouched, carry and respect month limits, available funds and locks', () => {
  const { s, p } = fixture();
  assert.throws(() => prepareMonth(s, 'carry', 10001));
  assert.throws(() => prepareMonth(s, 'carry', 0.1));
  assert.throws(() => prepareMonth(s, 'unknown', 500));
  prepareMonth(s, 'leave', 0);
  const jan = s.months['2028-01|profile-1'];
  assert.equal(calculate(jan).income, null);
  jan.closed = {};
  assert.throws(() => prepareMonth(s, 'carry', 100), /closed/);
  delete jan.closed;
  p.closed = {};
  assert.throws(() => prepareMonth(s, 'carry', 100), /closed/);
  delete p.closed;
  prepareMonth(s, 'carry', 100);
  assert.equal(calculate(jan).income, 100);
  assert.equal(calculate(jan).actualIncome, null);
});

import { reviewMonth } from '../close.mjs';

test('plan-only carry does not ask for a duplicate income entry, percentage effects are disclosed', () => {
  const { s, p } = fixture();
  const next = getProfile(s, null, '2028-01', p.id);
  next.groups.find((g) => g.kind === 'living').items[0].rate = 0.2;
  const plan = prepareMonth(s, 'carry', 500);
  assert.equal(plan.rateChange, 100);
  assert.equal(plan.remaining, 400);
  s.selectedMonth = '2028-01';
  assert.equal(
    reviewMonth(s, next).missing.some((i) => i.id === 'carry-reserve'),
    false,
  );
});

test('no carry beyond the ledger calendar or from a month with no income', () => {
  const { s, p } = fixture();
  p.groups[0].items[0].actual = null;
  assert.throws(() => prepareMonth(s, 'carry', 10), /within/);
  assert.equal(Object.keys(s.months).length, 1);
  s.selectedMonth = '2099-12';
  getProfile(s, null, s.selectedMonth, p.id);
  assert.throws(() => prepareMonth(s, 'leave', 0), /later month/);
  assert.equal(Object.keys(s.months).length, 2);
});

import { entryProblem, splitProblem } from '../ledger.mjs';
import { createImportPreview, applyImport } from '../imports.mjs';
test('carry-in cannot receive manual income, a split, quick entry, CSV or restored entries', () => {
  const { s, p } = fixture();
  prepareMonth(s, 'carry', 500);
  s.selectedMonth = '2028-01';
  const next = s.months['2028-01|' + p.id];
  const line = rows(next).find((i) => i.id === 'carry-reserve');
  const record = { id: 'entry', date: '2028-01-02', itemId: line.id, note: 'Receipt', amount: 500 };
  const splits = [
    { itemId: line.id, amount: 250 },
    { itemId: next.groups[0].items[0].id, amount: 250 },
  ];
  line.actual = 500;
  assert.throws(() => validateBackup(s), /carry-in/i);
  line.actual = null;
  assert.ok(entryProblem(next, [], record, { month: s.selectedMonth }));
  assert.ok(splitProblem(next, 500, splits));
  const incoming = {
    ...record,
    amountCents: 500,
    flow: 'credit',
    description: 'Received',
    category: line.name,
  };
  assert.equal(createImportPreview([incoming], s, next).rows[0].itemId, null);
  assert.throws(() => applyImport(s, next, [incoming]), /carry-in/i);
  next.transactions = [record];
  assert.throws(() => validateBackup(s));
  next.transactions = [{ ...record, itemId: null, splits }];
  assert.throws(() => validateBackup(s));
});
