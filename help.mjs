const photo = (name, alt, caption) => `<figure>
<a href="/help/${name}.png" target="_blank" rel="noopener"
   aria-label="Open larger screenshot in a new tab — ${alt}">
<img src="/help/${name}.png" alt="${alt}"></a>
<figcaption>${caption}</figcaption></figure>`;

export const manual = `<article class="manual"
id="help">
<h1>Your first
month</h1>
<p class="intro">Start with your expected income. Add your bills and savings, then see how much you have left to spend.</p>
<section class="first10"><h2>Start here</h2>
<p>Use the five tabs at the bottom of your phone or the sidebar on a computer. Choose a month and year at the top. Open <b>More</b> for accounts, imports, reports, reconciliation, Settings and Help. Older pictures show Home as Overview and Activity as Transactions.</p>
<details><summary>Read a card or find a payment</summary>
<p>Tap a card marked + for the calculation and next action. Here, $5,000 of planned income less $160 assigned leaves $4,840 to budget. Your bank balance can be different.</p>
${photo('assign','Expanded Not planned yet card showing $4,840','Tap the minus sign to close the card.')}
<p>Search finds payments and categories across saved months. Hide balances covers the screen. Use Lock now when leaving your device. Under More, you can opt to reopen your last screen in this tab.</p></details>
<details><summary>Make next month quicker</summary>
<p>In Budget, tap a star for a note or favourite shared across months. After saving one, you need Ember 2.2 or later to open your budget. Keep a backup before switching versions.</p>
<p>Choose + for quick entry. Pick a favourite or use Repeat, check the date and amount, then save. Undo last entry removes that transaction. In Budget, use Undo for the last cell edit. Collapse sections with minus. Use ••• beside a category for percentage plans or deletion. Filter lets you find a section or show blank lines. Move between amounts using the up and down arrows.</p>
<p>Use Copy a monthly plan to reuse a saved month. Type =100+25*2 for 150. Open Compare months &amp; export to compare spending, print or save Excel XML. A $100 plan with $75 spent can become a $125 plan next month. Check the replacement before confirming.</p></details>
<details><summary>Check deadlines and decide what to save</summary>
<p>In Calendar, choose a marked date. Next 7 days always starts today. Preview weekend and holiday adjustments before exporting. Import dates only once to avoid duplicates.</p>
<p>In Savings, check milestones, test a wishlist purchase or estimate how long your emergency fund could last. Round-ups are suggestions. Record deposits separately.</p>
<p>Open More → Reconcile → Month-end plan. Leave money alone, carry it forward or plan a pot contribution or debt payment. Review the preview. Carry-in is money already earned. Preparing a plan does not move cash or close the month. Print monthly summary / PDF lets you save a PDF. Keep exports private and use a full backup for recovery.</p></details>
<p>On your first visit, pick a month and currency. Choose a starter or select Blank. Each starter gives you sections and lines with every amount empty. Enter your monthly income and any rent, groceries or savings amounts you know, then choose Create my budget. You can also try a sample month. Sample edits disappear on reload and never change your own budget.</p>
<details><summary>Set up a recurring payment or a loan instalment</summary>
<p>Choose the first payment month, then open <b>Calendar → Add bill</b>. Choose the payment type and enter a name. Enter the due day, payment amount, account and reminder. Repeat monthly, quarterly, twice a year, yearly or just once.</p>
<p>For a loan with six monthly instalments of $180 starting in January, choose EMI, enter 180 and set June as the last payment month. Ember tracks the payments you enter. It does not calculate interest or send payments.</p>
<p>For a yearly insurance renewal, start in its renewal month and choose Yearly. Use Once for a charity donation or Monthly for regular family support. Set reminders to Off if you only want the amount in your forecast. Change dates in <b>Manage recurring bills</b>.</p></details>
<details><summary>Can I cover a purchase before payday?</summary>
<p>Add your chequing account in Accounts. In Calendar, open Manage recurring bills and set an amount, account and due day for each payment. Open <b>Home → Before payday</b>. It starts today, even if you are viewing another month.</p>
<p>Check the starting balance against your bank, enter your next payday and choose how much to keep. Select <b>Check balance</b>. Payments come before deposits on the same day. Only include expected income if you are confident it will arrive before payday. Check for missing bills and pending payments.</p>
<p><b>Example.</b> Imagine you have $1,100 on January 1. Rent of $700 on the 3rd and hydro of $85 on the 6th leave $315 before payday on the 10th. With a $200 cushion, you have $115 above it. Preview a $150 purchase on the 2nd. Your lowest balance would be $165, which is $35 below your cushion. Choose <b>Clear preview</b> to compare. Your entries stay the same.</p>
${photo('payday', 'Balance of $165 on January 6', 'The vertical marks show the $200 cushion.')}
</details>
<details><summary>Save for a holiday, gift or special occasion</summary>
<p>In <b>Savings &amp; debt</b>, create a savings pot. For a $600 holiday, enter $150 already saved. Expand <b>Plan by payday</b>, choose a first payday, how often you get paid and a deadline. With six paydays left you need $75 each time. Miss one and the estimate becomes $90 across five paydays.</p>
${photo('pot-plan', 'Six paydays left to save for a trip', 'Preview transfer checks the effect on your cash balance.')}
<p>A pot sets money aside in your plan. If you move money between bank accounts, record that transfer separately. Check the preview account and dates before using the estimate.</p></details>
<details><summary>Do a weekly review</summary>
<p>Choose the month and open <b>Weekly review</b> on Home. Check bills, possible duplicate purchases, spending without a category or account, and backup reminders. Compare both entries before correcting a possible duplicate.</p>
${photo('weekly', 'Rent due soon in weekly review', 'Check bill opens the bill. Reviewed and Skip leave your records untouched.')}
<p>Choose <b>Undo last step</b> to revisit an item. Review choices reset on reload or when you change budgets or months.</p></details>
<details><summary>Record a purchase or transfer</summary>
<p>Choose <b>+</b> on your phone or <b>+ Add</b> on a computer. For groceries, enter 12.50, check the category, account and date, then save. Repeat fills in the previous entry. Check it before saving again. Undo last entry reverses the most recent quick entry while it remains unchanged in this session.</p>
<p>For a transfer, first add two accounts. Choose Transfer and select the source and destination. Check that the combined balance stays the same.</p>
${photo('quick', 'Amount and category in the phone quick entry sheet', 'Review the amount and category before saving.')}</details>
<details><summary>Device sync between Windows and iPhone</summary>
<p>Start on the device with the budget you want to keep. Save an encrypted backup in <b>More → Settings</b>. On iPhone, first add Ember to your Home Screen from Safari and open the icon. Use the same icon each time.</p>
<ol><li>On each device, set a master passphrase in Settings. Store each safety pass separately. Unlock each device.</li>
<li>On the device with your budget, open <b>More → Settings → Device sync</b>. Choose <b>Create pairing code</b>. This sends one encrypted copy of all your budgets to the sync host. Keep the code private.</li>
<li>On the other device, enter that code within five minutes and tap <b>Connect</b>. Check the summary. Accepting replaces all budgets on that device. Ember saves its previous copy in local recovery history.</li></ol>
<p>Check for <b>Synced</b> before switching devices. Leave Ember open and unlocked while changes travel. After working offline, reopen Ember online. If both devices changed, open Settings and choose which version to keep. Find the other in <b>Recovery copies on this device</b>. Sync does not combine two different edits.</p>
<p><b>Disconnect here</b> stops this device only. To stop a lost device receiving future edits, choose <b>Delete shared copy</b> on a linked device and create a fresh link. Local files stay on each device. Delete the shared copy before removing the last link. A static website without a sync service can still use encrypted backups.</p></details>
<details><summary>Appearance, backups and moving devices</summary>
<p>In Settings choose Device setting, Light or Dark. The weekly backup reminder is on when you start. It prompts you on Home when your last backup is a week old. Check the downloaded file yourself. The browser can report a download request even if you cancel it.</p>
<p>Ember saves locally. For ongoing updates between devices, see Device sync below. To move to a new device, save a backup on the old one and restore it on the new one. See <a href="#backup">Back up</a>.</p>
<p>Changing web addresses also changes where the browser looks for budgets. Save a full JSON backup or encrypted copy at the old address. Back up the receiving device first, restore there, then compare totals before removing the old data. CSV exports cannot restore your budgets.</p>
${photo('recovery', 'Settings with backup reminders and migration help', 'Settings keeps the last export request on this device.')}</details></section><div class="chapters"><a href="#yours">Budgets &amp; sections</a><a href="#example">Plan a month</a><a href="#tracking">Track spending</a><a
href="#backup">Back up</a><a href="#trouble">Get
unstuck</a><a href="#tools">Accounts &amp; net worth</a><a href="#reconcile">Close your month</a><a href="#statements">Import a bank file</a></div>
<h2>Is this for
me?</h2>
<p>Ember is a monthly planner for one person managing a household or freelance income. It works
like a worksheet with a dashboard. You type your plan and record what you spend, or import a file from your bank. Ember does the arithmetic. It has no bank
connection, no account and no automatic
payments.</p>
<p>Open <b>Home</b> to see the plan. Pick a budget, year and month at the top. Each month in each budget
has its own numbers. Budgets are separate, so their balances never combine. Anyone using this browser profile can see your budgets while Ember is unlocked.</p>
<section id="yours"><h2>Make the budget fit you</h2>
<p>You can keep as many budgets as you like. In <b>Settings → Budgets</b>, choose <b>New budget…</b>, give it a name and pick its sections: the standard set, a copy of the current budget or a starter. Rename, Move up and Move down sit on each budget’s row.</p>
<p>On <b>Budget</b>, each section has an options button (⋯) with Rename, Move up, Move down, Add line, Change kind and Delete. <b>Add section</b> sits after the last section. The kind decides how a section counts: Income, Adjustments, Bills, Debt, Business, Living or Savings.</p>
<p>Structure changes reach forward only. Before you save, Ember shows which months they apply to, for example “Applies to March 2027 and later open months. February 2027 keeps its sections.” Earlier and closed months keep the sections they had, so last year’s figures stay as they were.</p>
<p>A section or line that holds entries can’t be deleted. Ember names the months that use it. A budget with amounts, entries or closed months can’t be deleted either. Choose <b>Archive</b> instead. The budget is hidden and its data is kept. Archived budgets are listed in Settings with a Restore button.</p>
<p>When you open an empty month, Ember offers <b>Start from last month</b>, <b>Use a starter template</b> or <b>Start blank</b>.</p></section>
<section id="example"><h2>A month with $5,000 coming
in</h2>
<p>These are fictional Canadian dollar amounts. Your lines will have different names. Use whichever line fits. Reading this guide leaves your budget alone. To follow
along, pick a month you haven’t used yet. Back up existing work before
experimenting.</p>
<ol>
<li>Open <b>Budget</b>. Clear the search box and choose <b>All sections</b>. Under Income, find your pay line. Enter <b>5000</b> in Planned. Leave the field and look for “Saved on this
device.” You can type 5000, 5,000 or $5,000.00. In euros you can type 1.234,56 or 1 234,56. If an amount could mean two things, such as 1,234 in euros, Ember asks you to type it again instead of guessing. If the number is rejected, the previous amount
returns.</li>
<li>Enter <b>0</b> in Planned for any other income line you won’t use this month. A dash means you
haven’t entered an amount. Zero means you’ve made a
decision.</li>
<li>Some costs are easier to plan as a share of income. Next to a line’s Planned amount, change <b>Amount</b> to <b>% of income</b> and enter the rate. In this example a section of set-asides holds four lines at 1%, 10%, 30% and 15%. On $5,000 they come to $50, $500, $1,500 and $750. When income changes, they change with it, rounded to the cent. Actual stays
editable. Any line outside Income can be planned this way.</li>
</ol>
${photo(
  'adjustments',
  'Four lines planned as a percentage of $5,000 income, totalling $2,800',
  'Each percentage line shows its rate. The screenshot includes month-end actuals.',
)}
<p>That leaves <b>$2,200</b> to assign. Return to All sections. Find each line below using Search
categories and enter its Planned amount. Leave Actual blank until you have a receipt, payment or
transfer to
record.</p>
<table><caption>Example month in
CAD</caption><thead><tr><th>Line</th><th>Planned</th><th>Actual</th></tr></thead><tbody>
<tr><th>Pay</th><td>5,000</td><td>5,000</td></tr>
<tr><th>Four percentage set-asides
combined</th><td>2,800</td><td>2,800</td></tr>
<tr><th>Rent</th><td>1,200</td><td>1,200</td></tr>
<tr><th>Groceries</th><td>350</td><td>385</td></tr>
<tr><th>Credit card</th><td>150</td><td>150</td></tr>
<tr><th>Software</th><td>30</td><td>30</td></tr>
<tr><th>Transit</th><td>120</td><td>100</td></tr>
<tr><th>Emergency
fund</th><td>350</td><td>350</td></tr>
</tbody><tfoot><tr><th>Total
assigned</th><td>5,000</td><td>5,015</td></tr><tr><th>Remaining</th><td>0</td><td>−15</td></tr></tfoot></table>
<p>The $2,800 row summarizes the four percentage lines. Don’t enter it again. In this example, the $150
pays older debt, the $30 subscription is separate from the business set-aside, and the emergency deposit
is extra savings. Count each dollar only
once.</p>
<p>Clear Search. On Home, open <b>Month details</b> and choose <b>Show blank lines</b> to find missing planned amounts. Enter
<b>0</b> in every other unused Planned field. Open <b>Home</b>. Not planned yet should be
<b>$0</b> and Plan completion should be <b>100%</b>. Completion counts filled-in lines. A zero balance means
the plan gives all your income a purpose, including
savings.</p>
<p>A line can also be planned as <b>Average of last 3 months</b>. Ember shows the average of its recent actuals before you apply it.</p>
</section>
<section id="tracking"><h2>Keep a running
total</h2>
<p>When you get paid, enter 5000 in your pay line under <b>Actual</b>. After a $160 grocery trip,
enter 160 in your groceries line. After another $225 trip, replace 160 with <b>385</b>. Each field holds a monthly
total. Entering 225 alone would lose the first
trip.</p>
<p><b>Prefer separate receipts?</b> Start with the groceries Actual blank. In Activity choose the groceries line, enter January 8 and 160, then select Add transaction. Repeat for January 22 and 225. Budget now shows 385. If you already entered 160 manually, add only the second trip. To correct a receipt, choose Edit, correct the entry and select Update. Editing Actual changes the total and cannot reduce it below the sum of receipts.</p>
${photo(
  'grocery',
  'A groceries line with $350 planned, $385 actual and negative $35 variance',
  'Search for a line to isolate it. The section total still includes the other lines.',
)}
<p><b>Difference</b> compares the two. Groceries are $35 over plan, so the difference is −$35. Transit is
$20 under plan, so it shows +$20. For income, a positive variance means you earned more than
planned.</p>
<p><b>Typing many entries?</b> On a screen wider than 900 pixels, Activity has an entry row above the list with Date, Payee, Category, Amount, Account and Note. Tab moves to the next field. Enter saves and starts a new row. Esc clears the row. In Date, type t for today, or + and − to move one day. Category filters as you type. On a phone, use the plus button.</p>
<p><b>One receipt, two lines.</b> In Activity, open <b>•••</b> and choose <b>Split</b> on an entry. Give each part a line and an amount, and choose <b>Add part</b> for more. The parts must add up to the total. If they don’t, Ember shows how much is left. A split uses only spending lines or only income lines. It stays one entry for matching and reconciling. Choose <b>Unsplit</b> to undo it.</p>
<p>In <b>Calendar</b>, choose <b>+ Add bill</b>. For example, name it Visa, choose Debt, set day 15 and select 3 days before. Enter its planned amount in Budget. For an existing line, use Set reminder or Manage recurring bills. Choose the months due and save. A due day of 31 moves to the last day of shorter months.</p>
<p>From the 12th, Home shows Visa until you mark it paid. Tap the reminder to open that month’s bill. Mark paid only clears the reminder without changing Actual. Undo restores it. Choose Off in Manage recurring bills to stop alerts without removing the deadline.</p>
<p>A recurring bill can also carry an amount and an account. On the due date, Home shows a <b>Due today</b> card, for example “Hydro · $85.00 · Chequing”. Nothing is recorded until you choose <b>Record</b>, and Undo appears right after. When you open a new month, a blank planned amount on that line takes the bill’s amount. A planned amount you already typed is never replaced.</p>
<p>Reminders run inside Ember for open months in this budget containing the line. Copy your plan to carry custom bills forward. No background notifications are sent. A full backup includes your schedules. Payments recorded through Bills or quick bill entry mark the bill paid when they cover its plan. If you remove that payment or record a refund, check Home again. Manual paid marks stay until you undo them.</p>
<h3>Close the
month</h3>
<p>Fill Actual using the table. Enter the four set-asides individually as 50, 500, 1500 and 750 if you
made those transfers. Enter 0 for confirmed unused lines. Leave anything still unknown blank. Actual
remaining uses only the entries you’ve recorded and can look too high while costs are
missing.</p>
${photo(
  'overview',
  'Balanced $5,000 plan with 100% completion, $5,015 actually allocated and minus $15 remaining',
  'The month ends $15 short. Select any screenshot to enlarge it in a new tab.',
)}
<p>The $35 grocery overrun minus $20 saved on transit leaves a <b>$15 shortfall</b>. Check the entries
against your records. If you actually moved only $335 to the emergency fund, correct that Actual
amount to bring the remainder to zero. If the $350 transfer happened, keep the shortfall
visible.</p></section>
<section id="backup"><h2>Lock your ledger</h2><p>On Home or in Settings choose <b>Add a passphrase</b>. Back up first, close other Ember tabs and use a unique phrase with at least 15 characters. Store the safety pass separately in a password manager or on paper. Enter it again to confirm. Anyone with this pass and the ledger can reset access.</p><p>Choose <b>Lock now</b> before stepping away. Your tab locks after five idle minutes and on reload. To reset a forgotten phrase, choose <b>Use safety pass</b> on the unlock screen and save the new safety pass. Changing your phrase rotates both keys. Neither key restores deleted browser data. If both are lost, use a separate backup in a fresh browser profile.</p><p>Encryption protects stored ledger records and checkpoints. Preferences, downloaded JSON and CSV, older files and records visible in an unlocked session are outside that protection. An encrypted .ember backup has its own passphrase.</p><h2>Save a copy you can
restore</h2>
<p>Ember saves in this browser on this device. When you create your first budget, Ember asks the browser to keep its data. Settings shows whether the browser agreed. Clearing site data, closing a private session or using a
different browser or address can still make your budget unavailable. JSON and CSV exports are readable. The optional .ember file is encrypted. Use a locked browser profile on a shared computer.</p><p><b>Try a recovery drill.</b> Save an encrypted copy. In a fresh browser profile, open the same trusted Ember address and load the file in Settings. Check a familiar balance and your next bill before relying on the copy. Keep the original profile until you finish.</p>
${photo(
  'backup',
  'Settings with currency, JSON backup, CSV export and restore controls',
  'Settings also changes the currency label for every budget. It does not convert existing numbers.',
)}
<ol><li>In <b>Settings</b>, select <b>Download JSON backup</b>. Keep the file in a private folder and
add the date to its name. It includes every budget and
month.</li>
<li>For a spreadsheet copy of just this month and budget, choose <b>Export current month as CSV</b>.
CSV cannot be restored.</li>
<li>To move to another browser, open Ember there. Back up any work already there. Choose <b>Restore
from JSON</b>, select your Ember backup and confirm. A successful restore <b>replaces every saved month
and budget</b>. Verify the month, budget and totals
afterward.</li></ol>
<h3>Back up to a folder</h3>
<p>In Edge or Chrome on a computer, open Settings and choose <b>Choose folder</b>. Pick a folder, for example inside OneDrive, Dropbox or iCloud Drive. Set a backup passphrase of at least 12 characters. If you lose it, these backups can’t be opened. After a session with changes, Ember writes one encrypted .ledger file a day to that folder and keeps the newest 30. After a reload, choose <b>Allow backups again</b> to let Ember keep writing.</p>
<p>If your browser can’t save to a folder automatically, choose <b>Download backup</b> in More → Settings. Turn on the weekly reminder if you’d like a prompt when you open Ember.</p>
<p>To restore, open Settings on any device, choose a .ledger file under <b>Restore from a folder backup</b>, enter its passphrase and review the preview before you confirm.</p>
<h3>Move once without linking</h3>
<p>With sync off, each device keeps a separate copy. To move to a new device, back up on the old one, restore on the new one, check the totals, then keep working only on the new device.</p></section>
<section><h2>Plan next month and track the year</h2>
<p>Switch to February, open Budget and expand Copy a monthly plan. Choose January and confirm. The preview lists the changes. Empty destination plans are filled by default. Select Overwrite to replace existing plans. Blank source amounts never erase a plan. February keeps its own actuals, receipts and paid status.</p>
<h3>Save toward a target</h3><p>In <b>Savings &amp; debt → Savings pots</b>, choose Vacation. Set a $1,000 target and $100 already set aside. Open Manage pot and add $250. You now have $350, or 35%. Release $50 next month and $300 remains. Record the purchase separately in its spending line. Pot changes already count in Savings, so do not enter the contribution twice. Opening savings do not count as new income. Stop tracking keeps your entries.</p><p>In Savings &amp; debt, choose a savings line, name it Emergency fund, set a goal of 1000 and enter 100 saved before January. With 250 recorded under Actual you’ll see 35% saved. For debt, choose a debt line and enter the starting balance as the target. A 250 principal payment on 1000 leaves 750. Exclude interest and new borrowing from this estimate. Use a separate line per tracker.</p>
<p>Year combines recorded actuals for this budget. Spending includes debt and deductions. Savings is separate. Left subtracts both from income. Missing entries can overstate what’s left.</p></section>
<section><h2>Recover, move or install Ember</h2>
<p>In More → Settings, <b>Recovery copies on this device</b> lists up to ten automatic saves plus ten named checkpoints on this device. Select a time and choose Restore previous save. All budgets will be replaced. Download a JSON copy first. Clearing site data also removes these backups.</p>
<p>To move privately, enter a passphrase of at least 12 characters and choose Save encrypted copy. Choose a new file in a private shared folder or move the download there. Wait for your storage provider to finish syncing. On the second device, open Settings, enter the same passphrase and choose Load encrypted copy. Confirm replacement and verify totals. Changes never merge. Finish on one device before switching. If Update shared file reports a conflict, save a separate copy and compare before replacing anything. A lost passphrase cannot be reset.</p>
<p>Wait for Offline copy ready in Settings. In Edge or Chrome choose Install app if offered. In Safari on iPhone choose Share, then Add to Home Screen. Open the Ember link in Safari or Chrome and choose Add to Home Screen. Installed apps can have separate storage, so check your numbers before you start.</p></section>
<section id="tools"><h2>Track receipts and accounts</h2><p>In Accounts, set an opening balance for each asset or liability account. Only entries assigned to an account change its balance. Use the transfer form in Accounts to record both sides of a move between your accounts. In Activity, filter the list by text, dates or line, and export it as CSV. A refund reverses its entry, and Undo puts it back.</p><p>Insights shows your recorded monthly trends and an annual pace based on the months you’ve filled in. That estimate assumes the same pace continues.</p><p>The <b>Net worth</b> panel in Insights shows assets, liabilities and net worth at each month end for the year you pick, as a chart. Choose <b>Show table</b> for the same numbers. A month without account data shows a gap instead of zero.</p></section>

<section id="reconcile"><h2>Reconcile and close a month</h2><p>For bills you choose status-only, record payment, or link an existing transaction to the bill. Never create duplicate entries for the same bill. To reconcile the selected budget, take the opening balance, add actual income, subtract recorded spending and savings, and compare to the ending balance. Closing a month locks all entries until you reopen it. Review missing actuals and any paid bill without a recorded payment. A matching ending balance alone cannot prove every entry is correct.</p></section>

<section id="statements"><h2>Import a bank file</h2>
<p>Open <b>Import</b>, choose the account and pick the CSV file your bank gives you, or paste its text. Ember finds the header row, even below a few lines of bank details, and reads commas or semicolons. Map the date, description and amount columns. Ember reads dates such as 2027-01-31, 01/31/2027, 31/01/2027, 31.01.2027, 2027/01/31, 31-Jan-2027 and 31 Jan 2027. When every date fits both day-first and month-first, Ember asks which one your bank uses and shows sample rows both ways.</p>
<p>Under <b>Save these settings as</b>, give the settings a name such as “Main chequing”. The next file with the same columns uses them automatically.</p>
<p><b>Payee rules.</b> In import review, choose <b>Always use…</b> on a row to make a rule from it. In Settings, a rule says: when the description contains, starts with or is some text, use this line. Rules run on imports and quick entry. Each rule shows how many past entries it would match. New rules affect new entries only. To change older entries, choose <b>Apply to past entries…</b>, check the preview and confirm.</p>
<p><b>Coming from another app.</b> Under Import, a YNAB export (the zip, or its Register and Plan files) or an Actual Budget transaction CSV becomes a new budget. Your other budgets are left alone. A preview shows the counts first. Ember reads these files by their column names, which have not yet been checked against a real YNAB or Actual export. Compare the counts with the other app before you import.</p>
<h3>Match two account statements</h3>
<p>Try January 2027 in an unused budget. In <b>Accounts</b>, add two asset accounts named Chequing and Savings with opening balances of $1,000 and $200. In <b>Budget</b>, enter $50 in your groceries Actual for a receipt you already recorded.</p>
<ol><li>In Accounts, transfer $300 from Chequing to Savings on January 14. Enter the transfer once.</li><li>Open <b>Import</b>. Choose Chequing and paste this January statement. Review the rows. Choose your groceries line for Market and use the existing manual total. The projected groceries Actual should still be $50. Link the $300 withdrawal to the transfer and confirm.</li></ol>
<pre>Date,Description,Amount
2027-01-08,Market,-50.00
2027-01-14,Transfer,-300.00</pre>
${photo('statement-match', 'A $50 purchase included in the manual total and a $300 transfer withdrawal', 'Check the account, line and projected actual before confirming.')}
<p>Choose Savings and review the second statement. This $50 Market purchase was made on a different account. Add it as a new groceries purchase. Link the positive $300 to the incoming transfer. Where two genuine purchases resemble each other, choose Keep both. Skip a row after checking that it should be excluded.</p>
<pre>Date,Description,Amount
2027-01-08,Market,-50.00
2027-01-14,Transfer,300.00</pre>
<p>On <b>Reconcile</b>, compare the checked entries with each paper statement. Enter each ending balance and save when the difference is $0. Chequing ends at <b>$650</b> and Savings at <b>$450</b>, totalling <b>$1,100</b>. Groceries Actual is <b>$100</b>. Leave out either purchase and the account difference is $50.</p>
${photo('account-reconciled', 'Chequing and Savings reconciled to $650 and $450', 'Each account statement can be saved independently of the whole budget month.')}
<p>To correct a match, reopen its account statement, review the same CSV, and choose Release decision. The original receipt stays in the budget and can be linked again. Reopen later statements first if you need to correct an earlier month.</p></section>
<section id="trouble"><h2>When something looks
wrong</h2>
<details><summary>Where did my entries go?</summary><p>Check the budget, month, browser and address. Clear
Search and choose All sections. Turn off the blank-line filter if it is active. On a phone, each line
stacks Planned, Actual and Difference in a single card. An archived budget is listed under Settings → Budgets. If you cleared storage, restore a saved
copy.</p></details>
<details><summary>Why is there a dash or a negative number?</summary><p>Enter planned income to see
Not planned yet. A negative value means you assigned more than you expect to earn. Reduce a planned
amount or correct missing income. Difference needs both Planned and Actual on the same
line.</p></details>
<details><summary>How do I change a percentage?</summary><p>Change the rate next to the line’s Planned amount. To go back to a fixed figure, switch it to Amount. Income lines can’t be percentages, because the percentage is taken from planned income.</p></details>
<details><summary>Why can’t I delete a section or budget?</summary><p>Ember won’t delete a section or line that holds entries or paid marks. The message names the months involved. Move or remove those entries first. A budget with data can be archived instead.</p></details>
<details><summary>Why can’t I make a section Income?</summary><p>Once entries, reconciliations or goals use a section, Ember won’t move it into or out of Income, because that would change past totals. Add a new Income section instead.</p></details>
<details><summary>Why won’t my amount save?</summary><p>Ember rejects an amount it could read two ways. In euros, 1,234 could be cents or thousands. Type 1234 or 1.234,00 instead. The message shows what to type.</p></details>
<details><summary>What if a save or restore fails?</summary><p>Stop entering figures. Check browser
storage permissions and available space. Record any unsaved amounts separately. If the saved data is
damaged, download the unvalidated copy from Settings before restoring a known good backup. The
unvalidated file preserves the damaged text for recovery. It may not open as a normal backup. Restore
accepts Ember JSON files up to 16 MB. Keep your original backup if a file is rejected. A CSV or Excel
file won’t
work. A file from a newer Ember shows “This was saved by a newer Ember.” Update this copy of Ember to open it.</p></details>
<details><summary>How do I launch Ember again?</summary><p>Open the Ember icon on your Home Screen or visit the original link in the same browser. Your budget is stored on this device.</p></details>
</section><a href="#help">Back to the top
↑</a></article>`;
