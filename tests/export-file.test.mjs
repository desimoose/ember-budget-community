import { test } from 'node:test';
import assert from 'node:assert/strict';

const classes = new Set();
const status = {
  textContent: 'Saved on this device',
  classList: {
    add: (name) => classes.add(name),
    contains: (name) => classes.has(name),
    toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)),
  },
};
let broken = false;
globalThis.document = {
  querySelector: (q) => (q === '#save-status' ? status : null),
  createElement: () => ({
    click() {
      if (broken) throw Error('Blocked.');
    },
  }),
};
const { exportFile } = await import('../io.mjs');

test('a failed export says so until one works, then the old status returns', async () => {
  broken = true;
  assert.equal(await exportFile('a.csv', 'x', 'text/csv'), false);
  assert.equal(await exportFile('a.csv', 'x', 'text/csv'), false);
  assert.equal(status.textContent, 'File not saved. Blocked.');
  assert.ok(classes.has('error-text'));
  broken = false;
  assert.equal(await exportFile('a.csv', 'x', 'text/csv'), true);
  assert.equal(status.textContent, 'Saved on this device');
  assert.ok(!classes.has('error-text'));
});

test('a later warning is not wiped by an export that works', async () => {
  broken = true;
  await exportFile('a.csv', 'x', 'text/csv');
  status.textContent = 'Storage is full.';
  broken = false;
  await exportFile('a.csv', 'x', 'text/csv');
  assert.equal(status.textContent, 'Storage is full.');
  assert.ok(classes.has('error-text'));
});
