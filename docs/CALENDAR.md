# Bills calendar

Choose Calendar, then select a month. A minus sign counts expenses and a plus sign counts income events. Select a marked day to see names, amounts and paid status. Use Add bill for a new category, or Schedule a bill or income for a category you have already created.

Next 7 days starts today in your local time, even when browsing another month. It skips paid dates. For an unopened future month, the calendar projects categories from the most recent earlier month in that budget. Opening a month gives its own categories priority. Projected items never create a month. A schedule amount takes precedence over the planned amount. A missing amount stays unset.

## Plan a recurring cost

1. Choose the category, due day, amount and first month. A day beyond the end of a month falls on its last day.
2. Choose a repeat pattern or check months yourself. For a subscription, choose monthly. For a loan instalment (EMI), enter the last month too. For insurance or a birthday gift, choose the first month when payment is due, then choose the annual pattern.
3. Review the checked months and select Save schedule. This updates the schedule for the selected category. Use separate categories for separate payments.

Set aside & instalments shows a steady monthly saving suggestion. A $600 annual cost suggests $50 per month. A $100 quarterly cost suggests $33.34 per month, rounded up to a cent. This calculation assumes a full cycle and ignores existing savings. It does not move money. For schedules with a last month, the count includes scheduled dates from the selected month through the last month, excluding dates marked paid. It is a schedule count, not a loan payoff calculation.

## Check dates before sharing

Weekend & holiday preview moves Saturday, Sunday and dates you enter to the previous or next available weekday. The preview resets when the screen reloads. Download adjusted .ics includes the whole selected month with those changes, even if a date moves into another month. Export calendar uses original dates. Neither action changes the budget.

Both files contain all-day events, including paid dates. Names and dates leave the app unencrypted. Amounts are omitted. Keep the file private and check your calendar provider's sync and duplicate handling before importing.

## Verify

Run `node --test tests/calendar.test.mjs` for date and export checks. Run `node scripts/calendar-proof.mjs` for a fictional budget in a temporary browser session. Screenshots are written to the output folder.
