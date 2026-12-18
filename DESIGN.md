# Why Ember looks and moves this way

## From the website to the first budget

The first question a visitor can answer is how much remains after bills and savings. The headline uses one upright face. The folded orange stack supplies the emphasis, so a second typeface and a label over the headline would compete with it. The mark repeats the same angled layers at navigation size.

The headline and the primary action share the left edge. The illustration has a separate area on wide screens and moves below the action on phones. Body copy stays left aligned with a ragged right edge so narrow lines keep normal word spacing. Privacy and installation follow the demonstrations because those are the next decisions before storing a budget.

## Reading the numbers

The profile, year and month controls give the workspace its context. Repeating them over each heading made a simple screen change look like a new budget. Insights keeps its year-to-date scope because its totals span several months. The completion panel has its own heading so that entering a plan and spending it remain distinct.

Screen headings scale from 32 to 48 pixels. The working area stops growing at 1200 pixels so the distance between a row name and its amount stays manageable. Fixed-width digits and right-aligned money inputs keep decimal places stable during edits. The same spacing variables set panel padding and row gaps. On phones the navigation keeps all twelve destinations visible, with an icon and text for each.

## Spacing and alignment

The profile, year and month controls share one bar with Search, Hide balances, More and Add. The bar's first label and last button sit on the content column's edges, so every screen has one left edge and one right edge. The save status lives in that bar and nowhere else.

Home stacks its blocks 16 pixels apart. Cards use a 12 pixel radius and 24 pixels of padding, with card titles at 17 pixels. Summaries inside a card are separated by space and rules, never by another card. Completion bars are graphite on the line colour. On Budget, each section's planned total sits on the heading's line and ends on the Variance figures' edge. Page heading actions group together at the right. Icons come from one 16 pixel outline set, including row menus.

These rules live in `rhythm.css`, loaded last, and `npm run test:layout` checks them at 1440 pixels.

## Less on screen, in plain words

Home answers two questions in order: how much is left to spend this month, and what is due. "Left to spend" is the one heavy card. "Not planned yet" follows as a plain card, then Before payday and Weekly review as single rows. The totals cards, records and plan progress wait in one closed Month details section.

On Budget, every section stays open while a month is being planned. Once spending is recorded, a section with no amounts folds to its name and "Nothing planned". Income never folds. On wide screens column headings show once, on the first open section; phone rows keep their own labels. Favourite stars and row menus appear with the row under the pointer or keyboard focus.

Activity leads with the month's list. The quick entry row opens from Add a transaction, and the full editor appears only from a row's Edit. Dates read as "Dec 2".

Screens use everyday words: Left to spend, Not planned yet, Difference, Spending recorded, Check mismatches, Total this month, Left to split, Add a passphrase. `tests/plain-words.test.mjs` fails if a retired term returns. Exported files keep their original column names so older imports still match.

## Motion has a job

- The website sculpture responds to the pointer and scrolling. Pause freezes the scene. A still image covers browsers without WebGL.
- The grocery slider changes the allocation and remainder together. Moving $300 from chequing to savings changes both balances while keeping the total at $1,100.
- The first app screen appears immediately. On navigation, sections settle over 240 milliseconds with a short stagger. The allocation and completion bars grow from their starting edge.
- On edits, changed totals receive brief emphasis. The rest of the page stays still. Read-only figures stay in place on hover.
- Reduced motion skips the app entrance effects and keeps the sculpture still. Keyboard focus remains visible independently of movement.

## Repeating the checks

Build and serve the site locally, then set EMBER_SITE_URL to its home URL and run `node site/proof.mjs`. Use a disposable browser profile with the blank community template. The check exercises the grocery and transfer demos, opens Help and decodes its pictures. It visits all twelve destinations at 320, 390, 820 and 1360 pixels and checks for one main heading and horizontal overflow. Review the screenshots in output for line breaks and alignment. Browser resizing cannot establish physical touch comfort or installation on a real phone.
