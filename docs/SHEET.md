# Monthly budget sheet

Open Budget and select a month. Use **Copy a monthly plan** to pick a saved month as a template. Review the proposed changes and confirm. By default this fills empty plans and due days. Edit the copied plans directly. Actuals stay in their original month.

- Enter amounts in Planned or Actual. Try `=100 + 25 * 2` or `50 / 3`. Multiplication and division come first. The result rounds once to the nearest cent, with half cents rounded up. Ember stores the result. Formulas cannot reference cells or use parentheses. Actual includes recorded transactions.
- Choose **% of income** from a spending line's Amount menu to calculate its plan from planned income. Check which open months will change before applying.
- A spending category over plan shows the excess beside its name. Expand **Compare months & export** to see the previous calendar month's actual and the change to this month. A dash means no amount was recorded. Rows match by category ID in the same budget.
- **Carry forward unused amounts** appears when a spending category has a positive remainder and this month's plan accepts a fixed amount. For example, a $100 plan with $75 spent offers a $125 replacement plan. Check the old and new amounts before confirming. This records no income or transaction. Enter zero explicitly for a month with no spending. A blank Actual, net refund, closed destination, or current percentage plan skips the offer.
- **Print month** and **Export Excel XML** include the whole month, even when filtered. Open the downloaded .xml file in desktop Excel as an XML spreadsheet. Amounts are editable numeric values and totals are snapshots. Keep the file private. Use a backup to restore Ember data.

Run `node --test tests/sheet.test.mjs` for calculation checks and `node scripts/sheet-proof.mjs` for browser checks with fictional amounts.
