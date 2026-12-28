# Ember for Android and iOS · Implementation plan

## Where it stands

| Phase | State on 28 December 2026 |
|---|---|
| 0 and 1, Android | Built and tested on an emulator with Android 17, including the shrunk release build. Not tried on a physical phone |
| 2, sync | Dropped, see below |
| 3, iPhone | Compiles with Xcode 27.1 and passes nine self-tests in the iPhone 17 simulator. Not tried on a physical iPhone |
| 4, phone features | Biometric unlock built on both. Bill reminders not built |
| 5, stores | Listing, privacy text and signing steps ready. Nothing submitted |

What changed while building, and why:

- **No sync.** The brief became "fully private on device". Without the internet permission the app cannot send a budget anywhere, which anyone can check. It also avoids a production server change.
- **Passphrase before the first budget.** Everything saved is then encrypted, and the safety copy never holds readable text.
- **The phone's save screen instead of the share sheet.** It reports whether the file was written, and Ember can read it back.
- **The safety copy is needed in daily use.** Android dropped the last save in 3 of 3 tests when the app was closed at once. The copy brought it back each time.
- **No new version number.** The website and Windows app were not released.

The phases below are the original plan.

Android comes first because it can be built and run on this PC. Each phase ends with something to try and a decision to continue.

## Phase 0 · Prove it can work

- Download Android platform 37 and add Capacitor in `mobile/`.
- Run the unchanged app in the Android emulator and an iOS simulator on a GitHub macOS runner.
- Repeat on one physical Android phone, with fictional data.
- Record: secure context, `navigator.locks`, IndexedDB, an `.ember` save and load, unlock time on the phone, file picking, the app switcher picture, and what survives a save followed at once by a force stop.

**Continue if** a locked ledger saves, survives a restart and unlocks on both. If iOS fails, ship Android and revisit iOS.

## Phase 1 · Android app

- Add `platform.mjs`, `scripts/build-mobile.mjs`, `saveFile()`, Back handling, safe areas, the privacy cover and the safety copy.
- List new modules in `assets.json`, with the import test.
- Hide install, print and offline-worker features inside the app.
- Turn off Android cloud backup. Make the icon and launch screen.

**Check:** install a clean build. Create a budget, lock it, force stop, reopen, export, clear app data, restore and compare totals. Test every row of the safety copy table, including a kill halfway through turning on the lock. Watch each one fail first. Also try a wrong passphrase, a wrong file, a cancelled share, airplane mode and full storage.

## Phase 2 · Sync

- Set up what is missing for testing: a staging database (`wrangler.jsonc` gives preview none), a relay address that both the phone and Windows builds can change, and app origins in `server.mjs`.
- Accept the two app origins in `functions/sync.js`, with tests that other origins still get 403.
- Pair phone and PC against staging. A local relay needs HTTPS, because the Android app may block plain HTTP.

**Needs your yes:** creating the staging database, and the production deploy.

**Check:** both directions, both edited offline, passphrase change, disconnect and delete.

## Phase 3 · iPhone app

- Run the Phase 1 and 2 checks in the simulator.
- Settle iCloud backup first.
- Sign a TestFlight build and repeat them on a physical iPhone.

**Needs you:** Apple Developer membership, signing secrets and an iPhone.

## Phase 4 · Phone features

- Biometric unlock and bill reminders, on both platforms. Security review by a fresh reviewer.

## Phase 5 · Stores

- Update the privacy page and link it inside the app. Fill in both stores' privacy forms and Google's financial features form.
- Prepare listings and screenshots. Submit.

**Needs your yes:** each submission and release.

## Existing apps stay safe

Every phase runs `npm test`, `test:browser`, `test:layout`, `test:lock` and `test:sync`. Before any release, run the Windows checks in `desktop/` too. The starting point on 28 December 2026 is 106 of 106 unit tests passing, along with the layout, lock and sync suites and all nine browser scripts. `test:browser` failed once, at its first script, while three other suites ran beside it. All nine scripts then passed when run separately. The cause was not traced, so do not run the suites on top of each other.

## Store rules that affect the schedule

- **Google testing.** A personal account created after 13 November 2023 must run a closed test with at least 12 testers opted in for 14 days in a row before production.
- **Google account type.** Financial products and services need an organization account, which needs a D-U-N-S number. The page lists banking, loans, trading and crypto. It does not say whether a manual budget tracker counts. Ask Google before registering.
- **Apple 3.2.1(viii).** Apps for financial trading, investing or money management should come from the financial institution providing the service. Ember provides none, and the review notes should say so. This is a real review risk.
- **Apple 4.2.** The app must be more than a repackaged website. See Phase 4.

## Decisions needed

| Decision | Recommendation |
|---|---|
| Approach | Capacitor, Android first |
| App ID, permanent once published | `io.github.desimoose.ember` |
| Release route | Direct APK for early testing, then the stores |
| Store name | "Ember Budget", after checking that it is available |
| Android screenshots | Block them only while a protected ledger is open |

## Sources

[Capacitor 9 guide](https://capacitorjs.com/docs/updating/9-0) · [Capacitor settings](https://capacitorjs.com/docs/config) · [Google target API](https://support.google.com/googleplay/android-developer/answer/11926878) · [Google testing rule](https://support.google.com/googleplay/android-developer/answer/14151465) · [Google account types](https://support.google.com/googleplay/android-developer/answer/13634885) · [Google financial features](https://support.google.com/googleplay/android-developer/answer/13849271) · [Apple review guidelines](https://developer.apple.com/app-store/review/guidelines/) · [Apple memberships](https://developer.apple.com/support/compare-memberships/)
