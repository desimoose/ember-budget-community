import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { buildMobile, POLICY } from '../scripts/build-mobile.mjs';
import { decideCopy } from '../secure-store.mjs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const vault = (data, extra = {}) =>
  JSON.stringify({ emberVault: 2, salt: 's', master: 'm', safety: 'p', data, ...extra });
test('the safety copy is used, refreshed or questioned in the right cases', () => {
  const A = vault('a'),
    B = vault('b');
  const cases = [
    ['new user', null, 0, {}, 'none'],
    ['first encrypted save has no copy yet', A, 1, {}, 'refresh'],
    ['both agree', A, 4, { raw: A, seq: 4 }, 'none'],
    ['the save number was lost', A, 3, { raw: A, seq: 4 }, 'renumber'],
    ['closed before the copy was written', B, 5, { raw: A, seq: 4 }, 'refresh'],
    ['Android dropped the last save', A, 4, { raw: B, seq: 5 }, 'catchup'],
    [
      'closed right after the passphrase was set',
      '{"version":3}',
      0,
      { raw: A, seq: 1 },
      'catchup',
    ],
    ['web storage was wiped', null, 0, { raw: A, seq: 9 }, 'missing'],
    ['main save is cut off', A.slice(0, 30), 9, { raw: A, seq: 9 }, 'damaged'],
    ['same number, different text', A, 9, { raw: B, seq: 9 }, 'differs'],
    ['protection half finished', vault('b', { pending: 'x' }), 9, { raw: A, seq: 9 }, 'none'],
    ['half finished with no copy', vault('b', { pending: 'x' }), 0, {}, 'refresh'],
    ['copy will not open, main save is fine', A, 3, { unreadable: true }, 'refresh'],
    ['copy will not open and nothing else is left', null, 0, { unreadable: true }, 'unreadable'],
  ];
  for (const [name, raw, seq, copy, wanted] of cases)
    assert.equal(decideCopy(raw, seq, copy), wanted, name);
});

test('every ledger write goes through storeLedger, so no save can miss the safety copy', async () => {
  for (const file of (await readdir('.')).filter(
    (f) => f.endsWith('.mjs') && f !== 'platform.mjs',
  )) {
    const text = await readFile(file, 'utf8');
    assert.doesNotMatch(text, /localStorage\.setItem\(\s*(?:STORAGE_KEY|name)\b/, file);
  }
});

test('every shared import is shipped, and only the phone build has phone files', async (t) => {
  const assets = JSON.parse(await readFile('assets.json', 'utf8'));
  for (const file of assets.filter((f) => f.endsWith('.mjs'))) {
    const text = await readFile(file, 'utf8');
    for (const [, name] of text.matchAll(/(?:from|import\()\s*'\.\/([\w./-]+)'/g))
      if (name !== 'phone.mjs')
        assert.ok(assets.includes(name), `${file} imports ${name}, which is not shipped`);
  }
  assert.ok(!assets.some((f) => f.startsWith('phone')));
  const temp = await mkdtemp(join(tmpdir(), 'ember-test-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const out = await buildMobile(join(temp, 'www'));
  const files = await readdir(out);
  assert.ok(
    files.includes('phone.mjs') && files.includes('phone.css') && !files.includes('_headers'),
  );
  const page = await readFile(join(out, 'index.html'), 'utf8');
  assert.ok(page.includes(POLICY) && page.includes('viewport-fit=cover'));
  assert.doesNotMatch(POLICY, /https?:|\*|unsafe-eval'(?<!wasm-unsafe-eval')/);
  for (const file of files.filter((f) => /\.(mjs|css|html)$/.test(f)))
    assert.doesNotMatch(
      await readFile(join(out, file), 'utf8'),
      /https?:\/\/(?!www\.w3\.org\/)/i,
      file,
    );
});

test('the Android app asks for no network access and stays out of cloud backups', async () => {
  const manifest = await readFile('mobile/android/app/src/main/AndroidManifest.xml', 'utf8');
  for (const line of manifest.match(/<uses-permission[^>]*>/g))
    assert.match(line, /tools:node="remove"/);
  assert.match(manifest, /android:allowBackup="false"/);
  assert.match(
    await readFile(
      'mobile/android/app/src/main/java/io/github/desimoose/ember/MainActivity.java',
      'utf8',
    ),
    /FLAG_SECURE/,
  );
});

test('a backup made by Ember opens with standard tools and no Ember code', async () => {
  const { openBackup } = await import('../scripts/open-backup.mjs');
  const { seal } = await import('../vault.mjs');
  const budgets = '{"note":"Fictional café ₹ 1,234.50"}';
  const file = await seal(budgets, 'fictional backup phrase');
  assert.equal(openBackup(file, 'fictional backup phrase'), budgets);
  assert.throws(() => openBackup(file, 'fictional backup phrasE'));
  const box = JSON.parse(file);
  const bytes = Buffer.from(box.data, 'base64');
  bytes[3] ^= 1;
  assert.throws(() => openBackup(JSON.stringify({ ...box, data: bytes.toString('base64') }), 'fictional backup phrase'));
});
