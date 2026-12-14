import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewItems, reviewSession } from '../weekly.mjs';

const state = {
  selectedProfile: 'p',
  selectedMonth: '2027-02',
  currency: 'CAD',
  accounts: [{ id: 'a', profile: 'p', name: 'Cash' }],
};
const now = new Date(2027, 1, 21, 14);
const buy = {
  id: 'one',
  date: '2027-02-12',
  accountId: 'a',
  amount: 250,
  itemId: 'food',
  note: 'Café 54',
};
const profile = {
  id: 'p',
  groups: [
    { id: 'custom', kind: 'income', items: [{ id: 'pay', name: 'Pay', dueDay: 1 }] },
    {
      id: 'living',
      items: [
        { id: 'food', name: 'Dining' },
        { id: 'unknown', name: 'Uncategorized' },
      ],
    },
    {
      id: 'bills',
      items: [
        { id: 'power', name: 'Hydro', dueDay: 18, planned: 8500 },
        { id: 'rent', name: 'Rent', dueDay: 31 },
      ],
    },
  ],
  transactions: [buy],
  paid: ['power', 'rent'],
};
const queue = (p = profile, s = state, options = {}) => reviewItems(s, p, { now, ...options });

test('group same-day duplicates without crossing accounts, refunds, income or dates', () => {
  const transactions = [
    buy,
    { ...buy, id: 'two', note: 'cafe-54' },
    { ...buy, id: 'three', accountId: 'b' },
    { ...buy, id: 'four', refund: true },
    { ...buy, id: 'five', itemId: 'pay' },
    { ...buy, id: 'six', date: '2027-02-11' },
    { ...buy, id: 'seven', note: 'cafe 54' },
  ];
  const p = { ...profile, transactions };
  const before = structuredClone(p);
  const items = queue(p);
  assert.deepEqual(
    items.map((i) => i.kind),
    ['duplicate'],
  );
  assert.deepEqual(items[0].ids, ['one', 'two', 'seven']);
  assert.deepEqual(p, before);
});

test('a split with an uncategorized part and a missing account gives one actionable task', () => {
  const split = {
    id: 'two',
    date: buy.date,
    amount: 900,
    splits: [
      { itemId: 'food', amount: 700 },
      { itemId: 'unknown', amount: 200 },
    ],
  };
  const p = { ...profile, transactions: [buy, split] };
  const [item] = queue(p);
  assert.equal(item.kind, 'spending');
  assert.deepEqual(item.ids, ['two']);
  assert.match(item.hint, /categor/i);
  assert.match(item.hint, /account/i);
  assert.equal(queue({ ...p, transactions: [buy] }).length, 0);
  assert.equal(queue({ ...p, closed: true }).length, 0);
});

test('unpaid bills include overdue and next seven days, clamp dates and respect schedules', () => {
  const p = { ...profile, paid: [] };
  assert.deepEqual(
    queue(p).map((i) => i.date),
    ['2027-02-18', '2027-02-28'],
  );
  const s = {
    ...state,
    schedules: [
      { profile: 'p', itemId: 'power', day: 22 },
      { profile: 'p', itemId: 'rent', day: 1, active: [3] },
    ],
  };
  assert.deepEqual(
    queue(p, s).map((i) => i.date),
    ['2027-02-22'],
  );
  assert.deepEqual(queue(p, { ...state, selectedMonth: '2027-03' }), []);
  assert.deepEqual(queue(), []);
});

test('backup check respects the preference and seven day boundary', () => {
  const week = 7 * 86400000;
  const backup = (lastBackup) => queue(profile, state, { remind: true, lastBackup });
  assert.equal(backup(null)[0].kind, 'backup');
  assert.equal(backup(now.getTime() - week)[0].kind, 'backup');
  assert.deepEqual(backup(now.getTime() - week + 1), []);
  assert.deepEqual(queue(profile, state, { remind: false, lastBackup: null }), []);
});

test('a review carries skips and decisions across redraws and drops resolved issues', () => {
  const items = queue({ ...profile, paid: [] }, state, { remind: true });
  const session = reviewSession();
  session.decide(items[0], 'skip');
  session.decide(items[1], 'reviewed');
  assert.deepEqual(session.remaining(items), [items[2]]);
  assert.equal(session.undo(), items[1].key);
  assert.deepEqual(session.remaining(items), items.slice(1));
  assert.deepEqual(session.remaining(items.slice(1)), items.slice(1));
  assert.equal(session.undo(), undefined);
  assert.deepEqual(session.remaining(items), items);
});

test('virtual pot moves are neither spending nor duplicate payment candidates', () => {
  const move = { date: buy.date, itemId: 'pot-trip', note: 'Saved for Trip', amount: 2000 };
  const transactions = [
    { ...move, id: 'pot-entry-1' },
    { ...move, id: 'pot-entry-2' },
  ];
  assert.deepEqual(queue({ ...profile, transactions }), []);
});
