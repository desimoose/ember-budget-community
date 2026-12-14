import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarPlan, businessDate, calendarFile } from '../calendar.mjs';

function sample() {
  return {
    selectedMonth: '2027-12',
    selectedProfile: 'me',
    months: {
      '2027-12|me': {
        id: 'me',
        groups: [
          {
            id: 'bills',
            items: [
              { id: 'gift', name: 'Birthday', planned: 500 },
              { id: 'sub', name: 'Stream', dueDay: 31 },
            ],
          },
          { id: 'debt', items: [{ id: 'emi', name: 'Loan' }] },
          { id: 'income', items: [{ id: 'pay', name: 'Salary', dueDay: 2 }] },
        ],
      },
    },
    schedules: [
      { profile: 'me', itemId: 'gift', day: 1, active: [1], amount: 10001 },
      {
        profile: 'me',
        itemId: 'emi',
        day: 31,
        active: [12, 3, 6, 9],
        amount: 1000,
        endMonth: '2028-06',
      },
      { profile: 'other', itemId: 'sub', day: 4, active: [12] },
    ],
  };
}
test('seven days include today, cross years and project missing months without creating them', () => {
  const s = sample(),
    before = structuredClone(s);
  const { events, week, plans } = calendarPlan(s, '2027-12-27');
  assert.deepEqual(
    events.map((e) => e.date),
    ['2027-12-02', '2027-12-31', '2027-12-31'],
  );
  assert.deepEqual(
    week.map((e) => e.date),
    ['2027-12-31', '2027-12-31', '2028-01-01', '2028-01-02'],
  );
  assert.equal(week.at(-1).income, true);
  assert.equal(week.at(-2).amount, 10001);
  assert.equal(plans.find((p) => p.id === 'gift').monthly, 834);
  assert.equal(plans.find((p) => p.id === 'emi').remaining, 3);
  assert.equal(plans.find((p) => p.id === 'emi').monthly, 334);
  assert.deepEqual(s, before);
});
test('paid entries remain on grid and leave the week and countdown, opened month wins', () => {
  const s = sample();
  s.months['2027-12|me'].paid = ['emi'];
  s.months['2028-01|me'] = { id: 'me', groups: [] };
  const { events, week, plans } = calendarPlan(s, '2027-12-28');
  assert.equal(events.find((e) => e.id === 'emi').paid, true);
  assert.deepEqual(
    week.map((e) => e.id),
    ['sub'],
  );
  assert.equal(plans.find((p) => p.id === 'emi').remaining, 2);
});
test('leap day, schedule bounds and cent safety', () => {
  const s = sample();
  s.selectedMonth = '2028-02';
  s.schedules[0].startMonth = '2029-01';
  const plan = calendarPlan(s, '2028-02-29');
  assert.deepEqual(
    plan.week.map((e) => e.date),
    ['2028-02-29', '2028-03-02'],
  );
  s.schedules[1].amount = Number.MAX_SAFE_INTEGER + 1;
  assert.throws(() => calendarPlan(s, '2028-02-29'), /amount/i);
});
test('business day preview skips weekends and consecutive holidays across months', () => {
  assert.equal(businessDate('2028-01-01', -1, ['2027-12-31']), '2027-12-30');
  assert.equal(businessDate('2028-01-01', 1, ['2028-01-03', '2028-01-04']), '2028-01-05');
  assert.equal(businessDate('2028-01-01', 0, []), '2028-01-01');
});
test('all-day iCalendar exports escape names, fold UTF-8 and leave out amounts', () => {
  const events = [
    {
      id: 'gift',
      date: '2028-02-29',
      name: 'A, B; C\nEND:VEVENT' + '🎉'.repeat(40),
      amount: 123456,
    },
  ];
  const file = calendarFile(events, 'me');
  assert.match(file, /DTSTART;VALUE=DATE:20280229\r\nDTEND;VALUE=DATE:20280301/);
  assert.ok(file.includes('A\\, B\\; C\\nEND:VEVENT'));
  assert.equal(file.split('\r\nEND:VEVENT').length, 2);
  assert.ok(file.split('\r\n').every((line) => Buffer.byteLength(line) <= 75));
  assert.ok(!file.includes('123456'));
});
