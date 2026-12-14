import { createHash } from 'node:crypto';
import { checkHelpImages } from './help-images.mjs';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';
const modules = resolve(process.env.EMBER_TOOLS || 'site/node_modules');
const require = createRequire(join(modules, 'esbuild', 'package.json'));
const esbuild = require('esbuild');
const source = '.';
const release = process.env.EMBER_RELEASE;
if (release && !/^release-[a-z0-9-]+$/.test(release)) throw Error('Invalid release folder');
const root = release ? join('output', release, 'pages') : 'output/cloudflare';
if (release) await mkdir(root);
await mkdir(root, { recursive: true });
const template = JSON.parse(await readFile(join(source, 'data/seed.json')));
if (
  template.source ||
  template.profiles.some((p) =>
    p.groups.some((g) => g.items.some((i) => i.source || i.actual != null || i.planned != null)),
  )
)
  throw Error('Expected blank public categories.');
await checkHelpImages(source);
const files = JSON.parse(await readFile('assets.json', 'utf8'));
for (const name of files) {
  const target = join(root, 'app', name);
  await mkdir(dirname(target), { recursive: true });
  if (name === 'help.mjs') {
    const sourceText = await readFile(name, 'utf8');
    await writeFile(target, sourceText.replaceAll('"/help/', '"./help/'));
  } else await copyFile(name, target);
}
await copyFile('help/captured.json', join(root, 'app/help/captured.json'));
await checkHelpImages(join(root, 'app'));
// The hosted app lives below /app/. Every Help image and enlargement must stay in that scope.
const hostedHelp = await readFile(join(root, 'app/help.mjs'), 'utf8');
if (/(?:src|href)=["']\/help\//.test(hostedHelp))
  throw Error('Help screenshots point outside the app.');
// Change the worker when hosted Help changes so existing installs refresh their cached manual.
const digest = createHash('sha256').update(hostedHelp).digest('hex');
const worker = await readFile('worker.mjs', 'utf8');
await writeFile(join(root, 'app/worker.mjs'), worker + '\n// Hosted Help ' + digest + '\n');
await copyFile('site/community-license.txt', join(root, 'LICENSE.txt'));
await copyFile('site/paper.png', join(root, 'paper.png'));
await copyFile('site/app-preview.png', join(root, 'app-preview.png'));
for (const file of ['index.html', 'site.css', 'site.js', 'page.css', '_headers'])
  await copyFile('site/' + file, root + '/' + file);
for (const page of ['privacy', 'roadmap', 'releases']) {
  await mkdir(join(root, page), { recursive: true });
  let html = await readFile(`site/${page}/index.html`, 'utf8');
  if (!process.env.EMBER_WINDOWS_SHA256)
    html = html.replace(
      /\s*(?:·\s*)?<a[^>]+href="\/(?:EmberBudgetSetup\.exe|SHA256SUMS\.txt)"[^>]*>[^<]*<\/a>/g,
      '',
    );
  await writeFile(join(root, page, 'index.html'), html);
}
if (!process.env.EMBER_WINDOWS_SHA256) {
  await rm(join(root, 'EmberBudgetSetup.exe'), { force: true });
  const home = await readFile(join(root, 'index.html'), 'utf8');
  await writeFile(
    join(root, 'index.html'),
    home.replace(/\s*<a class="windows"[^>]*>[^<]*<\/a>/g, ''),
  );
}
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

// Publish a Windows installer only when the release job explicitly pins its digest.
if (process.env.EMBER_WINDOWS_SHA256) {
  const installer = await readFile(
    release
      ? join('output', release, 'output', 'EmberBudgetSetup.exe')
      : 'output/EmberBudgetSetup.exe',
  );
  const expected = process.env.EMBER_WINDOWS_SHA256.toLowerCase();
  if (createHash('sha256').update(installer).digest('hex') !== expected)
    throw Error('Installer hash mismatch');
  await writeFile(join(root, 'EmberBudgetSetup.exe'), installer);
  await writeFile(join(root, 'SHA256SUMS.txt'), expected + '  EmberBudgetSetup.exe\n');
}
