import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { relay } from '../relay/api.mjs';
import {
  makeSecret,
  pairCode,
  invite,
  redeem,
  channel,
  decide,
  fingerprint,
  compareCopies,
} from '../sync.mjs';
function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync('relay/schema.sql', 'utf8'));
  const run = async (sql, ...args) => db.prepare(sql).get(...args);
  let now = 1000000;
  const send = async (data) => relay(data, run, now);
  return { send, expire: () => (now += 301000), db };
}
test('one-use invite, no key or ledger in database, concurrent writes, erase', async () => {
  const { send, db } = fixture(),
    key = makeSecret(),
    code = pairCode(),
    a = await channel(key),
    raw = 'private test amount';
  const box = a.seal(raw, 1);
  await send({ op: 'create', token: a.token, box });
  assert.deepEqual({ ...(await send({ op: 'head', token: a.token })) }, { rev: 1 });
  await send(await invite(key, code, 1000000));
  const join = await redeem(send, code, 1000001);
  assert.equal(join, key);
  await assert.rejects(redeem(send, code, 1000010));
  const b = await channel(join),
    head = await send({ op: 'read', token: b.token });
  assert.equal(b.open(head), raw);
  assert.throws(() => b.open({ ...head, rev: 2 }));
  assert.throws(() =>
    b.open({ ...head, box: (head.box[0] === 'A' ? 'B' : 'A') + head.box.slice(1) }),
  );
  const rows = JSON.stringify(db.prepare('select * from ledgers').all());
  for (const s of [raw, key, code, a.token]) assert.ok(!rows.includes(s));
  const write = (box) => send({ op: 'put', token: b.token, rev: 1, box });
  const results = await Promise.allSettled([write(a.seal('left', 2)), write(b.seal('right', 2))]);
  assert.equal(results.filter((x) => x.status === 'fulfilled').length, 1);
  await assert.rejects(send({ op: 'read', token: makeSecret() }));
  await assert.rejects(send({ op: 'delete', token: b.token, rev: 1 }));
  await send({ op: 'delete', token: b.token, rev: 2 });
  await assert.rejects(send({ op: 'read', token: a.token }));
});
test('expired and revoked codes fail and oversize writes leave current copy intact', async () => {
  const { send, expire } = fixture(),
    key = makeSecret(),
    a = await channel(key),
    code = pairCode();
  await send({ op: 'create', token: a.token, box: a.seal('a', 1) });
  assert.deepEqual({ ...(await send({ op: 'head', token: a.token })) }, { rev: 1 });
  await send(await invite(key, code, 1000000));
  expire();
  await assert.rejects(redeem(send, code, 1000001));
  await assert.rejects(send({ op: 'put', token: a.token, rev: 1, box: 'x'.repeat(1900000) }));
  await send(await invite(key, code, 1301000));
  await send({ op: 'delete', token: a.token, rev: 1 });
  await assert.rejects(redeem(send, code, 1301001));
});
test('sync compares both devices with the last acknowledged copy and rejects rollback', async () => {
  const base = { rev: 2, hash: 'a', stamp: 's' };
  assert.equal(decide(base, 'a', 'a', 2, 's'), 'same');
  assert.equal(decide(base, 'b', 'a', 2, 's'), 'push');
  assert.equal(decide(base, 'a', 'b', 3, 't'), 'pull');
  assert.equal(decide(base, 'b', 'c', 3, 't'), 'conflict');
  assert.equal(decide(base, 'b', 'b', 3, 't'), 'same');
  assert.throws(() => decide(base, 'a', 'b', 1, 'r'));
  assert.throws(() => decide(base, 'a', 'a', 2, 'other'));
  assert.equal(
    await fingerprint({ selectedMonth: '2026-02', months: {} }),
    await fingerprint({ selectedMonth: '2026-01', months: {} }),
  );
});

test('review shows changed plan values even when both copies have the same entry count', () => {
  const month = (planned) => ({
    currency: 'CAD',
    months: {
      '2027-01|profile-1': { groups: [{ items: [{ id: 'a', name: 'Salary', planned }] }] },
    },
  });
  const diff = compareCopies(month(38000), month(41000));
  assert.match(diff, /Salary/);
  assert.match(diff, /380/);
  assert.match(diff, /410/);
});

test('unlink cancels outstanding codes without deleting the ledger', async () => {
  const {send} = fixture();
  const key = makeSecret(), code = pairCode(), a = await channel(key);
  await send({op:'create',token:a.token,box:a.seal('private',1)});
  await send(await invite(key,code,1000000));
  await send({op:'cancel',token:a.token});
  await send({op:'cancel',token:a.token});
  await assert.rejects(redeem(send,code,1000001));
  assert.equal(a.open(await send({op:'read',token:a.token})), 'private');
});

test('hosted admission limits persist across requests and leave existing saves writable', async () => {
  const {send,db} = fixture();
  db.exec(readFileSync('relay/pages.sql','utf8'));
  const a = await channel(makeSecret());
  for(let i=0;i<5;i++) await send({op:'create',token:i?makeSecret():a.token,box:a.seal('test',1)});
  await assert.rejects(send({op:'create',token:makeSecret(),box:a.seal('test',1)}));
  await send({op:'put',token:a.token,rev:1,box:a.seal('changed',2)});
  await send({op:'delete',token:a.token,rev:2});
  await send({op:'create',token:makeSecret(),box:a.seal('replacement',1)});
});
