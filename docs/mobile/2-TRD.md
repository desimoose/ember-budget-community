# Ember for Android and iOS · Technical requirements

> Written before the build. Sync, the share sheet and the Keyboard plugin below were dropped. `6-IMPLEMENTATION-PLAN.md` lists what changed, and `mobile/README.md` describes the app as built.

## Approach

Use Capacitor 9: a small native app that shows Ember's existing files from inside the package. Nothing is loaded from the website except sync requests.

| Option | Result |
|---|---|
| **Capacitor** (chosen) | Keeps the existing app and tests. One codebase for both phones, web and Windows. |
| React Native, Flutter or native rewrite | Rebuilds every screen and leaves a second budget engine to keep in step. |
| Trusted Web Activity | Android only, and it depends on the live site. |
| Home screen install only | Works today. No store listing. |

## What breaks if the files are only wrapped

| Area | Today | Change |
|---|---|---|
| Sync address | `devices.mjs:18` calls `/sync` on its own host | Point to the hosted relay at build time, as `desktop/build.ps1:20` does |
| Sync permission | `functions/sync.js:49` accepts its own origin and the Windows app | Also accept `https://localhost` (Android) and `capacitor://localhost` (iOS). Needs a production deploy |
| Exports | Seven places start a download from a link: `activity.mjs:378`, `calendar.mjs:300`, `features.mjs:528` and `:595`, `io.mjs:14`, `lock-ui.mjs:81`, `sheet.mjs:241` | One shared `saveFile()`: download on the web, share sheet on phones |
| File pickers | `features.mjs:578` and `:622` and `everyday.mjs:454` use browser file pickers when they exist, which can differ by phone | Turn all three off inside the app. Use `saveFile()` and the normal file input. Folder backup is hidden |
| Printing | `saving.mjs:219` and `sheet.mjs:164` call `window.print()` | Hide on phones in the first release |
| Install prompts | `install.mjs` tells phone users to add Ember to the home screen; Settings has an Install card (`features.mjs:227`) | Hide both inside the app |
| Offline worker | `app.mjs:22` registers `worker.mjs` | Skip inside the app. Files are already local, and a cache could serve old ones after an update |
| Notch | `index.html:5` has no `viewport-fit=cover`, so the existing `env(safe-area-inset-*)` rules get zero | Add it, and add top padding to the top bar |
| Security headers | The content security policy comes from the host | Put it in the built `index.html`. Use `connect-src 'self'` plus the relay, because `app.mjs:713` fetches its own data files, and keep `'wasm-unsafe-eval'` for the lock. Test it on the oldest supported Android web view, where Capacitor may inject an inline script |

## Unknowns to settle first

1. **iOS secure context.** Turning on the lock and unlocking need `navigator.locks` (`lock-ui.mjs:37`). Encrypted backups and sync need `crypto.subtle`. All must work at `capacitor://localhost`, because Capacitor does not allow `https` there. Missing locks could be worked around, since one web view has no second tab. Missing `crypto.subtle` would need native encryption, so the iPhone plan would have to be reconsidered.
2. **Unlock time.** Argon2id uses 64 MiB and three passes. Measure it on a real mid-range phone.
3. **File picking.** Android may grey out `.ember` and `.ledger` files because it has no type for them.
4. **App switcher.** `ledger-hidden` is set when the page is hidden. The system snapshot may be taken before that.
5. **Late writes.** The web view may write localStorage to disk after a delay. Save, then force stop at once, and see what survives.
6. **iCloud.** Find out whether app data, including an unlocked ledger, enters an iCloud backup.

## Versions

Confirmed from vendor pages on 28 December 2026 unless marked.

| Item | Needed | This PC |
|---|---|---|
| Node | 24 or newer | 24.18.0 |
| Java | 21 assumed. The upgrade guide does not state it | 21.0.13 |
| Android SDK | 37 to compile, 26 minimum device (Android 8) | Platforms 34, 36 and 36.1. Platform 37 must be downloaded |
| Android Studio | 2026.1.4. Command line builds may not need it | 2026.1.1 |
| Xcode | 27 or newer | Not possible on Windows |
| iPhone | iOS 16 or newer | n/a |
| Google Play target | API 36 or newer | Capacitor targets 37 |

## Building for iOS without a Mac

Use a GitHub Actions macOS runner. The simulator build needs no Apple account. Phone and TestFlight builds need a paid Apple Developer membership and signing secrets, which the owner adds in GitHub. Use the `xcode-27` runner: `macos-latest` stops at Xcode 26. A borrowed or rented Mac is the fallback.

## Build

- New `mobile/` folder with its own `package.json`, `android/` and `ios/`. The root app gains no runtime dependency.
- `scripts/build-mobile.mjs` starts from `scripts/build-ledger.mjs`, swaps the sync address, adds the policy and writes `mobile/www`, which is not committed. The build fails if the text it replaces is missing.
- Existing modules ask one new file, `platform.mjs`, whether they are in the app. It answers from the Capacitor bridge, not the user agent.
- Every new module goes in `assets.json`. The website, offline cache, local server and Windows app ship only listed files, so a missing entry would stop them loading. A test checks that every import is listed.
- Plugins: App, Filesystem, Share and Keyboard. Biometric and Local Notifications arrive in Phase 4. Each version is pinned.
- Small native code: a cover shown when the iPhone app becomes inactive, and Android's `FLAG_SECURE` while a protected ledger is open.

## Security

- Turn off Android cloud backup and device transfer for app data. Otherwise a readable ledger could be copied to a Google account.
- Settle iCloud backup before any TestFlight build, then describe it in the privacy page.
- Exports wait in the app's private cache so the receiving app can finish reading them. See `5-DATA-SCHEMA.md`.
- Allowing the app origins does not authenticate anyone. The relay still relies on the 256-bit access token.
- No signing key, keystore or password goes in this public repository.
