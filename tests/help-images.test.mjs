import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, rm, copyFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { checkHelpImages, REVIEWED_STATIC } from '../site/help-images.mjs';

const sha = (text) => createHash('sha256').update(text).digest('hex');

async function build(t) {
  const dir = await mkdtemp(join(tmpdir(), 'ember-help-'));
  t.after(() => rm(dir, { recursive: true }));
  const help = join(dir, 'help');
  await mkdir(help);
  await mkdir(join(dir, 'data'));
  const seed = '{"public":true}';
  await writeFile(join(dir, 'data/seed.json'), seed);
  const images = {};
  for (const name of ['overview.png', 'adjustments.png', 'grocery.png', 'backup.png']) {
    await writeFile(join(help, name), name);
    images[name] = sha(name);
  }
  for (const name of Object.keys(REVIEWED_STATIC))
    await copyFile(new URL('../help/' + name, import.meta.url), join(help, name));
  const record = (entries) =>
    writeFile(join(help, 'captured.json'), JSON.stringify({ seed: sha(seed), images: entries }));
  await record(images);
  return { dir, help, images, record };
}

test('captured and reviewed images pass only with the matching seed and record', async (t) => {
  const { dir, help } = await build(t);
  await checkHelpImages(dir);
  await writeFile(join(dir, 'data/seed.json'), '{"private":true}');
  await assert.rejects(checkHelpImages(dir), /another seed/);
  await rm(join(help, 'captured.json'));
  await assert.rejects(checkHelpImages(dir), /not captured/);
});

test('a legacy directory listing cannot approve stale or replaced images', async (t) => {
  const { dir, help, images, record } = await build(t);
  await writeFile(join(help, 'old.png'), 'stale');
  await assert.rejects(checkHelpImages(dir), /old\.png/);
  await record([...Object.keys(images), ...Object.keys(REVIEWED_STATIC), 'old.png']);
  await assert.rejects(checkHelpImages(dir), /capture/i);
  await record({ ...images, 'old.png': sha('stale') });
  await assert.rejects(checkHelpImages(dir), /capture/i);
});

test('a capture cannot override a reviewed static image', async (t) => {
  const { dir, help, images, record } = await build(t);
  await writeFile(join(help, 'quick.png'), 'replacement');
  await assert.rejects(checkHelpImages(dir), /quick\.png/);
  await record({ ...images, 'quick.png': sha('replacement') });
  await assert.rejects(checkHelpImages(dir), /capture/i);
});

test('a missing or changed generated screenshot fails even with the right name', async (t) => {
  const { dir, help } = await build(t);
  await writeFile(join(help, 'overview.png'), 'replacement');
  await assert.rejects(checkHelpImages(dir), /overview\.png/);
  await rm(join(help, 'overview.png'));
  await assert.rejects(checkHelpImages(dir), /overview\.png/);
});
