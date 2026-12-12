import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createState, getProfile, calculate, validateBackup } from '../core.mjs';
import { reviewStatement, applyStatement } from '../statements.mjs';
import { addTransfer, saveReconciliation, statementBasis } from '../accounting.mjs';

const seed = JSON.parse(readFileSync(new URL('../data/seed.json', import.meta.url)));
function fixture() {
  const s = createState(seed);
  const p = getProfile(s, seed, s.selectedMonth, s.selectedProfile);
  s.accounts = [
    ['c', 100000],
    ['s', 20000],
  ].map(([id, opening]) => ({ id, name: id, opening, kind: 'asset', profile: p.id }));
  const item = p.groups.flatMap((g) => g.items).find((i) => i.id === 'bills-35');
  return { s, p, item, period: s.selectedMonth };
}
const purchase = {
  date: '2027-01-08',
  description: 'Market',
  category: 'bills-35',
  amountCents: 5000,
  flow: 'debit',
};
const posting = (s, p, id, period, rows) => applyStatement(s, p, id, period, rows);
test('manual actual, two equal receipts, paired transfers, cleared balances and restored replay', () => {
  const { s, p, item, period } = fixture();
  item.actual = 5000;
  addTransfer(p, s.accounts, {
    id: 'move',
    date: '2027-01-14',
    amount: 30000,
    note: 'Move',
    fromAccountId: 'c',
    toAccountId: 's',
  });
  for (const [account, action, flow, ending] of [
    ['c', 'manual-total', 'debit', 65000],
    ['s', 'new', 'credit', 45000],
  ]) {
    const data = [
      purchase,
      { date: '2027-01-14', description: 'Transfer', amountCents: 30000, flow },
    ];
    const rows = reviewStatement(data, s, p, account, period);
    rows[0].decision = action;
    rows[0].itemId = item.id;
    rows[1].decision = 'link';
    rows[1].targetId = 'transfer:move';
    posting(s, p, account, period, rows);
    const basis = statementBasis(s, p, account, period);
    const ids = basis.entries.map((e) => e.id);
    assert.throws(() =>
      saveReconciliation(s, p, account, period, {
        ending,
        clearedIds: ids.filter((id) => id === 'transfer:move'),
      }),
    );
    saveReconciliation(s, p, account, period, { ending, clearedIds: ids });
    const saved = JSON.stringify(p);
    posting(s, p, account, period, reviewStatement(data, s, p, account, period));
    assert.equal(JSON.stringify(p), saved);
  }
  assert.equal(item.actual, 0);
  assert.equal(calculate(p).actualAllocated, 10000);
  assert.deepEqual(
    p.reconciliations.map((r) => r.ending),
    [65000, 45000],
  );
  assert.deepEqual(
    validateBackup(JSON.parse(JSON.stringify(s))).months['2027-01|profile-1'].statementRows,
    p.statementRows,
  );
});
test('same-account identical rows can represent separate purchases; replay preserves each decision', () => {
  const { s, p, item, period } = fixture();
  const data = [purchase, purchase, purchase];
  const rows = reviewStatement(data, s, p, 'c', period);
  assert.equal(new Set(rows.map((r) => r.fingerprint)).size, 3);
  rows.forEach((row, i) => {
    row.itemId = item.id;
    row.decision = ['new', 'both', 'skip'][i];
  });
  posting(s, p, 'c', period, rows);
  posting(s, p, 'c', period, reviewStatement(data, s, p, 'c', period));
  assert.equal(p.transactions.length, 2);
  assert.equal(p.statementRows.length, 3);
});

test('skipped row with a candidate stays skipped when another row arrives; altered fingerprints fail restore', () => {
  const { s, p, item, period } = fixture();
  p.transactions = [
    {
      id: 'shop',
      itemId: item.id,
      date: purchase.date,
      amount: 5000,
      note: 'Market',
      accountId: 'c',
    },
  ];
  const skipped = reviewStatement([purchase], s, p, 'c', period);
  skipped[0].decision = 'skip';
  applyStatement(s, p, 'c', period, skipped);
  const next = reviewStatement([purchase, { ...purchase, date: '2027-01-22' }], s, p, 'c', period);
  next[1].decision = 'new';
  next[1].itemId = item.id;
  applyStatement(s, p, 'c', period, next);
  assert.equal(p.transactions.length, 2);
  const bad = structuredClone(s);
  bad.months[period + '|' + p.id].statementRows[0].fingerprint += ' ';
  assert.throws(() => validateBackup(bad));
});
