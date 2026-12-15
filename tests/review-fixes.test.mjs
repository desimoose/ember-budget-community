// Regression tests for the 2.2.0 code review (import bugs #1 to #4).
// Each test was seen failing on 980634b before its fix.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readStatement, findDuplicates, normalizeDescription } from '../imports.mjs';
import { readRows } from '../parse.mjs';

const MAP = { date: 'Date', description: 'Description', amount: 'Amount' };
const rowsOf = (csv) => readStatement(csv, MAP).rows.map((r) => [r.date, r.description, r.amountCents]);

test('#1 a stray quote inside an unquoted field is a literal character', () => {
  const csv =
    'Date,Description,Amount\n' +
    '2027-01-05,Coffee 5" cup,-4.50\n' +
    '2027-01-06,Lunch 12" box,-9.00\n' +
    '2027-01-07,Rent,-900.00\n';
  assert.deepEqual(rowsOf(csv), [
    ['2027-01-05', 'Coffee 5" cup', 450],
    ['2027-01-06', 'Lunch 12" box', 900],
    ['2027-01-07', 'Rent', 90000],
  ]);
  // A single stray quote must not swallow the rest of the file either.
  assert.deepEqual(readRows('a,5" cup,b\nc,d,e\n'), [
    ['a', '5" cup', 'b'],
    ['c', 'd', 'e'],
  ]);
});

test('#1 properly quoted fields still work (commas, newlines, escaped quotes)', () => {
  assert.deepEqual(readRows('"a,b","line1\nline2","say ""hi"""\n'), [
    ['a,b', 'line1\nline2', 'say "hi"'],
  ]);
  assert.throws(() => readRows('"unterminated,x\n'), /unterminated quote/);
});

test('#2 a DR/CR column with a blank cell stops the import instead of booking debits as money in', () => {
  const csv =
    'Date,Description,Amount,Type\n' +
    '2027-01-05,Shop,25.00,DR\n' +
    '2027-01-06,Pay,100.00,CR\n' +
    '2027-01-07,Fee,5.00,\n';
  assert.throws(() => readStatement(csv, MAP), /Row 4.*(DR|direction)/i);
});

test('#2 review: a one-word column with blanks is not a direction column; rows read exactly as without it', () => {
  // A payment-method column ("Debit" on card rows, blank on a direct debit) and a card
  // statement marking only CR must not flip any row: they import as if the column were absent.
  for (const [name, marks] of [
    ['Method', ['Debit', '', 'Debit']],
    ['Flag', ['', 'CR', '']],
    ['Memo', ['', '', 'Credit']],
  ]) {
    const body = [
      ['2024-01-05', 'Shop', '10.00'],
      ['2024-01-06', 'Rent DD', '500.00'],
      ['2024-01-07', 'Cafe', '3.00'],
    ];
    const withCol = readStatement(
      `Date,Description,Amount,${name}\n` + body.map((r, k) => [...r, marks[k]].join(',')).join('\n') + '\n',
      MAP,
    );
    const without = readStatement(
      'Date,Description,Amount\n' + body.map((r) => r.join(',')).join('\n') + '\n',
      MAP,
    );
    assert.equal(withCol.directionColumn, null, name);
    assert.deepEqual(
      withCol.rows.map((r) => [r.flow, r.amountCents]),
      without.rows.map((r) => [r.flow, r.amountCents]),
      name,
    );
  }
});

test('#1 review: a quote after spaces still opens a quoted field, and headers like that still import', () => {
  assert.deepEqual(readRows('2024-01-01, "Smith, John", 10.00\n'), [
    ['2024-01-01', ' Smith, John', ' 10.00'],
  ]);
  const x = readStatement(
    '"Date", "Description", "Amount"\n"2027-01-05", "Smith, John", "-10.00"\n',
    MAP,
  );
  assert.deepEqual(
    x.rows.map((r) => [r.date, r.description.trim(), r.amountCents]),
    [['2027-01-05', 'Smith, John', 1000]],
  );
});

test('#4 review: emoji descriptions differ; emoji-only rule text stays invalid', () => {
  const row = (description) => ({ date: '2027-01-05', amountCents: -300, description });
  const cup = '☕️';
  const burger = '🍔️';
  assert.deepEqual([...findDuplicates([row(cup)], [{ date: '2027-01-05', amount: -300, note: burger }], []).againstExisting], []);
  assert.equal(normalizeDescription('❤️'), '');
});

test('#4 review: Latin letters outside a-z normalize exactly as before, so saved rules keep matching', () => {
  assert.equal(normalizeDescription('SØSTRENE GRENE 123'), 's strene grene 123');
  assert.equal(normalizeDescription('STRAßE'), 'stra e');
  assert.equal(normalizeDescription('ŁÓDŹ'), 'odz');
});

test('#2 a complete DR/CR column is still detected and used', () => {
  const x = readStatement(
    'Date,Description,Amount,Type\n2027-01-05,Shop,25.00,DR\n2027-01-06,Pay,100.00,CR\n',
    MAP,
  );
  assert.equal(x.directionColumn, 'Type');
  assert.deepEqual(
    x.rows.map((r) => r.flow),
    ['debit', 'credit'],
  );
});

test('#2 a mostly blank notes column that happens to say CR once is not treated as direction', () => {
  const x = readStatement(
    'Date,Description,Amount,Memo\n' +
      '2027-01-05,Shop,-25.00,\n' +
      '2027-01-06,Pay,100.00,\n' +
      '2027-01-07,Cafe,-5.00,\n' +
      '2027-01-08,Gift,-7.00,CR\n',
    MAP,
  );
  assert.equal(x.directionColumn, null);
});

test('#3 a description over 120 characters is still caught as a duplicate on re-import', () => {
  const long = 'GROCERY STORE PURCHASE '.repeat(7).trim();
  assert.ok(long.length > 120);
  const { againstExisting } = findDuplicates(
    [{ date: '2027-01-05', amountCents: -500, description: long }],
    [{ date: '2027-01-05', amount: -500, note: long.slice(0, 120) }],
    [],
  );
  assert.deepEqual([...againstExisting], [0]);
});

test('#4 different non-Latin merchants are not duplicates; the same one twice still is', () => {
  const sevenEleven = 'セブン-イレブン';
  const lawson = 'ローソン';
  const coffee = 'Кофейня';
  const row = (description) => ({ date: '2027-01-05', amountCents: -300, description });
  assert.deepEqual([...findDuplicates([row(sevenEleven), row(lawson), row(coffee)], [], []).withinFile], []);
  assert.deepEqual([...findDuplicates([row(lawson), row(lawson)], [], []).withinFile], [1]);
  // Emoji-only descriptions normalize to nothing; different ones must not collide either.
  assert.deepEqual([...findDuplicates([row('☕'), row('🍔')], [], []).withinFile], []);
});

test('#4 Latin normalization is unchanged', () => {
  assert.equal(normalizeDescription('  Café  Shop!! '), 'cafe shop');
  assert.equal(normalizeDescription('TIM HORTONS #1234'), 'tim hortons 1234');
  assert.equal(normalizeDescription('ローソン').length > 0, true);
});
