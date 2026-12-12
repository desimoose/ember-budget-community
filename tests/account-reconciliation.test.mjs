import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calculate, createState, getProfile, validateBackup } from '../core.mjs';
import {
  addTransfer,
  editTransfer,
  undoTransfer,
  reconciliationEntries,
  saveReconciliation,
  reopenStatement,
  releaseMatch,
  statementBasis,
} from '../accounting.mjs';

const seed = JSON.parse(readFileSync(new URL('../data/seed.json', import.meta.url)));
const fixture = () => {
  const state = createState(seed);
  state.accounts = [
    { id: 'checking', profile: 'profile-1', name: 'Checking', opening: 10000, kind: 'asset' },
    { id: 'savings', profile: 'profile-1', name: 'Savings', opening: 0, kind: 'asset' },
  ];
  return { state, profile: getProfile(state, seed, '2027-03', 'profile-1') };
};

test('linked transfers move account balances without changing budget actuals and can be edited or undone', () => {
  const { state, profile } = fixture();
  const before = calculate(profile);
  addTransfer(profile, state.accounts, {
    id: 'move-1',
    date: '2027-03-12',
    amount: 2500,
    fromAccountId: 'checking',
    toAccountId: 'savings',
    note: 'Reserve',
  });
  assert.deepEqual(calculate(profile), before);
  assert.deepEqual(
    reconciliationEntries(state, profile, 'checking', '2027-03').map((row) => row.amount),
    [-2500],
  );
  assert.deepEqual(
    reconciliationEntries(state, profile, 'savings', '2027-03').map((row) => row.amount),
    [2500],
  );

  editTransfer(profile, state.accounts, 'move-1', { amount: 3000, note: 'Emergency fund' });
  assert.equal(profile.transfers[0].amount, 3000);
  assert.equal(profile.transfers[0].note, 'Emergency fund');
  undoTransfer(profile, 'move-1');
  assert.deepEqual(profile.transfers, []);
});

test('account reconciliation saves independently of income and rejects a mismatched ending', () => {
  const { state, profile } = fixture();
  profile.transactions = [
    {
      id: 'shop-1',
      itemId: 'bills-35',
      amount: 700,
      date: '2027-03-03',
      note: 'Groceries',
      accountId: 'checking',
    },
  ];
  profile.transfers = [
    {
      id: 'move-1',
      date: '2027-03-12',
      amount: 2000,
      fromAccountId: 'checking',
      toAccountId: 'savings',
      note: 'Reserve',
    },
  ];
  const entries = reconciliationEntries(state, profile, 'checking', '2027-03');
  assert.deepEqual(
    entries.map((row) => row.amount),
    [-700, -2000],
  );
  assert.throws(() =>
    saveReconciliation(state, profile, 'checking', '2027-03', {
      opening: 10000,
      ending: 8000,
      clearedIds: entries.map((row) => row.id),
    }),
  );
  saveReconciliation(state, profile, 'checking', '2027-03', {
    opening: 10000,
    ending: 7300,
    clearedIds: entries.map((row) => row.id),
  });
  assert.equal(profile.reconciliations[0].ending, 7300);
  const validated = validateBackup(JSON.parse(JSON.stringify(state)));
  assert.equal(validated.months['2027-03|profile-1'].reconciliations[0].ending, 7300);
});

test('transfer and reconciliation validation rejects cross-profile legs and unknown cleared entries', () => {
  const { state, profile } = fixture();
  assert.throws(() =>
    addTransfer(
      profile,
      [
        ...state.accounts,
        { id: 'other', profile: 'profile-2', name: 'Other', opening: 0, kind: 'asset' },
      ],
      {
        id: 'bad',
        date: '2027-03-12',
        amount: 100,
        fromAccountId: 'checking',
        toAccountId: 'other',
        note: '',
      },
    ),
  );
  assert.throws(() =>
    saveReconciliation(state, profile, 'checking', '2027-03', {
      opening: 0,
      ending: 0,
      clearedIds: ['unknown'],
    }),
  );
});

test('an uncleared debit carries forward; corrections reopen in reverse month order', () => {
  const { state, profile } = fixture();
  profile.transactions = [
    {
      id: 'g',
      date: '2027-03-01',
      note: 'Market',
      amount: 500,
      itemId: 'bills-35',
      accountId: 'checking',
    },
  ];
  profile.statementRows = [
    {
      accountId: 'checking',
      action: 'link',
      entryId: 'txn:g',
      date: '2027-03-01',
      delta: -500,
      fingerprint: JSON.stringify(['2027-03-01', 'debit', 500, 'Market', 1]),
    },
  ];
  saveReconciliation(state, profile, 'checking', '2027-03', { ending: 10000, clearedIds: [] });
  const april = getProfile(state, seed, '2027-04', profile.id);
  assert.deepEqual(
    statementBasis(state, april, 'checking', '2027-04').entries.map((e) => e.id),
    ['txn:g'],
  );
  saveReconciliation(state, april, 'checking', '2027-04', { ending: 9500, clearedIds: ['txn:g'] });
  assert.throws(() => releaseMatch(profile, 'checking', profile.statementRows[0].fingerprint));
  assert.throws(() => reopenStatement(state, profile, 'checking', '2027-03'));
  reopenStatement(state, april, 'checking', '2027-04');
  reopenStatement(state, profile, 'checking', '2027-03');
  releaseMatch(profile, 'checking', profile.statementRows[0].fingerprint);
  assert.equal(profile.transactions.length, 1);
  assert.equal(profile.statementRows.length, 0);
});
