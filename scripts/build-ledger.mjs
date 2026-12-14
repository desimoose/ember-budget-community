import { checkHelpImages } from '../site/help-images.mjs';
import { mkdir, mkdtemp, readFile, copyFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
export async function buildLedger(parent = join(root, 'output')) {
  const read = async (name) => JSON.parse(await readFile(join(root, name), 'utf8'));
  const seed = await read('data/seed.json');
  if (
    (await read('package.json')).name !== 'ember-budget-community' ||
    seed.source ||
    seed.profiles.some((p) =>
      p.groups.some((g) => g.items.some((i) => i.source || i.actual != null || i.planned != null)),
    )
  )
    throw Error('Build only from a clean Community checkout with blank amounts.');
  await checkHelpImages(root);
  const files = await read('assets.json');
  await mkdir(parent, { recursive: true });
  const target = await mkdtemp(join(parent, 'ledger-'));
  for (const file of files) {
    if (
      !/^(?:(?:help|data|data\/templates|vendor)\/)?[\w-]+\.(?:png|html|css|json|mjs|woff2|webmanifest|txt)$/.test(
        file,
      )
    )
      throw Error('Unexpected app file: ' + file);
    const dest = join(target, file);
    await mkdir(dirname(dest), { recursive: true });
    await copyFile(join(root, file), dest);
  }
  await copyFile(join(root, 'LICENSE'), join(target, 'LICENSE.txt'));
  const headers = await readFile(join(root, 'site/_headers'), 'utf8');
  await writeFile(join(target, '_headers'), headers.replace('/app/worker.mjs', '/worker.mjs'));
  return target;
}
if (process.argv[1] === fileURLToPath(import.meta.url))
  console.log('Serve only this folder over HTTPS:', await buildLedger());
