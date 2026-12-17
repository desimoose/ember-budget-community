import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { channel, invite, redeem, makeSecret, pairCode } from '../sync.mjs';
const require = createRequire(new URL('../site/package.json', import.meta.url));
const { Miniflare, convertV4MiniflareOptions } = require('miniflare');
const { buildSync } = require('esbuild');
const script = buildSync({
  stdin: {
    contents:
      "import { onRequest } from './functions/sync.js';export default {fetch(request,env){return onRequest({request,env})}}",
    resolveDir: process.cwd(),
  },
  format: 'esm',
  bundle: true,
  write: false,
}).outputFiles[0].text;
const mf = new Miniflare(
  convertV4MiniflareOptions({
    workers: [
      {
        name: 'sync',
        modules: true,
        script,
        d1Databases: ['EMBER_SYNC'],
        compatibilityDate: '2025-04-01',
      },
    ],
  }),
);
try {
  const db = await mf.getD1Database('EMBER_SYNC');
  await db.exec(readFileSync('relay/schema.sql', 'utf8'));
  await db.exec(readFileSync('relay/admission.sql', 'utf8'));
  const endpoint = 'https://example.test/sync';
  const run = (body, origin = 'http://127.0.0.1:17843', ip = '192.0.2.1') =>
    mf.dispatchFetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin, 'CF-Connecting-IP': ip },
      body: JSON.stringify(body),
    });
  const send = async (body) => {
    const r = await run(body);
    assert.equal(r.status, 200, body.op);
    assert.equal(r.headers.get('Cache-Control'), 'no-store');
    return r.json();
  };
  const key = makeSecret(),
    code = pairCode(),
    a = await channel(key);
  const value = { op: 'create', token: a.token, box: a.seal('fictional test', 1) };
  assert.equal((await run(value, 'https://other.example')).status, 403);
  assert.equal((await send({ op: 'available', token: a.token })).protocol, 1);
  await send(value);
  assert.deepEqual(await send({ op: 'head', token: a.token }), { rev: 1 });
  await send(await invite(key, code));
  assert.equal(await redeem(send, code), key);
  assert.equal(a.open(await send({ op: 'read', token: a.token })), 'fictional test');
  const update = { op: 'put', token: a.token, rev: 1, box: a.seal('second', 2) };
  await send(update);
  assert.equal((await run(update)).status, 409);
  await send({ op: 'delete', rev: 2, token: a.token });
  assert.equal((await run({ op: 'read', token: a.token })).status, 409);
  await db.exec("WITH RECURSIVE nums(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM nums WHERE n<100) INSERT INTO ledgers SELECT n,1,'dummy' FROM nums");
  await db.exec(readFileSync('relay/pages.sql', 'utf8'));
  assert.equal((await run(value)).status, 429);
  await db.exec("DELETE FROM ledgers WHERE id='1'");
  await send(value);
  await db.exec("DELETE FROM ledgers WHERE id='2'");
  const extra = { ...value, token:makeSecret() };
  assert.equal((await run(extra)).status,429);
  assert.equal((await run(extra,undefined,'192.0.2.2')).status,200);
  assert.equal((await run({op:'head',token:a.token})).status,200);
  console.log('PASS one network limited, another admitted and existing budget accessible');
  for (let i = 0; i < 125; i++) {
    const r = await run({ op: 'available', token: a.token });
    if (r.status === 429) break;
    assert.ok(i < 124, 'burst should be limited');
  }
  console.log(
    'PASS Cloudflare local D1 and Pages function, desktop origin, code redemption, concurrent write refusal and delete',
  );
} finally {
  await mf.dispose();
}
