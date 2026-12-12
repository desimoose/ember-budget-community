import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
await build({
  stdin: {
    contents:
      "export {xchacha20poly1305} from '@noble/ciphers/chacha.js'; export {argon2id} from 'hash-wasm';",
    resolveDir: process.cwd(),
  },
  format: 'esm',
  platform: 'browser',
  minify: true,
  bundle: true,
  legalComments: 'none',
  outfile: 'vendor/crypto.mjs',
});
const notices = await Promise.all(
  ['@noble/ciphers', 'hash-wasm'].map(
    async (n) => n + '\n' + (await readFile('node_modules/' + n + '/LICENSE', 'utf8')),
  ),
);
await writeFile('vendor/crypto-license.txt', notices.join('\n\n'));
