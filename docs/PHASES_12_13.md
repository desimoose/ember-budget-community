# Ember 2.1.0 · Before payday and weekly review

Close older Ember tabs before switching versions. Keep a backup first. Version 2.1 saves budgets as data version 3. Ember 2.0.0 refuses version 3 with its newer-version message and never saves over it. Ember 2.1 opens 2.0.0 data as it is. The first save in 2.1 rewrites it as version 3 without keeping a separate copy, so download a backup first if you might go back to 2.0.0.

## Try one month

1. Add Chequing with $1,100 and Savings with $450. On the first day of the example month, choose Bills, then Add bill. Give rent a due day of 3 and an amount of $700. Give hydro day 6 and $85. Choose Chequing for both.
2. On Home open Before payday, confirm the starting balance, choose the 10th and keep $200 as a cushion. The low is $315 on the 6th. A $150 preview on the 2nd puts the low at $165. Clear it to return to $315. Savings is separate. The app uses the device's current date, so adjust dates when trying this today.
3. Try an EMI of $180 due on the 8th, from January through June. With the purchase preview cleared, the January low is $135. July has no instalment. Enter a known payment amount from your agreement. This tool does not amortize a loan or make payments.
4. Use the same form for a yearly insurance renewal, quarterly charitable gift or regular family support. Start in the first payment month. Use Manage recurring bills to change the months, amount or account.
5. In Goals & debt, start a holiday pot at $150 with a $600 target. Choose six weekly paydays including the deadline. That works out to $75 per payday. With five left and no new contributions the estimate becomes $90. Preview transfer copies the amount and date to Home. An allocation to a pot does not move money between bank accounts.
6. Review the selected month's unpaid bills, duplicate candidates, missing categories or accounts and backup reminder. Skip and Reviewed affect the current review only. Undo revisits the last choice.

## How the estimate works

- The forecast uses integer cents and a single asset account. It combines the opening balance, dated transactions, refunds and real transfers through today. A manual balance applies only to this preview.
- Future dated entries and scheduled debits through payday count in date order, with debits first. Expected scheduled deposits are opt-in and exclude payday itself. The starting balance can be the lowest point.
- Exact recorded occurrences avoid duplicate scheduling. Ambiguous matches, overdue items and incomplete schedules can make an estimate incomplete. Check the timeline before relying on it. Unentered activity cannot be inferred.
- Review decisions stay in memory. The optional ledger lock also protects migrated legacy import settings. The original keys are cleared after verified persistence. If migration fails, Ember warns and retains the source for a retry.

## Verification

Run npm run check, npm run test:browser and npm run test:lock. The focused scripts are scripts/payday-proof.mjs, scripts/pot-plan-proof.mjs and scripts/weekly-proof.mjs. Browser tests use fictional amounts. Test captures go to output. The three Help examples are reviewed files pinned by SHA-256 in site/help-images.mjs.

The Windows download is unsigned. Check its SHA-256 against the published checksum. The web app and desktop launcher each keep their own local copy. To switch devices, export an encrypted backup, restore it on the destination and compare account balances before retiring the original.
