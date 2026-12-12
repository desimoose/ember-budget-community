import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCSV,
  categorize,
  findDuplicates,
  createImportPreview,
  applyImport,
  normalizeDescription,
} from '../imports.mjs';

// Fixture helper: minimal state and profile matching integration shape.
function createFixture(month = '2027-03') {
  const p = {
    id: 'profile-1',
    name: 'Budget 1',
    groups: [
      {
        id: 'income',
        name: 'Income',
        items: [{ id: 'salary', name: 'Salary', planned: 0, actual: null }],
      },
      {
        id: 'living',
        name: 'Living',
        items: [{ id: 'food', name: 'Food', planned: 0, actual: null }],
      },
    ],
    transactions: [],
  };
  const s = {
    selectedMonth: month,
    selectedProfile: 'profile-1',
    currency: 'CAD',
    accounts: [{ id: 'a', profile: 'profile-1', name: 'Chequing', opening: 10000, kind: 'asset' }],
    months: {},
  };
  s.months[`${month}|profile-1`] = p;
  return { s, p };
}

test('parseCSV handles quoted commas, escaped quotes, newlines and header mapping', () => {
  const csv = [
    'Date,Description,Amount,Category',
    '"2027-03-15","Lunch with ""Bob"", and, friends","12.34","food"',
    '"2027-03-16","Salary ""March""","(2500.00)","salary"',
    '"2027-03-17","Multi-line\ndescription","(1,234.56)","food"',
  ].join('\n');

  const rows = parseCSV(csv, {
    date: 'Date',
    description: 'Description',
    amount: 'Amount',
    category: 'Category',
  });

  assert.equal(rows.length, 3);

  assert.equal(rows[0].date, '2027-03-15');
  assert.equal(rows[0].description, 'Lunch with "Bob", and, friends');
  assert.equal(rows[0].amountCents, 1234);
  assert.equal(rows[0].flow, 'credit');
  assert.equal(rows[0].category, 'food');

  assert.equal(rows[1].date, '2027-03-16');
  assert.equal(rows[1].description, 'Salary "March"');
  assert.equal(rows[1].amountCents, 250000);
  assert.equal(rows[1].flow, 'debit');
  assert.equal(rows[1].category, 'salary');

  assert.equal(rows[2].date, '2027-03-17');
  assert.equal(rows[2].description, 'Multi-line\ndescription');
  assert.equal(rows[2].amountCents, 123456);
  assert.equal(rows[2].flow, 'debit');
  assert.equal(rows[2].category, 'food');
});

test('parseCSV normalizes debit/credit and negative amounts to positive cents with refund flag', () => {
  const csvCreditDebit = [
    'Date,Description,Debit,Credit',
    '2027-03-01,Cash withdrawal,40.00,',
    '2027-03-02,Refund from store,,15.00',
  ].join('\n');
  const rows = parseCSV(csvCreditDebit, {
    date: 'Date',
    description: 'Description',
    debit: 'Debit',
    credit: 'Credit',
  });
  assert.equal(rows[0].amountCents, 4000);
  assert.equal(rows[0].flow, 'debit');
  assert.equal(rows[1].amountCents, 1500);
  assert.equal(rows[1].flow, 'credit');

  const csvSigned = [
    'Date,Description,Amount',
    '2027-03-03,Expense,-12.50',
    '2027-03-04,Income,250.00',
  ].join('\n');
  const signedRows = parseCSV(csvSigned, {
    date: 'Date',
    description: 'Description',
    amount: 'Amount',
  });
  assert.equal(signedRows[0].amountCents, 1250);
  assert.equal(signedRows[0].flow, 'debit');
  assert.equal(signedRows[1].amountCents, 25000);
  assert.equal(signedRows[1].flow, 'credit');
});

test('parseCSV rejects malformed dates, amounts and CSV structure with safe errors', () => {
  const badDate = 'Date,Description,Amount\n2027-13-01,Test,10.00';
  assert.throws(
    () => parseCSV(badDate, { date: 'Date', description: 'Description', amount: 'Amount' }),
    /Invalid date/,
  );

  const badAmount = 'Date,Description,Amount\n2027-03-01,Test,abc';
  assert.throws(
    () => parseCSV(badAmount, { date: 'Date', description: 'Description', amount: 'Amount' }),
    /Invalid amount/,
  );

  const unclosedQuote = 'Date,Description,Amount\n"2027-03-01,Test,10.00';
  assert.throws(
    () => parseCSV(unclosedQuote, { date: 'Date', description: 'Description', amount: 'Amount' }),
    /Malformed CSV|Unterminated quote/,
  );

  const missingHeader = 'Date,Description\n2027-03-01,Test';
  assert.throws(
    () => parseCSV(missingHeader, { date: 'Date', description: 'Description', amount: 'Amount' }),
    /Missing required column/,
  );
});

test('categorize uses conservative keyword matches and leaves unknown merchants unassigned', () => {
  const categories = ['food', 'salary'];
  const desc = 'GROCERY STORE PURCHASE';
  const result1 = categorize(desc, categories);
  const result2 = categorize(desc, categories);
  assert.equal(result1, 'food');
  assert.equal(result2, 'food');
  assert.equal(categorize('Unrecognized merchant', categories), null);
});

