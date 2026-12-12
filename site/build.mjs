import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';
const modules = resolve(process.env.EMBER_TOOLS || 'site/node_modules');
const require = createRequire(join(modules, 'esbuild', 'package.json'));
const esbuild = require('esbuild');
const source = '.';
const root = 'output/cloudflare';
await mkdir(root, { recursive: true });
const template = JSON.parse(await readFile(join(source, 'data/seed.json')));
if (
  template.source ||
  template.profiles.some((p) =>
    p.groups.some((g) => g.items.some((i) => i.source || i.actual != null || i.planned != null)),
  )
)
  throw Error('Expected blank public categories.');
const files = JSON.parse(await readFile('assets.json','utf8'));
for (const name of files) {
  const target=join(root,'app',name);
  await mkdir(dirname(target),{recursive:true});
  await copyFile(name,target);
}
await copyFile('site/paper.png',join(root,'paper.png'));
for (const file of ['index.html', 'site.css', 'site.js', '_headers'])
  await copyFile('site/' + file, root + '/' + file);
for (const [src, dest] of [
  ['@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', 'inter.woff2'],
  ['@fontsource/instrument-serif/files/instrument-serif-latin-400-italic.woff2', 'display.woff2'],
  ['@fontsource-variable/inter/LICENSE', 'inter-license.txt'],
  ['@fontsource/instrument-serif/LICENSE', 'display-license.txt'],
  ['three/LICENSE', 'three-license.txt'],
])
  await copyFile(join(modules, src), root + '/' + dest);
await esbuild.build({
  stdin: {
    contents:
      'export {WebGLRenderer,Scene,OrthographicCamera,Group,DirectionalLight,HemisphereLight,MeshStandardMaterial,DoubleSide,BufferGeometry,Float32BufferAttribute,Mesh} from "three";',
    resolveDir: modules,
  },
  format: 'esm',
  bundle: true,
  minify: true,
  outfile: root + '/three.js',
});

// Only include an explicitly requested, verified Windows release.
if (process.env.EMBER_WINDOWS_SHA256) {
  const { createHash } = await import('node:crypto');
  const installer = await readFile('output/EmberBudgetSetup.exe');
  if (createHash('sha256').update(installer).digest('hex') !== process.env.EMBER_WINDOWS_SHA256.toLowerCase())
    throw Error('Installer hash mismatch');
  await writeFile(join(root, 'EmberBudgetSetup.exe'), installer);
}
