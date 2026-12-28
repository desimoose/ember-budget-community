import { native } from './platform.mjs';
import { appImportPanel } from './import-apps.mjs';
import { rulesCard } from './rules.mjs';
import { encrypted } from './secure-store.mjs';
import { transferPanel, reconciliationPanel, statementPanel } from './phase9-ui.mjs';
import { esc, inputValue, money as formatMoney } from './format.mjs';
import { canRecord, kindOf } from './ledger.mjs';
import { manual } from './help.mjs';
import {
  goals,
  year,
  recovery,
  rollover,
  schedule,
  billDay,
  billReminderControl,
} from './features.mjs';
import { transactions, billActions } from './activity.mjs';
import { accounts, insights } from './insights.mjs';
import { statement } from './imports.mjs';
import { closing, dashboard } from './close.mjs';
import {
  GROUP_NAMES,
  budgetOptions,
  budgetSettingsCard,
  sectionHeading,
  sectionPanel,
  rowActions,
  addSectionArea,
  percentText,
  startBannerArea,
  syncUi,
  structureOpen,
} from './structure-ui.mjs';

export { GROUP_NAMES };
const CURRENCIES = ['CAD', 'USD', 'GBP', 'EUR'];

function dueLabel(day) {
  const ending = day >= 11 && day <= 13 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[day % 10] || 'th';
  return 'Due on the ' + day + ending;
}
export function screen({
  state,
  view,
  filterGroup,
  searchTerm,
  showBlanks,
  saveStatus,
  saveError,
  persistenceBlocked,
  getComputed,
  upgradeNote = false,
  upgradeError = null,
  newerVersion = false,
}) {
  syncUi(state, view);
  const money = (cents) => formatMoney(cents, state.currency);
  // Upgrade panels replace the budget: its numbers are not trusted until the upgrade succeeds.
  function upgradePanel() {
    if (newerVersion)
      return /* HTML */ `<div class="fatal-error" role="alert">
        <span class="ember-mark" aria-hidden="true"></span>
        <h1>This was saved by a newer Ember.</h1>
        <p>Update this copy of Ember to open it.</p>
        <button class="button secondary" id="upgrade-download">Download the file</button>
      </div>`;
    return /* HTML */ `<div class="fatal-error" role="alert">
      <span class="ember-mark" aria-hidden="true"></span>
      <h1>Ember couldn't update your budgets safely.</h1>
      <p>
        Nothing was changed. Saving stays off until the next app update, so nothing half-updated is
        written.
      </p>
      <button class="button secondary" id="upgrade-download">Download my data</button>
      <p class="footnote">${esc(upgradeError?.message || '')}</p>
    </div>`;
  }
  function upgradeNotePanel() {
    return /* HTML */ `<article class="panel setting-card upgrade-note" role="status">
      <p>
        Your budgets now support your own sections. A copy from before the update is in Settings ›
        Recovery.
      </p>
      <button class="button secondary" id="dismiss-upgrade-note">Dismiss</button>
    </article>`;
  }
  const profileName = (id) => state.budgets.find((b) => b.id === id)?.name;
  function navButton(id, label, icon) {
    return /* HTML */ `<button
      class="nav-item ${view === id ? 'active' : ''}"
      data-view="${id}"
      ${view === id ? 'aria-current="page"' : ''}
    >
      <span class="nav-icon" aria-hidden="true"
        ><svg
          viewBox="0 0 24 24"
          width="17"
          height="17"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="${icon}" /></svg></span
      >${label}
    </button>`;
  }
  function percent(n, d) {
    return d > 0 ? Math.min(100, Math.max(0, (n / d) * 100)) : 0;
  }
  function header() {
    const selectedYear = state.selectedMonth.slice(0, 4);
    const yearOptions = Array.from({ length: 100 }, (_, i) => String(2000 + i))
      .map(
        (y) =>
          /* HTML */ `<option value="${y}" ${selectedYear === y ? 'selected' : ''}>${y}</option>`,
      )
      .join('');
    const monthOptions = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'))
      .map(
        (m) =>
          /* HTML */ `<option
            value="${selectedYear}-${m}"
            ${state.selectedMonth === `${selectedYear}-${m}` ? 'selected' : ''}
          >
            ${new Date(`${selectedYear}-${m}-02T00:00:00`).toLocaleDateString(undefined, { month: 'long' })}
          </option>`,
      )
      .join('');
    const profileOptions = budgetOptions(state);
    return /* HTML */ `<header class="topbar">
      <div class="mobile-topline">
        <button class="mobile-brand" data-view="overview" aria-label="Ember home">
          <span class="ember-mark" aria-hidden="true"></span><b>Ember</b>
        </button>
        <div class="mobile-context">
          <label class="mobile-month-label"
            ><span class="sr-only">Month</span
            ><select id="mobile-month-select">
              ${monthOptions}</select
            ><span aria-hidden="true">⌄</span></label
          ><label class="mobile-year-label"
            ><span class="sr-only">Year</span
            ><select id="mobile-year-select">
              ${yearOptions}</select
            ><span aria-hidden="true">⌄</span></label
          ><label class="mobile-profile-label"
            ><span class="sr-only">Profile</span
            ><select id="mobile-profile-select">
              ${profileOptions}</select
            ><span class="profile-avatar" aria-hidden="true"
              >${esc(/^Budget [1-3]$/.test(profileName(state.selectedProfile)) ? state.selectedProfile.slice(-1) : (profileName(state.selectedProfile) || 'E').slice(0, 1).toUpperCase())}</span
            ></label
          >
        </div>
      </div>
      <div class="context-controls">
        <label
          >Profile<select id="profile-select">
            ${profileOptions}
          </select></label
        >
        <label
          >Year<select id="year-select">
            ${yearOptions}
          </select></label
        >
        <label
          >Month<select id="month-select">
            ${monthOptions}
          </select></label
        >
      </div>
      <span id="save-status" class="save-status ${saveError ? 'error-text' : ''}" aria-live="polite"
        >${esc(saveStatus)}</span
      >
    </header>`;
  }
  function shell(content) {
    return /* HTML */ `<aside class="sidebar">
        <a class="brand" href="#overview" aria-label="Ember Budget home"
          ><span class="ember-mark" aria-hidden="true"></span
          ><span>Ember <small>Budget</small></span></a
        >
        <nav aria-label="Main navigation">
          ${navButton('overview', 'Home', 'M3 3h7v8H3z M14 3h7v5h-7z M3 15h7v6H3z M14 12h7v9h-7z')}
          ${navButton('budget', 'Budget', 'M4 3h16v18H4z M4 9h16M4 15h16M13 9v12')}
          ${navButton('transactions', 'Activity', 'M3 7h17l-4-4M21 17H4l4 4')}
          ${navButton('bills', 'Calendar', 'M3 5h18v16H3z M3 10h18M8 3v4M16 3v4 M7 14h2 M13 14h2 M7 17h2')}
          ${navButton('goals', 'Savings', 'M21 12a9 9 0 1 1-9-9 M16 12a4 4 0 1 1-4-4 M12 12l9-9')}
        </nav>
        <div class="side-footer">${state.selectedMonth.slice(0, 4)} · Saved on this device</div>
      </aside>
      <main class="main-area">
        <div class="app-bar">
        ${header()}
        <div class="tools14">
          <button type="button" id="find14"
            ><svg class="ui-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>
            Search</button
          >
          <button type="button" id="hide14">Hide balances</button>
          <button
            type="button"
            class="mobile-more-trigger"
            aria-expanded="false"
            aria-controls="mobile-more-sheet"
          >
            More <svg class="ui-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01"/></svg>
          </button>
          <button type="button" class="mobile-add" data-quick aria-label="Add transaction">
            + <span>Add</span>
          </button>
        </div>
        </div>
        <div class="content">${content}</div>
      </main>
      <nav class="mobile-bottom-nav" aria-label="Primary navigation">
        ${[
          ['overview', 'Home'],
          ['budget', 'Budget'],
          ['transactions', 'Activity'],
          ['bills', 'Calendar'],
          ['goals', 'Savings'],
        ]
          .map(
            ([id, label]) =>
              `<button data-view="${id}" class="${view === id ? 'active' : ''}" aria-current="${view === id ? 'page' : 'false'}"><span aria-hidden="true"></span>${label}</button>`,
          )
          .join('')}
      </nav>
      <div class="mobile-more-backdrop" hidden></div>
      <section
        class="mobile-more-sheet"
        id="mobile-more-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="More destinations"
        hidden
      >
        <div class="more-sheet-grip" aria-hidden="true"></div>
        <div class="more-sheet-heading">
          <strong>Tools &amp; settings</strong
          ><button class="more-close" aria-label="Close">×</button>
        </div>
        <div class="more-destinations">
          ${[
            ['year', 'Year', '▦'],
            ['accounts', 'Accounts', '▱'],
            ['insights', 'Insights', '⌁'],
            ['import', 'Import', '↓'],
            ['close', 'Reconcile', '✓'],
            ['settings', 'Settings', '⚙'],
            ['help', 'Help', '?'],
          ]
            .map(
              ([id, label, icon]) =>
                `<button data-view="${id}" class="${view === id ? 'active' : ''}"><span aria-hidden="true">${icon}</span>${label}</button>`,
            )
            .join('')}
        </div>
        <label class="resume14"
          ><input id="resume14" type="checkbox" /> Reopen my last screen in this tab</label
        >
      </section>`;
  }
  function sectionTotals(result) {
    return result.groups
      .map(
        (g) =>
          /* HTML */ `<a
            class="breakdown-row"
            href="#budget"
            data-view="budget"
            data-filter="${esc(g.id)}"
            ><span>${esc(g.name || GROUP_NAMES[g.id] || g.id)}</span><span>${money(g.planned)}</span
            ><span class="breakdown-bar"
              ><i style="width:${percent(g.planned, result.allocated)}%"></i></span
          ></a>`,
      )
      .join('');
  }
  function overview() {
    const { result } = getComputed();
    const remain = result.remaining;
    const railLabel =
      result.income == null
        ? 'Allocation breakdown unavailable until income is entered'
        : `${money(result.allocated)} planned of ${money(result.income)}`;
    const blankButton =
      '<button class="button secondary" data-view="budget" data-blanks>Show blank lines</button>';
    const progress = Number.isFinite(result.completion) ? result.completion : 0;
    const lines = result.groups.flatMap((group) => group.items);
    const filled = lines.filter((i) => i.planned != null).length;
    const heading =
      result.income == null
        ? "Start with this month's income."
        : remain == null
          ? "Enter your income to see what's left."
          : remain < 0
            ? `${money(-remain)} over plan`
            : remain === 0
              ? result.balanced
                ? 'Every dollar has a plan.'
                : 'Review your blank lines.'
              : `${money(remain)} not planned yet`;
    const helper =
      result.income == null
        ? "Enter this month's income to see what's left to plan."
        : remain == null
          ? "Enter your income to see what's left."
          : remain < 0
            ? `You've planned ${money(-remain)} more than you earn this month.`
            : "Income minus everything you've planned.";
    return /* HTML */ `<div class="page-heading">
        <div>
          <h1>${esc(heading)}</h1>
        </div>
        <button class="button primary" data-view="budget">Open budget</button>
      </div>
      <div id="bill-reminders" aria-live="polite"></div>
      <section class="hero-summary">
        <div>
          <div class="label">${remain != null && remain < 0 ? 'Planned over income' : 'Not planned yet'}</div>
          <div class="remaining-value" data-testid="remaining">${remain != null && remain < 0 ? money(-remain) : money(remain)}</div>
          <p>${esc(helper)}</p>
        </div>
        <div class="rail-wrap">
          <div class="rail-labels"><span>Income</span><span>Planned</span></div>
          <div class="allocation-rail" role="img" aria-label="${railLabel}">
            <span class="rail-income"></span
            ><span
              class="rail-allocated"
              style="width:${percent(result.allocated, result.income)}%"
            ></span>
          </div>
          <div class="rail-labels">
            <span>${money(result.income)}</span><span>${money(result.allocated)} planned</span>
          </div>
        </div>
      </section>
      <div class="metric-grid">
        <article class="metric-card">
          <span class="label">Planned income</span><strong>${money(result.income)}</strong
          ><small>Actual ${money(result.actualIncome)}</small>
        </article>
        <article class="metric-card">
          <span class="label">Planned</span><strong>${money(result.allocated)}</strong
          ><small>Actual ${money(result.actualAllocated)}</small>
        </article>
        <article class="metric-card">
          <span class="label">Left after spending</span
          ><strong>${money(result.actualRemaining)}</strong><small>Based on actual entries</small>
        </article>
      </div>
      ${dashboard(state, getComputed().profile)}<button class="button secondary" data-view="goals">
        Savings pots
      </button>
      <div class="overview-lower">
        <section class="panel breakdown">
          <div class="panel-heading">
            <div>
              <h2>Planned by section</h2>
            </div>
            <button class="text-button" data-view="budget">View budget →</button>
          </div>
          <div class="breakdown-list">${sectionTotals(result)}</div>
        </section>
        <section class="panel progress-panel">
          <h2>Plan progress</h2>
          <div class="progress-number">${progress}<span>%</span></div>
          <progress
            max="100"
            value="${progress}"
            aria-label="Budget entry completion ${progress}%"
          ></progress>
          <p>${filled} of ${lines.length} lines filled in. Blank lines aren't counted as $0.</p>
          ${remain > 0 ? /* HTML */ `<p>${money(remain)} not planned yet.</p>` : ''}
          ${filled < lines.length ? blankButton : ''}
        </section>
      </div>`;
  }
  function itemRow(group, item, { income, editable }) {
    const isIncome = kindOf(group) === 'income';
    const readonly = item.rate != null;
    const rateTag = readonly
      ? `<span class="rate-source">${percentText(item.rate)} of ${income == null ? 'income' : money(income)}</span>`
      : '';
    const effectiveDay = billDay(state, item);
    const dayTag = effectiveDay == null ? '' : `<span class="tag">${dueLabel(effectiveDay)}</span>`;
    const plan = item.planned == null ? null : item.planned;
    const actual = item.actual;
    const variance = isIncome
      ? plan == null || actual == null
        ? null
        : actual - plan
      : plan == null || actual == null
        ? null
        : plan - actual;
    const symbol =
      new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: state.currency,
        currencyDisplay: 'narrowSymbol',
      })
        .formatToParts(0)
        .find((p) => p.type === 'currency')?.value || state.currency;
    return /* HTML */ `<tr data-row="${esc(item.id)}">
      <td class="name-cell">
        <strong>${esc(item.name)}</strong><span class="item-meta">${rateTag}${dayTag}</span>
      </td>
      <td>
        <label class="sr-only" for="planned-${esc(item.id)}">${esc(item.name)} planned amount</label
        ><span class="amount-input ${readonly ? 'readonly' : ''}"
          ><span>${esc(symbol)}</span
          ><input
            id="planned-${esc(item.id)}"
            inputmode="decimal"
            type="text"
            autocomplete="off"
            value="${inputValue(plan, state.currency)}"
            data-item="${esc(item.id)}"
            data-field="planned"
            ${readonly ? 'readonly aria-label="Calculated planned amount"' : ''}
        /></span>
      </td>
      <td>
        <label class="sr-only" for="actual-${esc(item.id)}">${esc(item.name)} actual amount</label
        ><span class="amount-input"
          ><span>${esc(symbol)}</span
          ><input
            id="actual-${esc(item.id)}"
            inputmode="decimal"
            type="text"
            autocomplete="off"
            value="${inputValue(actual, state.currency)}"
            data-item="${esc(item.id)}"
            data-field="actual"
            ${canRecord(item) ? '' : 'disabled readonly aria-label="Carry-in is planned only"'}
        /></span>
      </td>
      <td class="variance ${variance > 0 ? 'positive' : variance < 0 ? 'negative' : ''}">
        ${money(variance)}
      </td>
      <td class="row-actions">
        ${canRecord(item) ? rowActions(state, group, item, editable) : ''}
      </td>
    </tr>`;
  }
  function budget() {
    const { profile, result } = getComputed();
    const editable = !profile.closed;
    const term = searchTerm.trim().toLocaleLowerCase();
    const filterValue = result.groups.some((g) => g.id === filterGroup) ? filterGroup : 'all';
    const sections = result.groups
      .map((g, index) => ({ g, index }))
      .filter(({ g }) => filterValue === 'all' || g.id === filterValue)
      .map(({ g, index }) => {
        const items = g.items.filter(
          (it) => (!showBlanks || it.planned == null) && it.name.toLocaleLowerCase().includes(term),
        );
        // A section with no lines yet stays visible in the plain view, so it can be filled in.
        if (!items.length && (g.items.length > 0 || term !== '' || showBlanks)) return '';
        return /* HTML */ `<section class="budget-section" data-section-id="${esc(g.id)}" data-kind="${esc(kindOf(g))}">
          ${sectionHeading(state, g, { index, count: result.groups.length, total: money(g.planned), editable })}
          ${sectionPanel(state, profile, g, editable)}
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Category</th>
                  <th scope="col">Planned</th>
                  <th scope="col">Actual</th>
                  <th scope="col">Difference</th>
                  <th scope="col"><span class="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                ${
                  items.length
                    ? items
                        .map((it) => itemRow(g, it, { income: result.income, editable }))
                        .join('')
                    : '<tr><td colspan="5" class="empty-row">No lines yet. Use the section menu to add one.</td></tr>'
                }
              </tbody>
            </table>
          </div>
        </section>`;
      })
      .join('');
    // One primary action per view: the empty-month banner's own primary replaces "+ Add category".
    const starts = startBannerArea(state, profile, editable);
    return /* HTML */ `<div class="page-heading compact-heading">
        <div>
          <h1>Budget</h1>
          <p class="heading-copy">Enter what you expect under Planned and what you earned or spent under Actual.</p>
        </div>
        <button
          class="button ${structureOpen() || starts ? 'secondary' : 'primary'}"
          id="add-category"
        >
          + Add category
        </button>
      </div>
      ${starts}
      <div class="budget-toolbar">
        <label class="search-box"
          ><span aria-hidden="true">⌕</span><span class="sr-only">Search categories</span
          ><input
            id="search"
            type="search"
            placeholder="Search categories"
            value="${esc(searchTerm)}" /></label
        ><label class="filter-select"
          >Section<select id="group-filter">
            <option value="all">All sections</option>
            ${result.groups
              .map(
                (g) =>
                  /* HTML */ `<option
                    value="${esc(g.id)}"
                    ${filterValue === g.id ? 'selected' : ''}
                  >
                    ${esc(g.name)}
                  </option>`,
              )
              .join('')}
          </select></label
        ><label class="blank-filter"
          ><input id="show-blanks" type="checkbox" ${showBlanks ? 'checked' : ''} /> Show blank
          lines</label
        >
        <div class="budget-total">Not planned yet <strong>${money(result.remaining)}</strong></div>
      </div>
      ${rollover(state)}
      ${sections || '<div class="empty-state">No matching categories. Try another search or add a category.</div>'}
      ${addSectionArea(state, profile, editable)}
      <p class="table-note">Difference: a positive number means you're better off than planned.</p>`;
  }
  function bills() {
    const { profile, result } = getComputed();
    const due = result.groups
      .flatMap((g) =>
        g.items
          .map((i) => ({ ...i, dueDay: billDay(state, i) }))
          .filter((i) => i.dueDay != null)
          .map((i) => ({ ...i, groupName: g.name || GROUP_NAMES[g.id] })),
      )
      .sort((a, b) => a.dueDay - b.dueDay || a.name.localeCompare(b.name));
    return /* HTML */ `<div class="page-heading compact-heading">
        <div>
          <h1>Calendar</h1>
          <p class="heading-copy">
            Choose a date to see what’s due. Marking a bill paid clears its reminder.
          </p>
        </div>
        <button class="button primary" id="add-category">+ Add bill</button
        ><button class="button secondary" data-view="budget">Edit amounts</button>
      </div>
      ${schedule(state, profile)}
      ${
        due.length
          ? /* HTML */ `<section class="panel bill-list">
              ${due
                .map(
                  (i) =>
                    /* HTML */ `<article class="bill-row">
                      <div class="bill-day"><strong>${dueLabel(i.dueDay)}</strong></div>
                      <div class="bill-name">
                        <strong>${esc(i.name)}</strong
                        ><span>${esc(i.groupName)}</span
                        >${billReminderControl(state, i)}${billActions(state, profile, i)}
                      </div>
                      <div class="bill-amount">${money(i.planned)}<small>planned</small></div>
                      <div class="bill-amount actual-amount">
                        ${money(i.actual)}<small>actual</small>
                      </div>
                    </article>`,
                )
                .join('')}
            </section>`
          : '<div class="empty-state">No due days set for this budget.</div>'
      }`;
  }
  function settings() {
    const currencies = CURRENCIES.map(
      (c) => /* HTML */ `<option ${state.currency === c ? 'selected' : ''}>${c}</option>`,
    ).join('');
    return /* HTML */ `<div class="page-heading compact-heading">
        <div>
          <h1>Settings</h1>
          <p class="heading-copy">${native ? 'Backups, lock and preferences.' : 'Device sync, backups and preferences.'}</p>
        </div>
      </div>
      <section class="settings-grid">
        <article class="panel setting-card">
          <h2>Currency</h2>
          <p>Changes the currency label only. No conversion is applied.</p>
          <label
            >Currency<select id="currency-select">
              ${currencies}
            </select></label
          >
        </article>
        <article class="panel setting-card">
          <h2>${native ? 'Readable exports' : 'Back up your budget'}</h2>
          <p>
            ${native ? 'Anyone who has a JSON or CSV file can read it. For a private backup, use an encrypted backup file above.' : encrypted() ? 'Your ledger and checkpoints are encrypted here. JSON and CSV downloads are readable. Choose Save encrypted copy for a protected backup.' : 'Your budget is stored only in this browser. It isn’t encrypted. Set a master passphrase above to protect it.'}
          </p>
          <div class="setting-actions">
            <button class="button secondary" id="backup-json">
              ${persistenceBlocked ? 'Download unvalidated saved text' : native ? 'Save JSON file' : 'Download JSON backup'}</button
            ><button
              class="button secondary"
              id="export-csv"
              ${persistenceBlocked ? 'disabled' : ''}
            >
              Export current month as CSV
            </button>
          </div>
          <label class="file-label"
            >Restore from JSON<input id="restore-file" type="file" accept="application/json,.json"
          /></label>
        </article>
      </section>
      <p class="footnote">
        One file holds every budget and month. Save it somewhere other than ${native ? 'this phone' : 'this computer'}.
      </p>
      ${budgetSettingsCard(state)} ${rulesCard(state, getComputed().profile)}
      <article class="panel setting-card">
        <h2>About Ember Budget</h2>
        <p>
          A monthly budget planner that keeps your numbers on this device. Make as many budgets as
          you need, with your own sections, and plan any line outside Income as a share of income. A
          blank is never counted as zero. ${native ? 'Use a backup file to move to another device.' : 'Link devices to sync encrypted budgets, or use a backup to move between devices.'}
        </p>
        <p>
          ${native ? 'Locked when you reopen Ember. Uninstalling the app deletes it, so keep a backup somewhere else.' : encrypted() ? 'Locked when you reopen Ember. Clearing browser data deletes it, so keep a backup somewhere else.' : 'Stored in this browser only and not encrypted. Clearing browser data deletes it, so keep a backup somewhere else.'}
        </p>
      </article>
      ${recovery}`;
  }

  if (newerVersion || upgradeError) return shell(upgradePanel());
  const note = upgradeNote ? upgradeNotePanel() : '';

  return shell(
    note +
      {
        transactions: () => transactions(state, getComputed().profile),
        accounts: () =>
          accounts(state, getComputed().profile) + transferPanel(state, getComputed().profile),
        insights: () => insights(state, getComputed().profile),
        import: () =>
          statementPanel(state, getComputed().profile) +
          statement(state, getComputed().profile) +
          appImportPanel(),
        close: () =>
          reconciliationPanel(state, getComputed().profile) + closing(state, getComputed().profile),
        goals: () => goals(state, getComputed().profile),
        year: () => year(state),
        help: () => manual,
        overview,
        budget,
        bills,
        settings,
      }[view](),
  );
}
