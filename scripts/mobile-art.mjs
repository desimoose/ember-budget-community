// Draws every icon and launch image from one mark, so no size is an enlargement of another.
import { chromium } from 'playwright';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
const EMBER = '#ff5900';
const PAPER = '#ffffff';
const NIGHT = '#191c21';
// The same three slanted bars as .ember-mark, in a 100 unit square before the slant.
const slant = Math.tan((22 * Math.PI) / 180);
const bars = [
  [0, 26],
  [37, 63],
  [74, 100],
];
const path = (size, height) => {
  const k = height / 100;
  const at = (x, y) =>
    [size / 2 + (x - 50 + (50 - y) * slant) * k, size / 2 + (y - 50) * k]
      .map((n) => +n.toFixed(2))
      .join(',');
  return bars.map(([a, b]) => `M${at(0, a)}L${at(100, a)}L${at(100, b)}L${at(0, b)}Z`).join('');
};
const svg = (size, height, background, color = EMBER) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">${background ? `<rect width="100%" height="100%" fill="${background}"/>` : ''}<path d="${path(size, height)}" fill="${color}" stroke="${color}" stroke-width="${height * 0.02}" stroke-linejoin="round"/></svg>`;
const browser = await chromium.launch(process.env.CI ? {} : { channel: 'msedge' });
const page = await browser.newPage();
async function png(file, size, height, background, round = false) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<style>*{margin:0}svg{display:block;${round ? 'border-radius:50%' : ''}}</style>${svg(size, height, background)}`,
  );
  await page.screenshot({ path: file, omitBackground: true });
}
const res = 'mobile/android/app/src/main/res/';
const vector = (height, color) => `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path android:fillColor="${color}" android:pathData="${path(108, height)}" />
</vector>
`;
for (const dir of await readdir(res))
  if (/^drawable-(land|port)|^drawable-v24$/.test(dir)) await rm(res + dir, { recursive: true });
await rm(res + 'drawable/splash.png', { force: true });
await rm(res + 'values/ic_launcher_background.xml', { force: true });
await writeFile(res + 'drawable/ic_launcher_foreground.xml', vector(38, EMBER));
await writeFile(res + 'drawable/ic_launcher_mono.xml', vector(38, '#000000'));
await writeFile(res + 'drawable/ic_splash.xml', vector(34, EMBER));
await writeFile(
  res + 'drawable/ic_launcher_background.xml',
  `<?xml version="1.0" encoding="utf-8"?>\n<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">\n    <solid android:color="${PAPER}" />\n</shape>\n`,
);
const adaptive = `<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n    <background android:drawable="@drawable/ic_launcher_background" />\n    <foreground android:drawable="@drawable/ic_launcher_foreground" />\n    <monochrome android:drawable="@drawable/ic_launcher_mono" />\n</adaptive-icon>\n`;
for (const name of ['ic_launcher', 'ic_launcher_round'])
  await writeFile(`${res}mipmap-anydpi-v26/${name}.xml`, adaptive);
for (const [density, size] of [
  ['mdpi', 48],
  ['hdpi', 72],
  ['xhdpi', 96],
  ['xxhdpi', 144],
  ['xxxhdpi', 192],
]) {
  await rm(`${res}mipmap-${density}/ic_launcher_foreground.png`, { force: true });
  await png(`${res}mipmap-${density}/ic_launcher.png`, size, size * 0.5, PAPER);
  await png(`${res}mipmap-${density}/ic_launcher_round.png`, size, size * 0.46, PAPER, true);
}
const color = (paper) =>
  `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="paper">${paper}</color>\n</resources>\n`;
await mkdir(res + 'values-night', { recursive: true });
await writeFile(res + 'values/colors.xml', color(PAPER));
await writeFile(res + 'values-night/colors.xml', color(NIGHT));
// The web view answers prefers-color-scheme from isLightTheme, so each mode states it outright.
const styles = (parent, light) => `<?xml version="1.0" encoding="utf-8"?>
<resources xmlns:tools="http://schemas.android.com/tools">
    <style name="AppTheme" parent="${parent}">
        <item name="android:windowBackground">@color/paper</item>
        <item name="isLightTheme">${light}</item>
        <item name="android:isLightTheme" tools:targetApi="29">${light}</item>
    </style>
    <style name="AppTheme.NoActionBar" parent="AppTheme" />
    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="windowSplashScreenBackground">@color/paper</item>
        <item name="windowSplashScreenAnimatedIcon">@drawable/ic_splash</item>
        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>
    </style>
</resources>
`;
await writeFile(res + 'values/styles.xml', styles('Theme.AppCompat.Light.NoActionBar', true));
await writeFile(res + 'values-night/styles.xml', styles('Theme.AppCompat.NoActionBar', false));
const ios = 'mobile/ios/App/App/Assets.xcassets/';
await png(ios + 'AppIcon.appiconset/AppIcon-512@2x.png', 1024, 520, PAPER);
for (const name of ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png'])
  await png(ios + 'Splash.imageset/' + name, 2732, 260);
await mkdir('mobile/store', { recursive: true });
await png('mobile/store/play-icon-512.png', 512, 260, PAPER);
await browser.close();
console.log('Icons and launch images drawn');