test('findDuplicates detects duplicates within file and against existing transactions using stable logic', () => {
  const rows = [
    { date: '2027-03-05', amountCents: 1234, description: '  Coffee  Shop ' },
    { date: '2027-03-05', amountCents: 1234, description: 'coffee shop' },
    { date: '2027-03-06', amountCents: 1234, description: 'Coffee Shop' },
  ];
  const existing = [
    { id: 'old1', date: '2027-03-05', amountCents: 1234, description: 'coffee shop', note: '' },
  ];

  const { withinFile, againstExisting } = findDuplicates(rows, existing);

  // Within file: rows[0] and rows[1] normalized descriptions match and same date/amount -> duplicate.
  assert.deepEqual(withinFile, new Set([1]));
  // Against existing: rows[0] (or rows[1]) matches existing due to normalized description, date, amount.
  assert.deepEqual(againstExisting, new Set([0, 1]));
  // rows[2] has different date, not duplicate.
  assert.ok(!withinFile.has(2));
  assert.ok(!againstExisting.has(2));

  // Normalization helper should be exported and consistent.
  assert.equal(normalizeDescription('  Coffee  Shop '), 'coffee shop');
});

test('createImportPreview filters by selected month, maps categories, skips duplicates, and does not mutate state', () => {
  const { s, p } = createFixture('2027-03');

  // Add an existing transaction to test duplicate detection.
  p.transactions.push({
    id: 'existing1',
    date: '2027-03-10',
    amount: 5000,
    note: 'Grocery run',
    itemId: 'food',
    accountId: 'a',
    refund: false,
  });

  const parsedRows = [
    // In selected month, valid, maps to food, not duplicate
    { date: '2027-03-12', description: 'Restaurant', amountCents: 2500, refund: false },
    // In selected month, but duplicate of existing
    { date: '2027-03-10', description: 'Grocery run', amountCents: 5000, refund: false },
    // In a different month -> should be filtered out
    { date: '2027-02-20', description: 'Old expense', amountCents: 1000, refund: false },
    // In selected month but category not in profile -> should be excluded or mapped to null? Assume categorize returns null for unknown.
    { date: '2027-03-15', description: 'Unknown item', amountCents: 777, refund: false },
  ];

  const preview = createImportPreview(parsedRows, s, p);

  assert.equal(preview.rows.length, 3);
  assert.equal(preview.rows[0].date, '2027-03-12');
  assert.equal(preview.rows[0].itemId, 'food');
  assert.equal(preview.rows[0].amountCents, 2500);
  assert.equal(preview.rows[0].refund, false);
  assert.equal(preview.rows[0].accountId, null, 'unmapped accounts stay unassigned');
  assert.ok(preview.rows[0].id);
  assert.equal(preview.rows[1].duplicate, true);
  assert.equal(preview.rows[1].duplicateReason, 'Duplicate of existing transaction');
  assert.equal(preview.rows[2].itemId, null);
  assert.equal(preview.rows[2].include, undefined);
  assert.equal(preview.duplicates.count, 1);
  // Original state and profile untouched.
  assert.equal(p.transactions.length, 1);
  assert.equal(Object.keys(s.months).length, 1);
});

test('applyImport appends complete transactions with ids/itemId/date/note/accountId/refund and does not mutate input', () => {
  const { s, p } = createFixture('2027-04');
  const approvedRows = [
    {
      date: '2027-04-05',
      description: 'Salary',
      amountCents: 300000,
      refund: false,
      itemId: 'salary',
    },
    {
      date: '2027-04-06',
      description: 'Groceries',
      amountCents: 5500,
      refund: true,
      itemId: 'food',
    },
  ];

  const newState = applyImport(s, p, approvedRows);

  // Original unchanged.
  assert.equal(p.transactions.length, 0);
  assert.equal(Object.keys(s.months).length, 1);

  const newProfile = newState.months['2027-04|profile-1'];
  assert.equal(newProfile.transactions.length, 2);
  for (const t of newProfile.transactions) {
    assert.ok(t.id);
    assert.ok(['salary', 'food'].includes(t.itemId));
    assert.equal(t.date.startsWith('2027-04-'), true);
    assert.equal(t.amount >= 0, true);
    assert.equal(typeof t.refund, 'boolean');
    assert.equal(t.accountId, 'a');
    assert.ok(t.note !== undefined);
  }
});

test('payroll reversal reduces income; grocery purchase is not a refund', () => {
  const { s, p } = createFixture('2027-03');
  const parsed = parseCSV(
    'Date,Description,Amount,Category\n2027-03-17,Returned deposit,-25.00,salary\n2027-03-18,Grocery,-10.00,food',
    { date: 'Date', description: 'Description', amount: 'Amount', category: 'Category' },
  );
  const { rows } = createImportPreview(parsed, s, p);
  assert.equal(rows[0].refund, true);
  assert.equal(rows[1].refund, false);
});
