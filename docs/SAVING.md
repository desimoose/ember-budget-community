# Savings and month end

Open **Savings** and choose a card to see its assumptions or try a change. Savings pots use the same entries as the budget. Creating a goal, reviewing a suggestion and printing a report leave the money in your bank untouched.

- **Emergency fund** estimates how many months one pot could cover. Choose the pot that holds your reserve. The estimate divides its balance by this month’s planned bills, living costs and debt, rounded down to a tenth of a month. Blank plans contribute zero, so incomplete plans can overstate cover.
- **Round-up challenge** adds the small amounts needed to round each recorded purchase up to a whole currency unit. A split counts once when every part belongs to bills, living costs or business expenses. Refunds, whole amounts, transfers and manual totals add nothing. Check the suggestion before recording a contribution yourself. It stays visible even after a contribution.
- **52-week challenge** fills in a new pot with a target of 1,378. Save one unit in week one, two in week two and so on. Review the form and create the pot to start. Record deposits individually.
- **Wishlist** lets you test a purchase against an account in Before payday. Use **Save for a wish** to turn a price into a named savings pot. Each jar shows progress through the selected month and the amount to its next quarter milestone.
- **Net worth history** opens Insights. Account balances drive that report. Pots earmark money already in those balances.

## Prepare the next month

Open **More → Reconcile → Month-end plan** before closing. Check outstanding bills, missing amounts and the statement first. Money left is actual income less actual allocations, which can differ from the balance in your account.

Choose **Leave it alone** to prepare the next month without allocating anything. If money remains, carry some or all of it forward. Alternatively, choose a pot or fixed debt line to increase its next planned amount by the same sum. The line must exist next month. The review shows the effect on percentage lines and the resulting planned balance. Cancel to discard the preview.

**Prepare next month** applies the change once and keeps this month open for reconciliation. New months start with scheduled amounts. Existing entries stay in place. Carry-in appears under planned income for that month only. Ember keeps its Actual blank and excludes it from entry categories because the cash was already recorded. Record any real contribution or payment once when it happens. If you later copy the entire plan, review the amount on the destination pot or debt line. A closed month cannot be edited here.

Choose **Print monthly summary / PDF** and select Save as PDF in your browser. The summary includes section totals, money left, closed balances when available and pot progress. Keep the printout or PDF private because it sits outside the encrypted ledger.

## Local verification

Run `node --test tests/saving.test.mjs` and `node scripts/saving-proof.mjs`. The browser check uses fictional data at 390 and 1280 pixels and inspects the print layout without opening a printer.
