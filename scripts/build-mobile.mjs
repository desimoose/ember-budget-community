// Builds the files that go inside the phone app: the same app files as the website, plus the
// phone-only screens and a content policy that allows no network address at all.
import { buildLedger } from './build-ledger.mjs';
import { cp, copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
export const POLICY =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'";
// A changed source line must stop the build, never silently ship the browser wording.
function swap(text, from, to, label) {
  if (text.split(from).length !== 2) throw Error('Expected exactly one ' + label);
  return text.replace(from, () => to);
}
export async function buildMobile(target = join(root, 'mobile/www')) {
  const temp = await mkdtemp(join(tmpdir(), 'ember-mobile-'));
  try {
    const built = await buildLedger(temp);
    await rm(join(built, '_headers'));
    for (const file of ['phone.mjs', 'phone.css'])
      await copyFile(join(root, 'mobile/web', file), join(built, file));
    let page = await readFile(join(built, 'index.html'), 'utf8');
    page = swap(
      page,
      'content="width=device-width, initial-scale=1"',
      'content="width=device-width, initial-scale=1, viewport-fit=cover"',
      'viewport',
    );
    page = swap(
      page,
      '<meta charset="utf-8">',
      `<meta charset="utf-8">\n  <meta http-equiv="Content-Security-Policy" content="${POLICY}">`,
      'charset',
    );
    // From the first frame, so the phone layout never arrives late.
    page = swap(page, '<html lang="en">', '<html lang="en" class="native" data-theme="system">', 'html tag');
    page = swap(page, '</head>', '<link rel="stylesheet" href="./phone.css">\n</head>', 'head');
    page = swap(page, '  <link rel="manifest" href="./manifest.webmanifest">\n', '', 'manifest');
    await writeFile(join(built, 'index.html'), page);
    const swaps = JSON.parse(await readFile(join(root, 'mobile/web/help.json'), 'utf8'));
    let help = (await readFile(join(built, 'help.mjs'), 'utf8')).replaceAll('"/help/', '"./help/');
    // Each entry replaces the text from its first marker up to and including its second.
    for (const [first, last, text] of swaps) {
      const start = help.indexOf(first);
      const end = help.indexOf(last, start + first.length);
      if (start < 0 || end < 0 || help.indexOf(first, start + 1) >= 0)
        throw Error('Expected exactly one help passage: ' + first.slice(0, 60));
      help = help.slice(0, start) + text + help.slice(end + last.length);
    }
    if (/this browser|site data|pairing code|Safari|web address/i.test(help))
      throw Error('Phone help still mentions the browser version.');
    await writeFile(join(built, 'help.mjs'), help);
    await rm(target, { recursive: true, force: true });
    await cp(built, target, { recursive: true });
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
  return target;
}
if (process.argv[1] === fileURLToPath(import.meta.url))
  console.log('Phone app files:', await buildMobile());
