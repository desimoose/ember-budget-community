import { mkdtemp, lstat, realpath, readdir, unlink, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';

// No caller-supplied deletion paths. Only dispose of a directory created here.
// Refuse links, moved folders and unexpected files instead of following them.
export async function temporaryBuild() {
  const base = await realpath(tmpdir());
  const root = await mkdtemp(join(base, 'ember-proof-'));
  const created = await lstat(root);
  let done = false;
  return {
    root,
    async dispose(allowed) {
      if (done) return;
      const allowedFiles = new Set(allowed);
      const files = [],
        dirs = [];
      async function inspect(path) {
        const stat = await lstat(path);
        if (stat.isSymbolicLink() || (await realpath(path)) !== path)
          throw Error('Unsafe temporary path');
        if (
          path === root &&
          (dirname(root) !== base || created.ino !== stat.ino || created.dev !== stat.dev)
        )
          throw Error('Temporary directory changed');
        if (stat.isDirectory()) {
          for (const name of await readdir(path)) await inspect(join(path, name));
          dirs.push(path);
        } else if (stat.isFile() && allowedFiles.has(path)) files.push(path);
        else throw Error('Unexpected file in test output. Cleanup stopped.');
      }
      await inspect(root);
      for (const file of files) await unlink(file);
      for (const directory of dirs) await rmdir(directory);
      done = true;
    },
  };
}
