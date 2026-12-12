import test from 'node:test';
import assert from 'node:assert/strict';
import { makeVault, openVault, safetyPass, protect, reveal } from '../lockbox.mjs';
test('master and safety keys are independent, tampering fails and reset rotates both', async () => {
  const original = 'example ledger never stored in clear';
  const secret = 'coat maple music whale north';
  const pass = safetyPass();
  const { record, key } = await makeVault(original, secret, pass);
  await assert.rejects(openVault({ ...record, pending: undefined }, pass, true));
  const json = JSON.stringify(record);
  for (const text of [original, secret, pass]) assert.ok(!json.includes(text));
  assert.equal((await openVault(record, secret)).raw, original);
  assert.equal((await openVault(record, pass, true)).raw, original);
  await assert.rejects(openVault(record, 'an invalid example passphrase'));
  await assert.rejects(openVault(record, safetyPass(), true));
  await assert.rejects(
    openVault({ ...record, data: record.data.slice(0, -4) + 'AAAA' }, pass, true),
  );
  const a = protect(key, original, 'copy'),
    b = protect(key, original, 'copy');
  assert.notEqual(a, b);
  assert.throws(() => reveal(key, a, 'ledger'));
  const next = await makeVault(original, 'new secret unique phrase', safetyPass(), key);
  await assert.rejects(openVault(next.record, pass, true));
  await assert.rejects(openVault(next.record, secret));
  assert.throws(() => reveal(key, next.record.data, 'ledger'));
  assert.deepEqual((await openVault(next.record, 'new secret unique phrase')).previous, key);
});
