import test from 'node:test';
import assert from 'node:assert/strict';
import * as payday from '../payday.mjs';

const base = { today: '2027-01-01', until: '2027-01-10', account: 'a', cushion: 20000 };
const rule = (itemId, day, amount) => ({ profile: 'p', accountId: 'a', itemId, day, amount });
function fixture() {
  const month = {
    id: 'p',
    groups: [
      {
        id: 'bills',
        items: [
          { id: 'rent', name: 'Rent' },
          { id: 'power', name: 'Hydro' },
        ],
      },
      { id: 'income', items: [{ id: 'pay', name: 'Pay' }] },
    ],
  };
  return {
    selectedProfile: 'p',
    accounts: [
      { id: 'a', profile: 'p', kind: 'asset', opening: 110000 },
      { id: 'b', profile: 'p', kind: 'asset', opening: 45000 },
    ],
    months: { '2027-01|p': month },
    schedules: [rule('rent', 3, 70000), rule('power', 6, 8500)],
  };
}
test('lowest day, cushion and a reversible $150 preview, no state change', () => {
  const s = fixture(),
    before = structuredClone(s);
  const result = payday.forecast(s, base);
  assert.deepEqual([result.low, result.day, result.room], [31500, '2027-01-06', 11500]);
  assert.equal(payday.forecast(s, { ...base, preview: 15000, on: '2027-01-02' }).room, -3500);
  assert.equal(payday.forecast(s, { ...base, account: 'b' }).low, 45000);
  assert.deepEqual(s, before);
});
test('account movements count once including splits and refunds, virtual allocations are excluded', () => {
  const s = fixture(),
    m = s.months['2027-01|p'];
  m.transactions = [
    {
      accountId: 'a',
      date: '2027-01-03',
      amount: 70000,
      splits: [{ itemId: 'rent', amount: 70000 }],
    },
    { accountId: 'a', date: base.today, amount: 1000, itemId: 'power', refund: true },
    { date: base.today, amount: 3000, itemId: 'pot' },
    { accountId: 'b', date: base.today, amount: 5000, itemId: 'food' },
  ];
  m.transfers = [{ fromAccountId: 'a', toAccountId: 'b', amount: 2500, date: '2027-01-04' }];
  assert.equal(payday.forecast(s, base).low, 30000);
  m.paid = ['rent'];
  assert.equal(payday.forecast(s, { ...base, today: '2027-01-04' }).low, 30000);
});
test('payday debits precede income, opening low retained, no speculative deposits', () => {
  const s = fixture();
  s.schedules = [rule('pay', 3, 50000), rule('power', 10, 8500)];
  assert.equal(payday.forecast(s, base).low, 101500);
  assert.equal(payday.forecast(s, { ...base, income: true }).low, 110000);
  s.schedules[0].day = 10;
  assert.equal(payday.forecast(s, { ...base, income: true }).low, 101500);
});
test('leap day, year boundary and inactive months without materializing a new month', () => {
  const s = fixture();
  s.schedules = [{ ...rule('rent', 31, 7500), active: [2] }];
  const f = payday.forecast(s, { ...base, today: '2027-12-29', until: '2028-03-01' });
  assert.equal(f.day, '2028-02-29');
  assert.equal(f.events.length, 1);
  assert.equal(Object.keys(s.months).length, 1);
});
test('flag overdue bills and incomplete schedules, reject invalid dates and negative cushions', () => {
  const s = fixture();
  delete s.schedules[1].accountId;
  assert.equal(payday.forecast(s, { ...base, today: '2027-01-04' }).warnings.length, 2);
  for (const x of [
    { until: '2027-02-29' },
    { cushion: -1 },
    { account: 'other' },
    { preview: 100, on: '2028-01-01' },
  ])
    assert.throws(() => payday.forecast(s, { ...base, ...x }));
});

test('a later transaction on the same line cannot hide an earlier bill', () => {
  const s = fixture(),
    m = s.months['2027-01|p'];
  m.transactions = [
    { id: 'late', date: '2027-01-25', accountId: 'a', amount: 70000, itemId: 'rent' },
  ];
  assert.equal(payday.forecast(s, base).low, 31500);
  m.paid = m.autoPaid = ['rent'];
  assert.equal(payday.forecast(s, base).low, 31500);
});
test('a later refund does not bring a recorded payment back into the schedule', () => {
  const s = fixture();
  s.months['2027-01|p'].transactions = [
    { date: '2027-01-03', accountId: 'a', amount: 70000, itemId: 'rent' },
    { date: '2027-01-08', accountId: 'a', amount: 70000, itemId: 'rent', refund: true },
  ];
  assert.equal(payday.forecast(s, base).low, 31500);
});
test('a bill with a due day but no schedule is warned about in a month not yet opened', () => {
  const s = fixture();
  s.schedules = [];
  s.months['2027-01|p'].groups[0].items[0] = {
    id: 'rent',
    name: 'Rent',
    dueDay: 1,
    planned: 70000,
  };
  s.months['2027-01|p'].paid = ['rent'];
  const opened = payday.forecast(s, { ...base, today: '2027-01-02', until: '2027-01-10' });
  assert.equal(opened.warnings.length, 0, 'January rent is marked paid');
  const ahead = payday.forecast(s, { ...base, today: '2027-01-28', until: '2027-02-15' });
  assert.ok(
    ahead.warnings.some((w) => w.startsWith('Rent ')),
    'February rent is due on the 1st and must not vanish: ' + JSON.stringify(ahead.warnings),
  );
});
test('opening the month does not hide a due-day bill whose planned amount is still blank', () => {
  const s = fixture();
  s.schedules = [];
  s.months['2027-01|p'].groups[0].items[0] = { id: 'rent', name: 'Rent', dueDay: 10 };
  const result = payday.forecast(s, { ...base, today: '2027-01-02', until: '2027-01-20' });
  assert.ok(
    result.warnings.some((w) => w.startsWith('Rent ')),
    'Bills lists Rent by its due day, so the forecast must say it is not counted: ' +
      JSON.stringify(result.warnings),
  );
});
