import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { temporaryBuild } from '../scripts/temporary-build.mjs';
import { join } from 'node:path';
import { buildLedger } from '../scripts/build-ledger.mjs';
test('standalone self-host output includes only app assets, license and headers', async (t) => {
  assert.deepEqual(await readFile('site/community-license.txt'), await readFile('LICENSE'));
  const temp = await temporaryBuild();
  const dir = temp.root;
  await writeFile(join(dir, 'private.json'), 'fictional record');
  const target = await buildLedger(dir);
  const assets = JSON.parse(await readFile('assets.json', 'utf8'));
  const allowed = [
    join(dir, 'private.json'),
    ...[...assets, '_headers', 'LICENSE.txt'].map((f) => join(target, f)),
  ];
  t.after(() => temp.dispose(allowed));
  const actual = (await readdir(target, { recursive: true, withFileTypes: true }))
    .filter((f) => f.isFile())
    .map((f) =>
      join(f.parentPath, f.name)
        .slice(target.length + 1)
        .replaceAll('\\', '/'),
    );
  assert.deepEqual(actual.sort(), [...assets, 'LICENSE.txt', '_headers'].sort());
  assert.match(await readFile(join(target, '_headers'), 'utf8'), /^\/worker\.mjs/m);
  assert.match(await readFile(join(target, 'LICENSE.txt'), 'utf8'), /Permission is hereby granted/);
  for (const file of assets.filter((f) => /\.(mjs|css|html)$/.test(f))) {
    const source = await readFile(join(target, file), 'utf8');
    assert.doesNotMatch(source, /https?:\/\/(?!www\.w3\.org\/)/i, file);
  }
});

test('temporary cleanup refuses unexpected files and repeated cleanup is harmless', async () => {
  const tmp = await temporaryBuild();
  const f = join(tmp.root, 'sentinel.txt');
  await writeFile(f, 'fixture');
  await assert.rejects(tmp.dispose([]), /Unexpected file/);
  assert.equal(await readFile(f, 'utf8'), 'fixture');
  await tmp.dispose([f]);
  await tmp.dispose([f]);
});
