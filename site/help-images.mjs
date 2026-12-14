import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

// Help screenshots ship in the public build. They must be captured from the seed that build
// ships (`help-proof.mjs --capture`, run by `mobile/verify-web.py`), never the owner's workbook.
// The capture writes help/captured.json with the seed's SHA-256 and the images it wrote.
// Images with no generator, checked by hand on 2026-12-13 to show only fictional data. Pinned by
// content: a replacement under the same name is refused until it is reviewed and re-pinned.
export const REVIEWED_STATIC = {
  'assign.png': '78d9ee3cb066fd07d95dd8f08ecd59901c2c991ec471e8c168ea3e913df0b5eb',
  'pot-plan.png': 'ca17eba137783ddc81f3939cd3cd58a03bfde2a51264e085e189b68a0aadec23',
  'weekly.png': '1e96ea0dc31cb8cb437a54d6513b1bbfcc2cb9dcb436314b20c7d450ebcb2b25',
  'payday.png': '3c67e54b542af2e53256f7a1e4eaac5f6110df19e565045393faacebeb91f70a',
  'quick.png': '907b663107f8ab4176af22825fb642c2e3d5e9417774a85c05c11758da7345b1',
  'recovery.png': '98ff2dd4293d14708680adc6d0b2dd9b56f13f2e95279cec3dab47bf4f917625',
  'statement-match.png': 'c5f49e6681cc736dd4783da87cb13dfb7aa7ed782de0172ff3df92e419b11e86',
  'account-reconciled.png': 'bdac39f702b4376d8e1ce15629e04cd536d6309c310212b8c9dcaf0616580b59',
};
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

const generated = ['overview.png', 'adjustments.png', 'grocery.png', 'backup.png'];

export async function checkHelpImages(webRoot) {
  const help = join(webRoot, 'help');
  let manifest;
  try {
    manifest = JSON.parse(await readFile(join(help, 'captured.json'), 'utf8'));
  } catch {
    throw Error('Help images were not captured from this build. Run mobile/verify-web.py first.');
  }
  const seed = await readFile(join(webRoot, 'data/seed.json'));
  if (manifest?.seed !== sha256(seed))
    throw Error('Help images were captured from another seed. Run mobile/verify-web.py again.');
  const { images } = manifest;
  if (
    !images ||
    typeof images !== 'object' ||
    Array.isArray(images) ||
    Object.keys(images).length !== generated.length ||
    !generated.every((name) => Object.hasOwn(images, name))
  )
    throw Error('Invalid Help capture record. Run mobile/verify-web.py again.');

  // Static images always use their reviewed hashes, independent of the capture record.
  const expected = new Map(Object.entries({ ...images, ...REVIEWED_STATIC }));
  const stale = [];
  for (const entry of await readdir(help, { withFileTypes: true })) {
    const { name } = entry;
    if (entry.isFile() && name === 'captured.json') continue;
    if (
      !entry.isFile() ||
      !expected.has(name) ||
      sha256(await readFile(join(help, name))) !== expected.get(name)
    )
      stale.push(name);
    expected.delete(name);
  }
  stale.push(...expected.keys());
  if (stale.length) throw Error(`Help images not captured from this build: ${stale.join(', ')}.`);
}
