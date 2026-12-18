// On-screen wording uses everyday words (DESIGN.md, "Less on screen, in plain words").
// Export column names in io.mjs and sheet.mjs keep their original terms on purpose,
// so older exports still import; those files are not scanned.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const screens = [
  'render.mjs',
  'close.mjs',
  'focus-ui.mjs',
  'activity.mjs',
  'everyday.mjs',
  'lock-ui.mjs',
  'help.mjs',
  'entry-row.mjs',
];
const retired = [
  /Remaining to assign/,
  /left to assign/i,
  /still to assign/i,
  /\bVariance\b/,
  /\bvariance is\b/,
  /allocations/i,
  /Actuals recorded/,
  /Review discrepancies/,
  /Total after refunds/,
  /Spent this month/, // the Activity total includes income lines
  /Local ledger · Unencrypted/,
  /Set master passphrase/,
  /month elapsed/,
];

test('screens avoid retired bookkeeping terms', async () => {
  const hits = [];
  for (const file of screens) {
    const lines = (await readFile(file, 'utf8')).split('\n');
    lines.forEach((line, i) => {
      if (line.trim().startsWith('//')) return;
      for (const word of retired) if (word.test(line)) hits.push(`${file}:${i + 1} ${word}`);
    });
  }
  assert.deepEqual(hits, []);
});
