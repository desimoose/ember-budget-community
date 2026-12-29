// One release, one version. 2.4.0 shipped a Windows app that called itself 2.3.1 because its
// launcher was missed, so every place that states the version is checked here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VERSION } from '../version.mjs';

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const all = (file, pattern) => [...read(file).matchAll(pattern)].map((match) => match[1]);
const [major, minor, patch] = VERSION.split('.').map(Number);

const places = [
  // The name must change with every release, or installed copies keep old files for offline use.
  ['worker.mjs', /cacheName = 'ember-budget-web-([\d.]+)'/g, [VERSION]],
  ['desktop/Launcher.cs', /Assembly(?:File|Informational)?Version\("([\d.]+)"\)/g, [VERSION + '.0', VERSION + '.0', VERSION]],
  ['desktop/Ember.iss', /^(?:AppVersion|VersionInfoVersion|VersionInfoProductVersion)=([\d.]+)/gm, [VERSION, VERSION + '.0', VERSION]],
  ['mobile/android/app/build.gradle', /versionName "([\d.]+)"/g, [VERSION]],
  ['mobile/android/app/build.gradle', /versionCode (\d+)/g, [String(major * 10000 + minor * 100 + patch)]],
  ['mobile/ios/App/App.xcodeproj/project.pbxproj', /MARKETING_VERSION = ([\d.]+);/g, [VERSION, VERSION]],
];
for (const [file, pattern, expected] of places)
  test(`${file} states version ${expected[0]}`, () => assert.deepEqual(all(file, pattern), expected));

for (const folder of ['', 'mobile/'])
  test(`${folder}package files state the version`, () => {
    const lock = JSON.parse(read(folder + 'package-lock.json'));
    assert.deepEqual(
      [JSON.parse(read(folder + 'package.json')).version, lock.version, lock.packages[''].version],
      [VERSION, VERSION, VERSION],
    );
  });

test('the newest release note is for this version', () =>
  assert.equal(all('site/releases/index.html', /<h2>([\d.]+) ·/g)[0], VERSION));
