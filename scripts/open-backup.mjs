// Opens an .ember backup with Node.js alone, following docs/BACKUP-FORMAT.md. Uses no Ember code,
// so a backup stays readable even if Ember disappears.
import { createDecipheriv, pbkdf2Sync } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

export function openBackup(text, passphrase) {
  const { version, salt, iv, data } = JSON.parse(text);
  if (version !== 1) throw Error('Unknown backup version.');
  const box = Buffer.from(data, 'base64');
  const key = pbkdf2Sync(passphrase, Buffer.from(salt, 'base64'), 600000, 32, 'sha256');
  const open = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
  open.setAuthTag(box.subarray(-16));
  return Buffer.concat([open.update(box.subarray(0, -16)), open.final()]).toString('utf8');
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [input, output] = process.argv.slice(2);
  if (!input || !output) {
    console.error('Usage: node scripts/open-backup.mjs <file.ember> <new-file.json>');
    process.exit(1);
  }
  const ask = createInterface({ input: process.stdin, output: process.stdout });
  const passphrase = await ask.question('Passphrase (it will show as you type): ');
  ask.close();
  try {
    // wx: never write over a file that is already there.
    writeFileSync(output, openBackup(readFileSync(input, 'utf8'), passphrase), { flag: 'wx' });
    console.log('Saved ' + output + '. Anyone can read this file, so delete it when you are done.');
  } catch (error) {
    console.error(error.code === 'EEXIST' ? output + ' already exists. Choose another name.' : 'Not opened. Check the passphrase and the file.');
    process.exit(1);
  }
}
