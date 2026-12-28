# Ember for Android and iOS · Product requirements

Status: built on 28 December 2026 from Ember 2.4.0. Android is tested on an emulator. The iPhone app compiles and passes a short self-test in the iPhone simulator. It has not been tried on a real iPhone. Changes from the first draft are listed in `6-IMPLEMENTATION-PLAN.md`.

## Goal

A person can install Ember from Google Play or the App Store, keep a budget offline, lock it, back it up and link it to their PC. It is the same Ember, built from the same files as the website and the Windows app.

## Why not just use Add to Home Screen?

That already works and stays available. The store apps add three things: people can find them, backups go through the phone's own save screen, and the budget lives in app storage instead of a browser profile that can be cleared with browsing data.

## First release

1. Every current screen works on a phone with no connection.
2. Exports open the phone's own save screen, so a file can go to Drive, iCloud Drive or a folder. This covers JSON, CSV, encrypted `.ember`, calendar, spreadsheet and rescue files.
3. Backups and bank CSV files can be picked from the phone.
4. A passphrase is required before the first budget, and the app switcher does not show balances from a protected ledger.
5. Android Back closes the open sheet, then goes back a screen, then leaves the app.
6. Content clears the notch, status bar, home indicator and keyboard.
7. One encrypted file moves a budget between phones, Windows and the web. The phone app has no sync and no internet permission.
8. A second copy of the ledger is kept in app storage, in case the web view's storage is lost.

## Before the App Store submission

- Fingerprint or face unlock, as an option beside the passphrase.
- Local bill reminders were planned too. They are not built.

Apple's guideline 4.2 rejects apps that are only a repackaged website. Biometric unlock, offline use and system file saving strengthen that case. They do not guarantee approval.

## Not included

Bank connections, accounts, analytics, ads, payments, home screen widgets, tablet-specific layouts, background sync and merging edits line by line.

## Moving an existing budget

The app cannot read a budget kept in Safari, Chrome or a home screen icon. People move it with an encrypted `.ember` file. The first screen must say so, because an empty app can look like lost data.

## Must not break

A person's saved budget. No update, restart, low-storage event or lock change may lose or silently replace it.

## Done means

- The checks in `6-IMPLEMENTATION-PLAN.md` pass on one physical Android phone and one physical iPhone.
- A budget made on the phone matches to the cent after moving to the PC and back.
- The website and Windows app still pass their current tests.
