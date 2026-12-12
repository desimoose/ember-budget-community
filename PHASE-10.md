# Phase 10 · Everyday budgeting

[Open the app](https://ember-budget.pages.dev/app/) · [Try the sample month](https://ember-budget.pages.dev/app/?demo=1) · [User guide](https://ember-budget.pages.dev/app/#help)

## First visit

Open the regular app to start a budget. On iPhone, choose Share in Safari and Add to Home Screen. On Android, open Chrome's menu and choose Add to Home screen or Install. Launch from the new icon before you enter real records. Windows users can use the web app or the unsigned installer. Stick to one browser profile and address for routine use.

The community edition starts in the current local month. Choose a month, currency and monthly income, then estimate housing, groceries and savings. Skip unknown amounts. Later, enter them under Budget. Returning budgets keep their saved month. The sample month uses fictional records in memory. Reloading the sample resets it. Exit demo returns to your own records.

## Daily use

On phones and tablets up to 900 pixels wide, choose Home, Budget or Activity from the bottom bar. More opens the remaining tools. On larger screens use the sidebar. To record a purchase, tap the plus button or choose Add transaction on Home. Enter an amount, check the category, select the account if applicable and save. Repeat pre-fills the previous matching transaction. Undo works while the latest quick entry is unchanged in the same session, profile and month.

Remaining to assign is planned income minus all allocations. Left in spending categories uses bills, living and business plans minus actual costs in those groups. Unplanned spending reduces that figure. Refunds increase it. Account balances use signed opening amounts, assigned transactions and transfers. Manually entering a category total does not change an account balance.

## Backup and migration

In Settings, choose a theme and optionally ask for a weekly reminder on Home. Download JSON backup saves all budgets as a plain file. For a protected copy use Save encrypted copy and keep the passphrase separately. Check the file in Downloads before moving on. An export request timestamp cannot prove the browser finished writing a file.

Before changing domains, devices, Windows installations or browsers, export on the old address. Back up any existing data at the destination too. Choose Restore a backup in the new app or open Settings. Check the preview and confirm replacement. Verify the month, account balances and recent entries after reloading. Keep the old copy until verified. There is no automatic synchronization.

## Release checks

- Run the unit suite with `npm test`. The browser journeys use Node 24, Playwright, Edge and WebKit.
- Set EMBER_SITE_URL to the site root and EMBER_PROOF_URL to the app URL, both with a trailing slash. Run `node site/proof.mjs`, `node site/everyday-proof.mjs`, `node site/motion-proof.mjs` and `node scripts/statement-journey.mjs`. Set EMBER_DEVICE to android or iphone to repeat the statement workflow under emulation.
- Run `node site/migration-proof.mjs` with two distinct test origins via EMBER_PROOF_URL and EMBER_TARGET_URL. Only fictional data belongs in the checks.
- A $25 payment on an $85 bill must leave $60 outstanding. A $12.50 purchase against $400 must leave $387.50. The statement journey must reconcile $650 and $450 and restore $1,100 combined while spending remains $100.
- For a Windows release, build and verify the installer before setting EMBER_WINDOWS_SHA256 to its SHA-256 digest for the public site build. Check that the live download has the same digest. Do not distribute private templates or backups.
- Browser emulation does not validate Home Screen installation, touch comfort or the on-screen keyboard on real phones. Verify these separately.

## December 12, 2026 verification

Cloudflare deployment 2e602772 served the public app from release commit 3f6f3ae. The public installer SHA-256 was F5AAEBAFEBB48E8AFF69C0315AB8BAF2B0157A82E475CF071A68AD5153A79302. Its downloaded bytes matched the installer verified for installation, upgrade, shortcuts, the desktop statement workflow and removal.

The community suite passed 18 tests and the private suite passed 56. The live site passed all twelve views at widths 320, 390, 650, 820, 900, 901 and 1360. Live browser runs passed the statement workflow on desktop, Android emulation and iPhone emulation. Both phone profiles passed the partial bill, expense, repeat, undo, theme, Back and demo isolation checks. Export and restore passed between the production and deployment-specific addresses. The final test runner waits for the app heading after each fresh page load before choosing desktop or phone navigation. Automated timings do not establish real human completion times. Physical phones were unavailable.
