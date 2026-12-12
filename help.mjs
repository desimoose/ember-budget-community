const photo = (name, alt, caption) => `<figure>
<a href="./help/${name}.png" target="_blank" rel="noopener"
   aria-label="Open larger screenshot in a new tab — ${alt}">
<img src="./help/${name}.png" alt="${alt}"></a>
<figcaption>${caption}</figcaption></figure>`;

export const manual = `<article class="manual"
id="help">
<h1>Your first
month</h1>
<p class="intro">Start with what you expect to earn. Give every dollar a job, including the dollars you
want to save. Then compare your plan with what actually
happened.</p>
<section class="first10"><h2>Start here</h2>
<p>On a phone, use Home, Budget and Activity along the bottom. Open More for bills, accounts, Settings and the other tools. Tap the month or year above to change the period. The numbered circle switches budgets.</p>
<p>On a blank budget, enter your monthly income, currency and any housing, groceries or savings amounts you know. Choose Create my budget. You can also try a sample month. Sample edits disappear on reload and never change your own budget.</p>
<details><summary>Record a purchase or transfer</summary>
<p>Tap the plus button, or choose Add transaction on desktop. For groceries, enter 12.50, check the category, account and date, then save. Repeat fills in the previous entry. Check it before saving again. Undo last entry reverses the most recent quick entry while it remains unchanged in this session.</p>
<p>For a transfer, first add two accounts. Choose Transfer and select the source and destination. Check that the combined balance stays the same.</p>
${photo('quick', 'Amount and category in the phone quick entry sheet', 'Review the amount and category before saving.')}</details>
<details><summary>Appearance, backups and moving devices</summary>
<p>In Settings choose Device setting, Light or Dark. Turn on weekly reminders for a prompt when you open Home. Check the downloaded file yourself. The browser can report a download request even if you cancel it.</p>
<p>Changing web addresses also changes where the browser looks for budgets. Save a full JSON backup or encrypted copy at the old address. Back up the receiving device first, restore there, then compare totals before removing the old data. CSV exports cannot restore your budgets.</p>
${photo('recovery', 'Settings with backup reminders and migration help', 'Settings keeps the last export request on this device.')}</details></section><div class="chapters"><a href="#example">Plan January</a><a href="#tracking">Track spending</a><a
href="#backup">Back up</a><a href="#trouble">Get
unstuck</a><a href="#tools">Accounts &amp; receipts</a><a href="#reconcile">Close your month</a><a href="#statements">Import a statement</a></div>
<h2>Is this for
me?</h2>
<p>Ember is a multi-year monthly planner for one person managing a household or freelance income. It works
like a worksheet with a dashboard. You enter totals yourself. Ember does the arithmetic. It has no bank
connection, shared logins or automatic
payments.</p>
<p>Open <b>Overview</b> to see the plan. Pick a <b>Profile</b>, <b>Year</b> and <b>Month</b> at the top. Each
combination has its own numbers and categories. The profiles are separate worksheets, so their balances
never combine. Anyone using this browser profile can see
them.</p>
<p>Choose <b>Budget 1</b> or <b>Budget 3</b> for manual adjustments. Choose <b>Budget 2</b> for four
automatic set-asides. These are the default names. In Settings, rename a budget to something you
recognize. The new name follows it across every saved year and month and into your JSON backup. Each budget
keeps its original calculation
rules.</p>
<section id="example"><h2>January with $5,000 coming
in</h2>
<p>These are fictional Canadian dollar amounts. Reading this guide leaves your budget alone. To follow
along, first check that <b>January 2027</b> in <b>Budget 2</b> is unused, or choose another unused
month in that profile. Back up existing work before
experimenting.</p>
<ol>
<li>Open <b>Budget</b>. Clear the search box and choose <b>All sections</b>. Under Income, find
<b>Gross Income 1</b>. Enter <b>5000</b> in Planned. Leave the field and look for “Saved on this
device.” Enter numbers without a dollar sign or commas, with up to two decimal places. For fifty cents,
type .5 or 0.50. If the number is rejected, the previous amount
returns.</li>
<li>Set <b>Gross Income 2</b> and <b>Gross Income 3</b> to <b>0</b> in Planned. A dash means you
haven’t entered an amount. Zero means you’ve made a
decision.</li>
<li>Choose <b>Adjustments</b> in Section. Ember sets aside $50 for Buffer, $500 for Business expenses,
$1,500 for Tax and $750 for Savings. The four planned amounts change with income. Actual stays
editable.</li>
</ol>
${photo(
  'adjustments',
  'Four automatic adjustments on $5,000 of income, totalling $2,800',
  'These fixed rates belong to Budget 2. The screenshot includes month-end actuals.',
)}
<p>That leaves <b>$2,200</b> to assign. Return to All sections. Find each row below using Search
categories and enter its Planned amount. Leave Actual blank until you have a receipt, payment or
transfer to
record.</p>
<table><caption>January example in
CAD</caption><thead><tr><th>Category</th><th>Planned</th><th>Actual</th></tr></thead><tbody>
<tr><th>Gross Income
1</th><td>5,000</td><td>5,000</td></tr>
<tr><th>Four adjustments
combined</th><td>2,800</td><td>2,800</td></tr>
<tr><th>Mortgage/Rent</th><td>1,200</td><td>1,200</td></tr>
<tr><th>Grocery</th><td>350</td><td>385</td></tr>
<tr><th>Credit card</th><td>150</td><td>150</td></tr>
<tr><th>Software</th><td>30</td><td>30</td></tr>
<tr><th>Transit</th><td>120</td><td>100</td></tr>
<tr><th>Emergency
Fund</th><td>350</td><td>350</td></tr>
</tbody><tfoot><tr><th>Total
assigned</th><td>5,000</td><td>5,015</td></tr><tr><th>Remaining</th><td>0</td><td>−15</td></tr></tfoot></table>
<p>The $2,800 row summarizes the four automatic lines. Don’t enter it again. In this example, the $150
pays older debt, the $30 subscription is separate from the business reserve, and the emergency deposit
is extra savings. Count each dollar only
once.</p>
<p>Clear Search. Choose <b>Show blank lines</b> on Overview to find missing planned amounts. Enter
<b>0</b> in every other unused Planned field. Open <b>Overview</b>. Remaining to assign should be
<b>$0</b> and Filled in should be <b>100%</b>. Progress counts completed lines. A zero balance means
the plan gives all your income a purpose, including
savings.</p>
</section>
<section id="tracking"><h2>Keep a running
total</h2>
<p>When you get paid, enter 5000 in Gross Income 1 under <b>Actual</b>. After a $160 grocery trip,
enter 160 in Grocery. After another $225 trip, replace 160 with <b>385</b>. Each field holds a monthly
total. Entering 225 alone would lose the first
trip.</p>
<p><b>Prefer separate receipts?</b> Start with Grocery Actual blank. In Transactions choose Grocery, enter January 8 and 160, then select Add transaction. Repeat for January 22 and 225. Budget now shows 385. If you already entered 160 manually, add only the second trip. To correct a receipt, choose Edit, correct the entry and select Update. Editing Actual changes the total and cannot reduce it below the sum of receipts.</p>
${photo(
  'grocery',
  'Grocery shows $350 planned, $385 actual and negative $35 variance',
  'Search for Grocery to isolate the row. The section total still includes the other bills.',
)}
<p><b>Variance</b> shows the difference. Grocery is $35 over plan, so its variance is −$35. Transit is
$20 under plan, so it shows +$20. For income, a positive variance means you earned more than
planned.</p>
<p>In <b>Bills</b>, choose <b>+ Add bill</b>. For example, name it Visa, choose Debt, set day 15 and select 3 days before. Enter its planned amount in Budget. For an existing line, use Set reminder or Manage recurring bills. Choose the months due and save. A due day of 31 moves to the last day of shorter months.</p>
<p>From the 12th, Overview shows Visa until you mark it paid. Tap the reminder to open that month's bill. Mark paid only clears the reminder without changing Actual. Undo restores it. Choose Off in Manage recurring bills to stop alerts without removing the deadline.</p>
<p>Reminders run inside Ember for open months in this budget containing the category. Copy your plan to carry custom bills forward. No background notifications are sent. A full backup includes your schedules. Payments recorded through Bills or quick bill entry mark the bill paid when they cover its plan. If you remove that payment or record a refund, check Overview again. Manual paid marks stay until you undo them.</p>
<h3>Close the
month</h3>
<p>Fill Actual using the table. Enter the four set-asides individually as 50, 500, 1500 and 750 if you
made those transfers. Enter 0 for confirmed unused rows. Leave anything still unknown blank. Actual
remaining uses only the entries you’ve recorded and can look too high while costs are
missing.</p>
${photo(
  'overview',
  'Balanced $5,000 plan with 100% progress, $5,015 actually allocated and minus $15 remaining',
  'January ends $15 short. Select any screenshot to enlarge it in a new tab.',
)}
<p>The $35 grocery overrun minus $20 saved on transit leaves a <b>$15 shortfall</b>. Check the entries
against your records. If you actually transferred only $335 to the emergency fund, correct that Actual
amount to bring the remainder to zero. If the $350 transfer happened, keep the shortfall
visible.</p>
<p>After backing up, select <b>February 2027</b>. Start with February’s expected income and re-enter
the amounts you want to repeat. January stays saved. Balances and custom categories don’t roll
forward.</p></section>
<section id="backup"><h2>Lock your ledger</h2><p>On Overview or in Settings choose <b>Set master passphrase</b>. Back up first, close other Ember tabs and use a unique phrase with at least 15 characters. Store the safety pass separately in a password manager or on paper. Enter it again to confirm. Anyone with this pass and the ledger can reset access.</p><p>Choose <b>Lock now</b> before stepping away. Your tab locks after five idle minutes and on reload. To reset a forgotten phrase, choose <b>Use safety pass</b> on the unlock screen and save the new safety pass. Changing your phrase rotates both keys. Neither key restores deleted browser data. If both are lost, use a separate backup in a fresh browser profile.</p><p>Encryption protects stored ledger records and checkpoints. Preferences, downloaded JSON and CSV, older files and records visible in an unlocked session are outside that protection. An encrypted .ember backup has its own passphrase.</p><h2>Save a copy you can
restore</h2>
<p>Ember saves in this browser on this device. Clearing site data, closing a private session or using a
different browser or address can make your budget unavailable. JSON and CSV exports are readable. The optional .ember file is encrypted. Use a locked browser profile on a shared computer.</p><p><b>Try a recovery drill.</b> Save an encrypted copy. In a fresh browser profile, open the same trusted Ember address and load the file in Settings. Check a familiar balance and your next bill before relying on the copy. Keep the original profile until you finish.</p>
${photo(
  'backup',
  'Settings with currency, JSON backup, CSV export and restore controls',
  'Settings also changes the currency label for every profile. It does not convert existing numbers.',
)}
<ol><li>In <b>Settings</b>, select <b>Download JSON backup</b>. Keep the file in a private folder and
add the date to its name. It includes all saved profiles and
months.</li>
<li>For a spreadsheet copy of just this month and profile, choose <b>Export current month as CSV</b>.
CSV cannot be restored.</li>
<li>To move to another browser, open Ember there. Back up any work already there. Choose <b>Restore
from JSON</b>, select your Ember backup and confirm. A successful restore <b>replaces all saved months
and profiles</b>. Verify the month, profile and totals
afterward.</li></ol></section>
<section><h2>Plan next month and track the year</h2>
<p>Switch to February, open Budget and expand Copy a monthly plan. Choose January and confirm. The preview lists the changes. Empty destination plans are filled by default. Select Overwrite to replace existing plans. Blank source amounts never erase a plan. February keeps its own actuals, receipts, extra categories and paid status. Custom lines appear in months you copy them to.</p>
<h3>Gifts, life events and vacations</h3><p>In <b>Goals &amp; debt → Savings pots</b>, choose Vacation. Set a $1,000 target and $100 already set aside. Open Manage pot and add $250. You now have $350, or 35%. Release $50 next month and $300 remains. Record the purchase separately in its spending category. Pot changes already count in Savings, so do not enter the contribution twice. Opening savings do not count as new income. Stop tracking keeps your entries.</p><p>In Goals &amp; debt, choose a savings line, name it Emergency fund, set a goal of 1000 and enter 100 saved before January. With 250 recorded under Actual you’ll see 35% saved. For debt, choose a debt line and enter the starting balance as the target. A 250 principal payment on 1000 leaves 750. Exclude interest and new borrowing from this estimate. Use a separate line per tracker.</p>
<p>Year combines recorded actuals for this profile. Spending includes debt and deductions. Savings is separate. Left subtracts both from income. Missing entries can overstate what’s left.</p></section>
<section><h2>Recover, move or install Ember</h2>
<p>In Settings, Automatic backups lists up to ten automatic saves plus ten named checkpoints on this device. Select a time and choose Restore previous save. All profiles will be replaced. Download a JSON copy first. Clearing site data also removes these backups.</p>
<p>To move privately, enter a passphrase of at least 12 characters and choose Save encrypted copy. Choose a new file in a private shared folder or move the download there. Wait for your storage provider to finish syncing. On the second device, open Settings, enter the same passphrase and choose Load encrypted copy. Confirm replacement and verify totals. Changes never merge. Finish on one device before switching. If Update shared file reports a conflict, save a separate copy and compare before replacing anything. A lost passphrase cannot be reset.</p>
<p>Wait for Offline copy ready in Settings. In Edge or Chrome choose Install app if offered. In Safari on iPhone choose Share, then Add to Home Screen. Open the Ember link in Safari or Chrome and choose Add to Home Screen. Installed apps can have separate storage, so check your numbers before you start.</p></section>
<section id="tools"><h2>Track receipts and accounts</h2><p>In the Transactions and Accounts area you start with a manual Grocery actual of $160. Add a dated purchase of 225. Edit that purchase to 205. Apply a refund of 20, giving 345. Undo that refund and the balance returns to 365. Filters help you see specific accounts or categories. CSV export is available here. Opening balances are set for asset and liability accounts. Only transactions assigned to an account change its displayed balance. Use the transfer form in Accounts to record both sides of a move between your accounts. Insights show an annualized pace projection based on your recorded months. This estimate assumes the same pace continues.</p></section>

<section id="reconcile"><h2>Reconcile and close a month</h2><p>For bills you choose status-only, record payment, or link an existing transaction to the bill. Never create duplicate entries for the same bill. To reconcile the selected budget, take the opening balance, add actual income, subtract allocations, and compare to the ending balance. Closing a month locks all entries until you reopen it. Review missing actuals and any paid bill without a recorded payment. A matching ending balance alone cannot prove every entry is correct.</p></section>

<section id="statements"><h2>Match two account statements</h2>
<p>Try January 2027 in an unused budget. In <b>Accounts</b>, add two asset accounts named Chequing and Savings with opening balances of $1,000 and $200. In <b>Budget</b>, enter $50 in Grocery Actual for a receipt you already recorded.</p>
<ol><li>In Accounts, transfer $300 from Chequing to Savings on January 14. Enter the transfer once.</li><li>Open <b>Import</b>. Choose Chequing and paste this January statement. Review the rows. Choose Grocery for Market and use the existing manual total. The projected Grocery Actual should still be $50. Link the $300 withdrawal to the transfer and confirm.</li></ol>
<pre>Date,Description,Amount
2027-01-08,Market,-50.00
2027-01-14,Transfer,-300.00</pre>
${photo('statement-match', 'A $50 purchase included in the manual total and a $300 transfer withdrawal', 'Check the account, category and projected actual before confirming.')}
<p>Choose Savings and review the second statement. This $50 Market purchase was made on a different account. Add it as a new Grocery purchase. Link the positive $300 to the incoming transfer. Where two genuine purchases resemble each other, choose Keep both. Skip a row after checking that it should be excluded.</p>
<pre>Date,Description,Amount
2027-01-08,Market,-50.00
2027-01-14,Transfer,300.00</pre>
<p>On <b>Reconcile</b>, compare the checked entries with each paper statement. Enter each ending balance and save when the difference is $0. Chequing ends at <b>$650</b> and Savings at <b>$450</b>, totaling <b>$1,100</b>. Grocery Actual is <b>$100</b>. Leave out either purchase and the account difference is $50.</p>
${photo('account-reconciled', 'Chequing and Savings reconciled to $650 and $450', 'Each account statement can be saved independently of the whole budget month.')}
<p><b>Save a copy.</b> Open Settings and select <b>Download JSON backup</b>. Move the downloaded file to a private folder or USB drive. On a phone, use Files. On another device select <b>Restore from JSON</b>, choose that file, review the summary and confirm. Restore replaces every budget on that device. Check the restored accounts for $650 and $450. Monthly CSV export gives you a spreadsheet report. To correct a match, reopen its account statement, review the same CSV, and choose Release decision. The original receipt stays in the budget and can be linked again. Reopen later statements first if you need to correct an earlier month.</p></section>
<section id="trouble"><h2>When something looks
wrong</h2>
<details><summary>Where did my entries go?</summary><p>Check Profile, Month, browser and address. Clear
Search and choose All sections. Turn off the blank-line filter if it is active. On a phone, each line
stacks Planned, Actual and Variance in a single card. If you cleared storage, restore a saved JSON
copy.</p></details>
<details><summary>Why is there a dash or a negative number?</summary><p>Enter planned income to see
Remaining to assign. A negative value means you assigned more than you expect to earn. Reduce a planned
amount or correct missing income. Variance needs both Planned and Actual on the same
line.</p></details>
<details><summary>Why can’t I change a percentage?</summary><p>The four rates in Budget 2 are fixed.
Use Budget 1 or Budget 3 to set your own adjustment amounts. Switching profiles starts a separate
plan.</p></details>

<details><summary>What if a save or restore fails?</summary><p>Stop entering figures. Check browser
storage permissions and available space. Record any unsaved amounts separately. If the saved data is
damaged, download the unvalidated copy from Settings before restoring a known good backup. The
unvalidated file preserves the damaged text for recovery. It may not open as a normal backup. Restore
accepts Ember JSON files up to 16 MB. Keep your original backup if a file is rejected. A CSV or Excel
file won’t
work.</p></details>
<details><summary>How do I launch Ember again?</summary><p>Open the Ember icon on your Home Screen or visit the original link in the same browser. Your budget is stored on this device.</p></details>
</section><a href="#help">Back to the top
↑</a></article>`;
