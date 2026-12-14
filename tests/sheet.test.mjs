import assert from 'node:assert/strict';
import test from 'node:test';
import { sheetAmount, monthlySheet, workbook, carryPlan } from '../sheet.mjs';

test('amount cells keep locale, precedence and exact fractions until the final cent', () => {
  assert.equal(sheetAmount(''), null);
  assert.equal(sheetAmount('1,200.75'), 120075);
  assert.equal(sheetAmount('=1.000,50 - 0,50 * 3', false, 'EUR'), 99900);
  assert.equal(sheetAmount('1/3*3'), 100);
  assert.equal(sheetAmount('.01/2'), 1);
  assert.equal(sheetAmount('100 - 20 + 0.10 + .20'), 8030);
  assert.equal(sheetAmount('10000000000*0.01'), 10000000000);
});
test('invalid input, negative amounts, overflow and code never run', () => {
  for (const value of [
    '1/0',
    '1+',
    '3++4',
    '2-3',
    '2**3',
    '1+alert(1)',
    '10000000000+.01',
    '1e8',
    '(23)',
    '2+-1',
    '1+0.001',
  ])
    assert.throws(() => sheetAmount(value), value);
  assert.throws(() => sheetAmount('1+2', true));
});
function fixture() {
  const profile = {
    id: 'a',
    name: '<Budget>',
    groups: [
      {
        kind: 'income',
        id: 'salary',
        name: 'Income',
        items: [{ id: 'pay', name: 'Pay', planned: 10000, actual: 9000 }],
      },
      {
        kind: 'living',
        id: 'living',
        name: 'Living',
        items: [
          { id: 'foo', name: '=Test & Tea', planned: 2000, actual: 2200 },
          { id: 'bar', name: 'Bus', planned: null, actual: null },
          { id: 'rate', name: 'Other', rate: 0.05, actual: 0 },
        ],
      },
    ],
  };
  const previous = structuredClone(profile);
  previous.groups[1].items[0].actual = 1000;
  previous.groups[1].items[1].planned = 300;
  previous.transactions = [{ itemId: 'foo', amount: 400 }];
  const state = {
    selectedProfile: 'a',
    selectedMonth: '2027-01',
    currency: 'CAD',
    months: { '2026-12|a': previous },
  };
  return { state, profile, previous };
}
test('prior calendar month includes transactions, respects blank entries and profile boundaries', () => {
  const { state, profile } = fixture();
  const sheet = monthlySheet(state, profile);
  const [, tea, bus, other] = sheet.lines;
  assert.equal(tea.last, 1400);
  assert.equal(tea.change, 800);
  assert.equal(tea.high, true);
  assert.equal(tea.carry, 600);
  assert.equal(bus.carry, null);
  assert.equal(other.planned, 500);
  assert.equal(other.carry, null);
  state.selectedMonth = '2027-02';
  assert.equal(monthlySheet(state, profile).lines[1].last, null);
  state.selectedMonth = '2027-01';
  state.selectedProfile = 'b';
  assert.equal(monthlySheet(state, profile).lines[1].last, null);
});
test('carry uses last plan plus its positive remainder once, guarding stale edits and closed months', () => {
  const { state, profile, previous } = fixture();
  const line = monthlySheet(state, profile).lines[1];
  carryPlan(state, profile, line);
  assert.equal(profile.groups[1].items[0].planned, 2600);
  assert.equal(profile.groups[1].items[0].actual, 2200);
  assert.equal(monthlySheet(state, profile).lines[1].carry, null);
  assert.throws(() => carryPlan(state, profile, line));
  profile.groups[1].items[0].planned = 2000;
  profile.closed = true;
  assert.throws(() => carryPlan(state, profile, line));
  profile.closed = false;
  previous.transactions[0].amount = 500;
  assert.throws(() => carryPlan(state, profile, line));
});
test('workbook exports typed values and inert category text, keeping missing values blank', () => {
  const { state, profile } = fixture();
  const xml = workbook(monthlySheet(state, profile));
  assert.match(xml, /String">=Test &amp; Tea</);
  assert.match(xml, /Number">14.00</);
  assert.match(xml, /Number">75\.00</);
  assert.match(xml, /Number">68\.00</);
  assert.doesNotMatch(xml, /ss:Formula|undefined|NaN|null/);
});
