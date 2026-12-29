# Ember for Android and iPhone

Ember's own files inside a small native app, using Capacitor 9.2.0. Phone-only screens are in `mobile/web`. Native code is one plugin per platform: `EmberPlugin.java` and `EmberPlugin.swift`.

App ID: `io.github.desimoose.ember`. It can never change after the first upload, so change it now or not at all.

## What it promises

- No account, no analytics and no sync. The Android app does not hold the internet permission.
- Nothing is entered before a passphrase is set. Everything saved is encrypted.
- Backups are files the person saves where they like. See `docs/BACKUP-FORMAT.md`.

## Build

Needs Node 24. Android also needs JDK 21 and Android SDK 37. iPhone needs a Mac with Xcode 27.

```
npm ci
npm ci --prefix mobile
node scripts/build-mobile.mjs
cd mobile
npx cap sync
```

**Android:** `cd android`, then `./gradlew bundleRelease`. The file for Google Play is `app/build/outputs/bundle/release/app-release.aab`.

**iPhone:** open `ios/App/App.xcodeproj`, choose your team under Signing, then Product → Archive.

Run `node scripts/build-mobile.mjs` and `npx cap sync` again after any change to the web files.

## Sign for Google Play

Make an upload key once and keep it and its password somewhere safe, outside this public repository:

```
keytool -genkeypair -v -keystore ember-upload.jks -alias ember -keyalg RSA -keysize 4096 -validity 10000
```

Then either create `mobile/android/keystore.properties` (ignored by Git) and build again:

```
storeFile=C:/path/to/ember-upload.jks
storePassword=...
keyAlias=ember
keyPassword=...
```

or sign the supplied bundle:

```
jarsigner -keystore ember-upload.jks Ember-<version>-unsigned.aab ember
```

Turn on Play App Signing when asked, so Google can replace a lost upload key.

## New version

Raise `versionCode` and `versionName` in `android/app/build.gradle`, and `MARKETING_VERSION` and `CURRENT_PROJECT_VERSION` in the Xcode project.

## Test

`npm test` covers the shared rules. With an emulator running and a debug build installed by `scripts/android-build.sh`:

| Command | Covers |
|---|---|
| `node scripts/android-proof.mjs` | First run, budget, force stop, every screen |
| `node scripts/android-safety-proof.mjs files` | Backup and restore through Android's picker |
| `node scripts/android-safety-proof.mjs recovery` | Lost and damaged storage, starting over |
| `node scripts/android-safety-proof.mjs damage` | A damaged safety copy |
| `node scripts/android-lock-proof.mjs` | Fingerprint, Back, passphrase change. Enrol a fingerprint first |
| `node scripts/android-release-proof.mjs <signed.apk>` | The finished release build, by touch |

These clear Ember's data, so they refuse to run on a real phone. `.github/workflows/mobile.yml` builds both apps and runs a self-test in the iPhone simulator. It signs and publishes nothing.
