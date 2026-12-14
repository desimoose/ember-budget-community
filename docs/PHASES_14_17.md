# Ember · friend testing plan

Keep the live 2.1 build available while these changes are evaluated on a separate branch. Work in the open-source Community checkout with fictional data. Preserve offline operation, local storage, encryption, recovery and the user's ability to export a budget.

## Order of work

1. Protect existing ledgers and verify the upgrade path before adding preferences. Keep payroll, account and category data inside the ledger. Verify offline Help in a subdirectory. Keep the version 2.1 fixes for reminders, encrypted recovery of old import settings, generic screenshots and dated bills.
2. Phase 14 · Make the app familiar. Five primary destinations on every screen. Keep the plus action easy to reach. Move account tools, imports, reconciliation, reports, settings and Help into More. Add cross-month search, a privacy screen and optional resume. Keep Repeat, frequent categories and undo. Add favourite categories, notes, section collapse, arrow keys and safe reversal of the last cell edit.
3. Phase 15 · Put deadlines before reports. Show a calendar and seven-day outlook. Cover regular bills, credit payments, subscriptions, donations, family support, annual insurance, gifts and loan instalments. Make payment dates, provisions and remaining instalments clear. Offer calendar export and weekend or holiday adjustments without silently changing a due date.
4. Phase 16 · Make the monthly sheet quicker. Start from the previous plan or a template, compare months, flag unusual costs, carry unused amounts forward, enter arithmetic and percentages, print or export a spreadsheet. Keep user control over overwriting a plan.
5. Phase 17 · Close the month and plan goals. Show what remains and let the user decide whether to carry it, leave it, allocate to a pot or plan a debt payment. Make pots visible, include emergency runway, wishlists, challenges, milestones and round-up suggestions. Link net worth history and offer a monthly PDF through Print.

## Acceptance

- Use a fictional month on a phone and a wide screen. Reach every view, add a purchase, find it, repeat it and undo it. Hide the budget, restore the screen and reopen without losing data.
- Exercise arrow navigation, collapse, edits, notes and quick-entry favourites. Check that two tabs cannot undo over each other's changes. Verify backup and restore.
- Check dates across month ends and leap years. Preview dates before exporting. Calendar files and spreadsheets leave the encrypted app and should be kept private.
- Compare totals in integer cents. Previewing, printing, opening a report or cancelling a change must not post a payment. Closed months stay closed.
- Run the community unit, browser, privacy and lock tests. Verify the static build and Windows package. Do not send test data, enable cloud sync or publish the testing branch automatically.

## Later decisions

Keep an advanced loan calculator and payoff comparisons separate from recording actual instalments. Use the friend's feedback to decide whether to expand household sharing, encrypted sync, bank connections or automated advice. External code signing, independent audits and physical-device testing require separate evidence.

## Trying the preview

Start with a fictional budget. In Home, compare Remaining to assign with Left in spending categories. The first looks at the entire plan. The second subtracts purchases from spending categories only. Expand either card to see the inputs. Choose + to enter a purchase. Use Search to find the payment again.

On Budget, use the star next to a category for its favourite setting and note. Both follow the category across months of the same budget. Removing the last copy of a category removes these details after confirmation. Undo covers the most recent cell edit and clears on restore or a change from another tab. The separate quick-entry Undo checks the original transaction before removing it.

Hide balances is a screen cover. Anyone at the keyboard can dismiss it. Set a passphrase and use Lock now for protection. More can remember your last screen within one tab. A browser session can restore tabs, so turn this off on a shared computer.

Back up before testing the preview. Saving a favourite or note switches the ledger to format 4. Older versions cannot open it. Keep a separate copy of the original backup and use a separate browser profile for testing. A local Windows build can share storage with an installed release. Avoid installing over a working copy during beta testing.

Read [Calendar](CALENDAR.md), [Monthly sheet](SHEET.md) and [Savings and month end](SAVING.md) for details.

## Verification on fictional budgets

All nine browser journeys and the separate lock suite passed. The rescue test recovered the category note after decryption and checked for its absence in plaintext. The Windows preview installer SHA-256 was `887ab904f1e67680334a2cb8783c70bd494110a2cf6fb0b6cbb61396e1fffb45`.

- Run `npm test` for the calculation and storage tests. The preview passed 87 tests, including changed amounts during undo, metadata references, calendar boundaries, carry-in restrictions and export calculations.
- Run `npm run test:browser` for statement reconciliation, payday, pots, weekly review, standalone privacy and the four phase journeys. The Focus journey also tests a second tab saving while balances are hidden. This test failed before the screen cover was moved outside the refreshed content.
- Run `npm run test:lock` for encryption, migration, recovery, bad keys and offline unlock.
- The staged web build passed the statement journey on Pixel 7 and iPhone 13 browser profiles. Chequing ended at $650 and savings at $450. The check included a $50 discrepancy, reimport, offline Help and fresh restore. This does not establish installation on physical phones.
- The Windows launcher and installer compiled. The staged web download matched the installer SHA-256. Installation, upgrade on a real budget, calendar-provider import, native Excel opening and a physical print remain unverified.
