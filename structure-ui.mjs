// Budget switcher, Settings › Budgets, and the Budget screen's structure controls (PRD F1,
// APP_FLOW "Budget screen · structure"). The render helpers return HTML. bindStructure wires the
// events after each render. Every change goes through ctx.commit, so the rules in structure.mjs
// and state.mjs decide what is allowed, and a refusal is shown next to the control that caused it.
import { esc, money as formatMoney } from './format.mjs';
import { kindOf } from './ledger.mjs';
import { reminderSelect } from './features.mjs';
import { getProfile, calculate, parseMoney } from './core.mjs';
import {
  KINDS,
  monthName,
  reachText,
  addSection,
  renameSection,
  moveSection,
  changeKind,
  addLine,
  setRate,
  deleteSection,
  deleteLine,
  impactDigest,
  describeAmount,
} from './structure.mjs';
import {
  createBudget,
  reorderBudget,
  archiveBudget,
  unarchiveBudget,
  deleteBudget,
  budgetUsage,
  setProfileName,
  budgetHoldsData,
} from './state.mjs';
import {
  averagePreview,
  averageNote,
  applyAverage,
  monthIsEmpty,
  startFromLastMonth,
  startFromTemplate,
} from './start.mjs';
import { TEMPLATE_IDS, loadTemplate, templateStructure } from './templates.mjs';

export const GROUP_NAMES = {
  income: 'Income',
  adjustments: 'Adjustments',
  bills: 'Bills',
  debt: 'Debt',
  business: 'Business bills',
  living: 'Daily living',
  savings: 'Savings',
};
// The kind's own word, used in the section tag and the kind choices.
const KIND_LABELS = {
  income: 'Income',
  adjustments: 'Adjustments',
  bills: 'Bills',
  debt: 'Debt',
  business: 'Business',
  living: 'Living',
  savings: 'Savings',
};
const NEW_BUDGET = 'new-budget';
const DEFAULT_NEW_KIND = 'living';
const ICONS = {
  more: ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
};

// Open menus and forms. They reset when the view, budget or month changes (syncUi).
let ui = freshUi('');
// The seed, kept from bindStructure so the delete check can compare a migrated budget's due days.
// The manage panel only opens from a click, after the first bind.
let seedRef = null;
function freshUi(scope) {
  // banner: null, 'loading', or 'template' (the starter choices). bannerError: the last refusal.
  return {
    scope,
    menu: null,
    // Where keyboard focus goes after the next render: 'first' (the open menu's first action)
    // or the id of a section whose menu button takes focus back (after Esc).
    menuFocus: null,
    panel: null,
    budgetPanel: null,
    focus: false,
    banner: null,
    bannerError: null,
  };
}

export function syncUi(state, view) {
  const scope = `${view}|${state.selectedProfile}|${state.selectedMonth}`;
  if (ui.scope !== scope) ui = freshUi(scope);
}

export function structureOpen() {
  return Boolean(ui.menu || ui.panel);
}

// One 16 px outline icon set: stroke 1.7, round caps, like the navigation icons.
export function icon(name) {
  const paths = ICONS[name].map((d) => `<path d="${d}"/>`).join('');
  return `<svg class="ui-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

export const percentText = (rate) => `${Number((rate * 100).toFixed(2)).toLocaleString()}%`;

const activeBudgets = (state) => state.budgets.filter((b) => !b.archived);
const budgetName = (state, id) => state.budgets.find((b) => b.id === id)?.name ?? '';
const money = (state, cents) => formatMoney(cents, state.currency);

function lineName(state, budgetId, itemId) {
  for (const [key, profile] of Object.entries(state.months)) {
    if (key.split('|')[1] !== budgetId) continue;
    const item = profile.groups.flatMap((g) => g.items).find((i) => i.id === itemId);
    if (item) return item.name;
  }
  return 'a line';
}

// Runs a check on a copy and returns its error, or null when it would pass.
function probe(change) {
  try {
    change();
    return null;
  } catch (error) {
    return error;
  }
}

// Structure with every amount cleared, for a budget's template.
function blankGroups(groups) {
  return structuredClone(groups).map((group) => ({
    ...group,
    items: group.items.map((item) => ({ ...item, planned: null, actual: null })),
  }));
}

function parsePercent(text) {
  const clean = String(text).trim();
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(clean) || Number(clean) > 100)
    throw new Error('Enter a percentage from 0 to 100, with at most two decimal places.');
  return Number(clean) / 100;
}

// Commits one change and reports what happened. A refused change leaves state as it was.
// Months open lazily when a screen shows them, so the selected month is created here first,
// the same way edit() does, before the structure rule looks for open months.
function attempt(ctx, change) {
  let failure = null;
  const saved = ctx.commit((latest) => {
    const state = ctx.getState();
    try {
      getProfile(latest, ctx.seed, state.selectedMonth, state.selectedProfile);
      change(latest);
    } catch (error) {
      failure = error;
      throw error;
    }
  });
  return { saved, failure: saved ? null : (failure ?? new Error('Not saved.')) };
}

// ---- switcher and Settings › Budgets -------------------------------------------------------

export function budgetOptions(state) {
  const options = activeBudgets(state)
    .map(
      (b) =>
        `<option value="${esc(b.id)}" ${b.id === state.selectedProfile ? 'selected' : ''}>${esc(b.name)}</option>`,
    )
    .join('');
  return options;
}

export function budgetSettingsCard(state) {
  const active = activeBudgets(state);
  const archived = state.budgets.filter((b) => b.archived);
  const rows = active.map((b, index) => budgetRow(state, b, index, active.length)).join('');
  const archivedRows = archived
    .map(
      (b) =>
        `<li class="archived-row"><span>${esc(b.name)}</span><button class="button secondary" id="restore-budget-${esc(b.id)}" data-restore-budget="${esc(b.id)}">Restore</button></li>`,
    )
    .join('');
  return `<article class="panel setting-card budgets-card">
    <h2>Budgets</h2>
    <div class="budget-list">${rows}</div>
    <button class="button secondary" id="${NEW_BUDGET}">New budget…</button>
    ${archived.length ? `<div class="archived-budgets"><h3>Archived</h3><ul>${archivedRows}</ul></div>` : ''}
  </article>`;
}

function budgetRow(state, budget, index, count) {
  const id = esc(budget.id);
  const open = ui.budgetPanel === budget.id;
  return `<div class="budget-row">
    <form data-rename="${id}" class="profile-rename-row">
      <label>Name<input required maxlength="100" type="text" id="profile-name-${id}" value="${esc(budget.name)}" /></label>
      <button class="button secondary" id="rename-profile-${id}">Rename</button>
    </form>
    <div class="budget-row-actions">
      <button class="button secondary" id="move-up-${id}" data-move-budget="${id}" data-direction="-1" ${index === 0 ? 'disabled' : ''}>Move up</button>
      <button class="button secondary" id="move-down-${id}" data-move-budget="${id}" data-direction="1" ${index === count - 1 ? 'disabled' : ''}>Move down</button>
      <button class="text-button" id="manage-budget-${id}" data-manage-budget="${id}" aria-expanded="${open}">Archive or delete…</button>
    </div>
    ${open ? budgetManagePanel(state, budget, count <= 1) : ''}
  </div>`;
}

function budgetManagePanel(state, budget, onlyActive) {
  const id = esc(budget.id);
  if (onlyActive)
    return `<div class="budget-manage"><p>This is the only active budget. Restore or create another one before archiving or deleting it.</p></div>`;
  const usage = budgetUsage(state, budget.id, seedRef);
  const holdsData = budgetHoldsData(usage) || state.linePreferences?.some((r) => r.profile === budget.id);
  const note = holdsData
    ? `<p>This budget contains saved data, which can include notes and favourites. Archive it to keep that data and hide the budget.</p>`
    : '';
  const remove = holdsData
    ? ''
    : `<form class="budget-delete" data-delete-budget="${id}">
        <label>Type the budget name to delete it<input type="text" id="delete-name-${id}" autocomplete="off" /></label>
        <button class="button danger" id="delete-budget-${id}" type="submit" disabled>Delete budget</button>
      </form>`;
  return `<div class="budget-manage">
    ${note}
    <div class="budget-manage-actions"><button class="button secondary" id="archive-budget-${id}" data-archive-budget="${id}">Archive</button></div>
    ${remove}
  </div>`;
}

// ---- Budget screen: section heading, menu, and forms ---------------------------------------

function kindTag(name, kind) {
  const label = KIND_LABELS[kind];
  if (!label || name.toLowerCase().includes(label.toLowerCase())) return '';
  return `<span class="kind-tag">${esc(label)}</span>`;
}

export function sectionHeading(state, group, { index, count, total, editable }) {
  const name = group.name || GROUP_NAMES[group.id] || group.id;
  const id = esc(group.id);
  const menuOpen = ui.menu === group.id;
  const menu = editable
    ? `<button class="icon-button section-menu-button" id="section-menu-${id}" data-section-menu="${id}" aria-expanded="${menuOpen}"${menuOpen ? ` aria-controls="section-actions-${id}"` : ''} aria-label="Section options for ${esc(name)}">${icon('more')}</button>`
    : '';
  const list = editable && menuOpen ? sectionMenu(group, index, count, name) : '';
  return `<div class="section-title">
      <div class="section-heading"><h2>${esc(name)}</h2>${kindTag(name, kindOf(group))}</div>
      <div class="section-end"><div class="section-total"><span>Planned</span><strong>${total}</strong></div>${menu}</div>
    </div>${list}`;
}

function sectionMenu(group, index, count, name) {
  const id = esc(group.id);
  const item = (action, label, disabled = false, danger = false) =>
    `<button class="section-menu-item${danger ? ' danger' : ''}" data-section-action="${action}" data-section="${id}" ${disabled ? 'disabled' : ''}>${label}</button>`;
  return `<div class="section-menu" id="section-actions-${id}" role="group" aria-label="Section options for ${esc(name)}" data-menu-for="${id}">
    ${item('rename', 'Rename')}${item('up', 'Move up', index === 0)}${item('down', 'Move down', index === count - 1)}${item('add-line', 'Add line')}${item('kind', 'Change kind')}${item('delete', 'Delete', false, true)}
  </div>`;
}

export function sectionPanel(state, profile, group, editable) {
  const panel = ui.panel;
  if (!editable || !panel || panel.type === 'add-section' || panel.sectionId !== group.id)
    return '';
  return `<div class="structure-slot">${panelHtml(state, profile, panel)}</div>`;
}

function kindOptions(selected, { income }) {
  return KINDS.filter((k) => k !== 'income' || income)
    .map(
      (k) => `<option value="${k}" ${k === selected ? 'selected' : ''}>${KIND_LABELS[k]}</option>`,
    )
    .join('');
}

// What one amount in an impact list says: its planned or actual amount, or the percentage of a
// line that has no amount yet.
function amountText(state, a) {
  return esc(describeAmount(a, (cents) => money(state, cents)));
}

// The list a confirmation shows before anything is removed or replaced. The lead says which.
function impactList(state, budgetId, impact, lead = 'This removes:') {
  const parts = [
    ...impact.amounts.map((a) => amountText(state, a)),
    ...(impact.goals ?? []).map((g) => `the tracker “${esc(g.name)}”`),
    ...(impact.schedules ?? []).map(
      (s) => `the schedule for ${esc(lineName(state, budgetId, s.itemId))}`,
    ),
    ...(impact.rules ?? []).map((r) => `the rule for ${esc(lineName(state, budgetId, r.itemId))}`),
    ...(impact.linePreferences ?? []).map((r) => {
      const what = r.star && r.note ? 'favourite and note' : r.star ? 'favourite' : 'note';
      return `the ${what} for ${esc(lineName(state, budgetId, r.item))}`;
    }),
  ];
  return `<div class="impact"><p>${lead}</p><ul class="impact-list">${parts.map((p) => `<li>${p}</li>`).join('')}</ul></div>`;
}

// The inline form under a section heading (or the Add section slot). Every form shows the
// reach sentence before its Save button, and a refusal stays in the form.
function panelHtml(state, profile, panel) {
  const budgetId = state.selectedProfile;
  const month = state.selectedMonth;
  const group = profile.groups.find((g) => g.id === panel.sectionId);
  const line = panel.lineId ? group?.items.find((i) => i.id === panel.lineId) : null;
  const reach = `<p class="reach">${esc(reachText(state, budgetId, month))}</p>`;
  const error = panel.error
    ? `<p class="structure-error" role="alert">${esc(panel.error)}</p>`
    : '';
  const save = (label) => `<button class="button primary" type="submit">${label}</button>`;
  const cancel = `<button class="text-button" type="button" data-structure-cancel>Cancel</button>`;
  const field = (name, label, value, extra = '') =>
    `<label>${esc(label)}<input name="${name}" type="text" required maxlength="60" autocomplete="off" value="${esc(value)}" ${extra} /></label>`;
  const form = (type, title, fields, actions, note = reach) =>
    `<form class="structure-panel" data-structure-form="${type}">
      <p class="structure-title">${esc(title)}</p>${fields}${note}${error}
      <div class="structure-actions">${actions}${cancel}</div>
    </form>`;

  switch (panel.type) {
    case 'rename':
      if (!group) return '';
      return form(
        'rename',
        `Rename ${group.name}`,
        field('name', 'Section name', panel.name ?? group.name),
        save('Save'),
      );
    case 'move':
      if (!group) return '';
      return form(
        'move',
        `Move ${group.name} ${panel.direction < 0 ? 'up' : 'down'}`,
        '',
        save('Save'),
      );
    case 'add-line':
      if (!group) return '';
      return form(
        'add-line',
        `Add line to ${group.name}`,
        field('name', 'Line name', panel.name ?? ''),
        save('Save'),
      );
    case 'kind': {
      if (!group) return '';
      const incomeError = probe(() =>
        changeKind(structuredClone(state), budgetId, month, group.id, 'income'),
      );
      const isIncome = kindOf(group) === 'income';
      const selected = panel.kind ?? kindOf(group);
      const select = `<label>Kind<select name="kind">${kindOptions(selected, { income: !incomeError || isIncome })}</select></label>`;
      const unavailable = incomeError
        ? `<p class="reach">Income is unavailable. ${esc(incomeError.message)}</p>`
        : '';
      return form(
        'kind',
        `Change kind of ${group.name}`,
        select,
        save('Save'),
        unavailable + reach,
      );
    }
    case 'delete-section':
    case 'delete-line': {
      const target = panel.type === 'delete-section' ? group : line;
      if (!target) return '';
      const isLine = panel.type === 'delete-line';
      const title = `Delete ${target.name}`;
      const body = panel.impact ? impactList(state, budgetId, panel.impact) : '';
      let actions;
      if (panel.impact)
        actions = `<button class="button danger" type="submit">Remove them</button>`;
      else if (panel.error) actions = '';
      else
        actions = `<button class="button danger" type="submit">Delete ${isLine ? 'line' : 'section'}</button>`;
      return form(panel.type, title, body, actions);
    }
    case 'amount': {
      if (!line) return '';
      const list = panel.impact
        ? impactList(state, budgetId, panel.impact, 'This makes blank:')
        : '';
      return form(
        'amount',
        `Plan ${line.name} as an amount`,
        list,
        panel.impact ? `<button class="button danger" type="submit">Make them blank</button>` : '',
      );
    }
    case 'percent': {
      if (!line) return '';
      const current = line.rate == null ? '' : String(Number((line.rate * 100).toFixed(2)));
      // A percentage that would replace planned amounts shows them, and confirms with Replace them.
      const replaces = panel.impact
        ? impactList(state, budgetId, panel.impact, 'This replaces:')
        : '';
      return form(
        'percent',
        `Plan ${line.name} as a percentage of income`,
        field(
          'percent',
          'Percent of income',
          panel.percent ?? current,
          'inputmode="decimal" placeholder="10"',
        ) +
          percentSource(state, profile, panel.percent ?? current) +
          replaces,
        panel.impact
          ? `<button class="button danger" type="submit">Replace them</button>`
          : save('Save'),
      );
    }
    case 'average': {
      if (!line) return '';
      const preview = averagePreview(state, budgetId, month, line.id);
      // Counted and skipped months, in month order, each with its actual.
      const rows = [
        ...preview.months.map((m, i) => ({ m, text: money(state, preview.actuals[i]) })),
        ...preview.skipped.map((m) => ({ m, text: 'no actual, skipped' })),
      ]
        .sort((a, b) => (a.m < b.m ? -1 : 1))
        .map(({ m, text }) => `<li>${esc(monthName(m))}: ${esc(text)}</li>`)
        .join('');
      if (preview.average === null)
        return form(
          'average',
          `Plan ${line.name} as an average`,
          `<p class="reach">There are no earlier actuals for ${esc(line.name)} to average.</p>`,
          '',
          '',
        );
      const counted = preview.months.map((m) => monthName(m)).join(', ');
      const note = averageNote(preview);
      return form(
        'average',
        `Plan ${line.name} as an average`,
        `<p class="reach">Average of ${esc(counted)}: <strong class="average-value">${esc(money(state, preview.average))}</strong></p><ul class="impact-list">${rows}</ul>${note ? `<p class="reach average-note">${esc(note)}</p>` : ''}`,
        save(`Use ${esc(money(state, preview.planned))}`),
        '',
      );
    }
    case 'add-section':
      return form(
        'add-section',
        'Add section',
        `${field('name', 'Section name', panel.name ?? '')}<label>Kind<select name="kind">${kindOptions(panel.kind ?? DEFAULT_NEW_KIND, { income: true })}</select></label>`,
        save('Save'),
      );
    default:
      return '';
  }
}

// The line's percentage, shown under the field: "10% of $5,000.00", from the planned income.
function percentSource(state, profile, text) {
  let rate;
  try {
    rate = parsePercent(text);
  } catch {
    return '';
  }
  const income = calculate(profile).income;
  const source =
    income === null
      ? 'Enter this month’s income to see the amount.'
      : `${percentText(rate)} of ${money(state, income)}, which is ${money(state, Math.round(income * rate))}.`;
  return `<p class="reach">${esc(source)}</p>`;
}

export function rowActions(state, group, item, editable) {
  const id = esc(item.id);
  const name = esc(item.name);
  const averaging = ui.panel?.type === 'average' && ui.panel.lineId === item.id;
  const plan =
    editable && kindOf(group) !== 'income'
      ? `<label class="sr-only" for="plan-${id}">Plan ${name} as</label><select id="plan-${id}" class="plan-as${item.rate != null ? ' is-percent' : ''}" data-plan-as="${id}">
          <option value="amount" ${item.rate == null && !averaging ? 'selected' : ''}>Amount</option>
          <option value="percent" ${item.rate != null ? 'selected' : ''}>% of income</option>
          <option value="average" ${averaging ? 'selected' : ''}>Average of last 3 months</option>
        </select>`
      : '';
  return `<div class="row-action-group">${plan}<button class="icon-button delete-item" data-item="${id}" data-delete-line="${id}" aria-label="Delete ${name}">${icon('close')}</button></div>`;
}

export function addSectionArea(state, profile, editable) {
  if (!editable) return '';
  if (ui.panel?.type === 'add-section')
    return `<div class="add-section">${panelHtml(state, profile, ui.panel)}</div>`;
  return `<div class="add-section"><button class="button secondary" id="add-section" type="button">+ Add section</button></div>`;
}

// ---- events ---------------------------------------------------------------------------------

// ctx: { getState, currentProfile, seed, view, commit, render }. Called after every render.
export function bindStructure(ctx) {
  const { getState, commit, render } = ctx;
  seedRef = ctx.seed;

  document.getElementById(NEW_BUDGET)?.addEventListener('click', () => openNewBudget(ctx));
  for (const id of ['profile-select', 'mobile-profile-select']) {
    document.getElementById(id)?.addEventListener('change', (event) => {
      const select = event.currentTarget;
      commit((latest) => {
        latest.selectedProfile = select.value;
      });
      render();
    });
  }

  document.querySelectorAll('[data-rename]').forEach((form) =>
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const name = form.querySelector('input').value;
      commit((latest) => setProfileName(latest, form.dataset.rename, name));
      render();
    }),
  );
  document.querySelectorAll('[data-move-budget]').forEach((button) =>
    button.addEventListener('click', () => {
      const id = button.dataset.moveBudget;
      const direction = Number(button.dataset.direction);
      commit((latest) => reorderBudget(latest, id, direction));
      render();
    }),
  );
  document.querySelectorAll('[data-manage-budget]').forEach((button) =>
    button.addEventListener('click', () => {
      const id = button.dataset.manageBudget;
      ui.budgetPanel = ui.budgetPanel === id ? null : id;
      render();
    }),
  );
  document.querySelectorAll('[data-archive-budget]').forEach((button) =>
    button.addEventListener('click', () => {
      const id = button.dataset.archiveBudget;
      if (attempt(ctx, (latest) => archiveBudget(latest, id)).saved) ui.budgetPanel = null;
      render();
    }),
  );
  document.querySelectorAll('[data-delete-budget]').forEach((form) => {
    const input = form.querySelector('input');
    const button = form.querySelector('button');
    const id = form.dataset.deleteBudget;
    input.addEventListener('input', () => {
      button.disabled = input.value !== budgetName(getState(), id);
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (attempt(ctx, (latest) => deleteBudget(latest, id, input.value, ctx.seed)).saved)
        ui.budgetPanel = null;
      render();
    });
  });
  document.querySelectorAll('[data-restore-budget]').forEach((button) =>
    button.addEventListener('click', () => {
      const id = button.dataset.restoreBudget;
      commit((latest) => unarchiveBudget(latest, id));
      render();
    }),
  );

  document.querySelectorAll('[data-section-menu]').forEach((button) =>
    button.addEventListener('click', () => {
      const id = button.dataset.sectionMenu;
      ui.menu = ui.menu === id ? null : id;
      ui.menuFocus = ui.menu ? 'first' : null;
      ui.panel = null;
      render();
    }),
  );
  // Esc in an open menu, or on its button, closes it and leaves focus on the button.
  document
    .querySelectorAll('.section-menu, [data-section-menu][aria-expanded="true"]')
    .forEach((el) =>
      el.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || !ui.menu) return;
        event.preventDefault();
        event.stopPropagation();
        ui.menuFocus = { button: ui.menu };
        ui.menu = null;
        render();
      }),
    );
  document.querySelectorAll('[data-section-action]').forEach((button) =>
    button.addEventListener('click', () => {
      const action = button.dataset.sectionAction;
      const type = {
        rename: 'rename',
        up: 'move',
        down: 'move',
        'add-line': 'add-line',
        kind: 'kind',
        delete: 'delete-section',
      }[action];
      ui.menu = null;
      ui.panel = { type, sectionId: button.dataset.section, direction: action === 'up' ? -1 : 1 };
      ui.focus = true;
      render();
    }),
  );
  document.querySelectorAll('[data-plan-as]').forEach((select) =>
    select.addEventListener('change', () => {
      const lineId = select.dataset.planAs;
      const state = getState();
      if (select.value === 'percent') {
        const group = ctx.currentProfile().groups.find((g) => g.items.some((i) => i.id === lineId));
        ui.panel = { type: 'percent', sectionId: group?.id, lineId };
        ui.focus = true;
      } else if (select.value === 'average') {
        // The digest is the preview the user is about to approve. Applying checks it again.
        const group = ctx.currentProfile().groups.find((g) => g.items.some((i) => i.id === lineId));
        const preview = averagePreview(state, state.selectedProfile, state.selectedMonth, lineId);
        ui.panel = {
          type: 'average',
          sectionId: group?.id,
          lineId,
          digest: impactDigest(preview),
        };
        ui.focus = true;
      } else {
        // Going back to an amount blanks the plan where the percentage applied, so a refusal
        // with the affected months opens a confirmation instead of saving.
        const group = ctx.currentProfile().groups.find((g) => g.items.some((i) => i.id === lineId));
        const { saved, failure } = attempt(ctx, (latest) =>
          setRate(latest, state.selectedProfile, state.selectedMonth, lineId, null),
        );
        ui.panel = saved
          ? null
          : { type: 'amount', sectionId: group?.id, lineId, ...refusalOf(failure) };
        ui.focus = !saved;
      }
      render();
    }),
  );
  document.querySelectorAll('[data-delete-line]').forEach((button) =>
    button.addEventListener('click', () => {
      const lineId = button.dataset.deleteLine;
      const state = getState();
      const group = ctx.currentProfile().groups.find((g) => g.items.some((i) => i.id === lineId));
      const { saved, failure } = attempt(ctx, (latest) =>
        deleteLine(latest, state.selectedProfile, state.selectedMonth, lineId),
      );
      ui.menu = null;
      ui.panel = saved
        ? null
        : { type: 'delete-line', sectionId: group?.id, lineId, ...refusalOf(failure) };
      render();
    }),
  );

  document.querySelectorAll('[data-structure-form]').forEach((form) =>
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      submitPanel(ctx, form);
    }),
  );
  document.querySelectorAll('[data-structure-cancel]').forEach((button) =>
    button.addEventListener('click', () => {
      ui.panel = null;
      ui.menu = null;
      render();
    }),
  );
  document.getElementById('add-section')?.addEventListener('click', () => {
    ui.panel = { type: 'add-section', kind: DEFAULT_NEW_KIND };
    ui.focus = true;
    render();
  });
  document.getElementById('add-category')?.addEventListener('click', () => openAddDialog(ctx));
  document
    .querySelectorAll('[data-start]')
    .forEach((button) =>
      button.addEventListener('click', () => startAction(ctx, button.dataset.start)),
    );
  document
    .querySelectorAll('[data-start-template]')
    .forEach((button) =>
      button.addEventListener('click', () => startFromStarter(ctx, button.dataset.startTemplate)),
    );

  // Keyboard focus for the section menus. Runs after app.mjs restores focus.
  if (ui.menuFocus) {
    const target =
      ui.menuFocus === 'first'
        ? document.querySelector('.section-menu .section-menu-item:not(:disabled)')
        : document.getElementById(`section-menu-${ui.menuFocus.button}`);
    ui.menuFocus = null;
    requestAnimationFrame(() => target?.focus());
  }
  // Focus the first field of a form just opened or refused. Runs after app.mjs restores focus.
  if (ui.focus) {
    ui.focus = false;
    requestAnimationFrame(() =>
      document.querySelector('[data-structure-form] input, [data-structure-form] select')?.focus(),
    );
  }
}

// What a refused change leaves on its form: the message, the impact to review, and the digest of
// that impact. The confirm button sends the digest back, so a list that changed is refused.
function refusalOf(failure) {
  const impact = failure.impact ?? null;
  return { error: failure.message, impact, digest: impact ? impactDigest(impact) : null };
}

function submitPanel(ctx, form) {
  const panel = ui.panel;
  if (!panel) return;
  if (form.dataset.structureForm === 'average') return submitAverage(ctx, panel);
  const state = ctx.getState();
  const b = state.selectedProfile;
  const m = state.selectedMonth;
  const value = (name) => form.querySelector(`[name="${name}"]`)?.value ?? '';
  let change;
  switch (form.dataset.structureForm) {
    case 'rename':
      panel.name = value('name');
      change = (s) => renameSection(s, b, m, panel.sectionId, panel.name);
      break;
    case 'move':
      change = (s) => moveSection(s, b, m, panel.sectionId, panel.direction);
      break;
    case 'add-line':
      panel.name = value('name');
      change = (s) => addLine(s, b, m, panel.sectionId, { name: panel.name });
      break;
    case 'kind':
      panel.kind = value('kind');
      change = (s) => changeKind(s, b, m, panel.sectionId, panel.kind);
      break;
    case 'delete-section':
      change = (s) => deleteSection(s, b, m, panel.sectionId, { confirmed: panel.digest });
      break;
    case 'delete-line':
      change = (s) => deleteLine(s, b, m, panel.lineId, { confirmed: panel.digest });
      break;
    case 'amount':
      change = (s) => setRate(s, b, m, panel.lineId, null, { confirmed: panel.digest });
      break;
    case 'percent':
      panel.percent = value('percent');
      change = (s) =>
        setRate(s, b, m, panel.lineId, parsePercent(panel.percent), { confirmed: panel.digest });
      break;
    case 'add-section':
      panel.name = value('name');
      panel.kind = value('kind');
      change = (s) => addSection(s, b, m, { name: panel.name, kind: panel.kind });
      break;
    default:
      return;
  }
  const { saved, failure } = attempt(ctx, change);
  if (saved) {
    ui.panel = null;
  } else {
    Object.assign(panel, refusalOf(failure));
    ui.focus = true;
  }
  ctx.render();
}

// Applies the average the user saw. If the actuals changed since, nothing is applied: the form
// shows the new average and asks again.
function submitAverage(ctx, panel) {
  const state = ctx.getState();
  const b = state.selectedProfile;
  const m = state.selectedMonth;
  const digest = impactDigest(averagePreview(state, b, m, panel.lineId));
  if (digest !== panel.digest) {
    panel.digest = digest;
    panel.error = 'The actuals changed since you saw this average. Review it again.';
    ctx.render();
    return;
  }
  const { saved, failure } = attempt(ctx, (latest) => applyAverage(latest, b, m, panel.lineId));
  if (saved) ui.panel = null;
  else panel.error = failure.message;
  ctx.render();
}

// ---- starting a month (PRD F9) ---------------------------------------------------------------

// Starter templates load once. `resolved` keeps the loaded ones for synchronous rendering.
const starterLoads = new Map();
const resolved = new Map();
function starter(id) {
  if (!starterLoads.has(id))
    starterLoads.set(
      id,
      loadTemplate(id).then(
        (template) => {
          resolved.set(id, template);
          return template;
        },
        (error) => {
          starterLoads.delete(id);
          throw error;
        },
      ),
    );
  return starterLoads.get(id);
}

// "Start blank" hides the banner for one month. It is kept in memory only, so a reload shows it.
const dismissedBlank = new Set();

// The empty-month banner on the Budget screen (APP_FLOW "Starting a new month"). Shown only when
// the month has no amounts, entries or marks. Returns '' when it is not shown.
export function startBannerArea(state, profile, editable) {
  const budgetId = state.selectedProfile;
  const month = state.selectedMonth;
  if (!editable || !monthIsEmpty(profile) || dismissedBlank.has(`${budgetId}|${month}`)) return '';
  const previous = Object.keys(state.months)
    .filter((key) => key.split('|')[1] === budgetId && key.slice(0, 7) < month)
    .map((key) => key.slice(0, 7))
    .sort()
    .at(-1);
  const error = ui.bannerError
    ? `<p class="structure-error" role="alert">${esc(ui.bannerError)}</p>`
    : '';
  const copy = previous
    ? `Copy the planned amounts from ${monthName(previous)}, or start from a starter.`
    : 'Start from a starter, or leave it blank.';
  let body;
  if (ui.banner === 'loading') body = '<p class="reach" role="status">Loading the starters…</p>';
  else if (ui.banner === 'template')
    body = `<div class="starter-choices">${TEMPLATE_IDS.map((id) => {
      const t = resolved.get(id);
      return `<button class="starter-choice" type="button" data-start-template="${esc(id)}"><strong>${esc(t?.name ?? id)}</strong><span class="reach">${esc(t?.summary ?? '')}</span></button>`;
    }).join('')}<button class="text-button" type="button" data-start="close">Cancel</button></div>`;
  else
    body = `<div class="start-actions">${
      previous
        ? '<button class="button primary" type="button" data-start="last">Start from last month</button>'
        : ''
    }<button class="button secondary" type="button" data-start="template">Use a starter template</button><button class="text-button" type="button" data-start="blank">Start blank</button></div>`;
  return `<section class="start-banner" aria-label="Empty month">
    <p class="start-title">This month is empty.</p>
    <p class="reach">${esc(copy)}</p>${error}${body}
  </section>`;
}

function startAction(ctx, action) {
  const state = ctx.getState();
  const b = state.selectedProfile;
  const m = state.selectedMonth;
  ui.bannerError = null;
  if (action === 'blank') {
    dismissedBlank.add(`${b}|${m}`);
    ui.banner = null;
  } else if (action === 'close') {
    ui.banner = null;
  } else if (action === 'template') {
    ui.banner = 'loading';
    ctx.render();
    Promise.all(TEMPLATE_IDS.map(starter)).then(
      () => {
        ui.banner = 'template';
        ctx.render();
      },
      (error) => {
        ui.banner = null;
        ui.bannerError = error.message;
        ctx.render();
      },
    );
    return;
  } else {
    const { failure } = attempt(ctx, (latest) => startFromLastMonth(latest, b, m));
    if (failure) ui.bannerError = failure.message;
  }
  ctx.render();
}

function startFromStarter(ctx, id) {
  const state = ctx.getState();
  const b = state.selectedProfile;
  const m = state.selectedMonth;
  ui.bannerError = null;
  starter(id).then(
    (template) => {
      const { failure } = attempt(ctx, (latest) => startFromTemplate(latest, b, m, template));
      if (failure) ui.bannerError = failure.message;
      ui.banner = null;
      ctx.render();
    },
    (error) => {
      ui.bannerError = error.message;
      ctx.render();
    },
  );
}

// ---- dialogs ---------------------------------------------------------------------------------

function showDialog(html) {
  const dialog = document.createElement('dialog');
  dialog.className = 'category-dialog';
  dialog.innerHTML = html;
  document.body.append(dialog);
  dialog.showModal();
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.querySelectorAll('.cancel-dialog, .close-dialog').forEach((button) =>
    button.addEventListener('click', (event) => {
      event.preventDefault();
      dialog.close();
    }),
  );
  return dialog;
}

function showDialogError(dialog, message) {
  let alert = dialog.querySelector('[role=alert]');
  if (!alert) {
    alert = document.createElement('p');
    alert.setAttribute('role', 'alert');
    dialog.querySelector('form').append(alert);
  }
  alert.textContent = message;
}

// New budget…: name, and the sections it starts with. Amounts are always blank. The four starter
// templates are listed with their summaries, so they load before the dialog opens.
async function openNewBudget(ctx) {
  const state = ctx.getState();
  const current = budgetName(state, state.selectedProfile);
  let starters = [];
  let startersError = '';
  try {
    starters = await Promise.all(TEMPLATE_IDS.map(starter));
  } catch (error) {
    startersError = `<p class="reach" role="alert">${esc(error.message)}</p>`;
  }
  const choices = starters
    .map(
      (t) =>
        `<label class="choice with-summary"><input type="radio" name="template" value="${esc(t.id)}" /><span><strong>${esc(t.name)}</strong> <span class="reach">${esc(t.summary)}</span></span></label>`,
    )
    .join('');
  const dialog = showDialog(`<form method="dialog" id="budget-form">
    <div class="dialog-heading">
      <div><h2>New budget</h2></div>
      <button type="button" class="icon-button close-dialog" aria-label="Close">${icon('close')}</button>
    </div>
    <label>Name<input name="name" required maxlength="100" autocomplete="off" /></label>
    <fieldset class="start-with">
      <legend>Start with</legend>
      <label class="choice"><input type="radio" name="template" value="standard" checked /> Standard sections</label>
      <label class="choice"><input type="radio" name="template" value="copy" /> A copy of ${esc(current)}’s sections</label>
      ${choices}
      ${startersError}
    </fieldset>
    <div class="dialog-actions">
      <button type="button" class="button secondary cancel-dialog">Cancel</button>
      <button class="button primary" type="submit">Create budget</button>
    </div>
  </form>`);
  dialog.querySelector('form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const name = String(new FormData(form).get('name')).trim();
    const choice = String(new FormData(form).get('template'));
    let template;
    if (choice === 'copy') template = { groups: blankGroups(ctx.currentProfile().groups) };
    else if (choice === 'standard') template = { groups: blankGroups(ctx.seed.profiles[0].groups) };
    else {
      try {
        template = templateStructure(await starter(choice));
      } catch (error) {
        return showDialogError(dialog, error.message);
      }
    }
    const { saved, failure } = attempt(ctx, (latest) => createBudget(latest, { name, template }));
    if (!saved) return showDialogError(dialog, failure.message);
    dialog.close();
    ctx.render();
  });
}

// Add category, or Add bill on the Bills screen. The section list is the selected month's.
function openAddDialog(ctx) {
  const bill = ctx.view === 'bills';
  const groups = ctx.currentProfile().groups.filter((g) => !bill || kindOf(g) !== 'income');
  const state = ctx.getState();
  const accounts = (state.accounts ?? []).filter((a) => a.profile === state.selectedProfile);
  const preset = bill ? groups.find((g) => kindOf(g) === 'bills')?.id : groups[0]?.id;
  const dialog = showDialog(`<form method="dialog" id="category-form">
    <div class="dialog-heading">
      <div><h2>Add ${bill ? 'bill' : 'category'}</h2></div>
      <button type="button" class="icon-button close-dialog" aria-label="Close">${icon('close')}</button>
    </div>
    ${
      bill
        ? `<label>Commitment<select name="commitment"><option value="">Other bill</option>
      <option>Loan repayment</option><option>EMI (monthly instalment)</option><option>Charitable giving</option><option>Family support</option><option>Insurance premium</option>
    </select></label>`
        : ''
    }
    <label>${bill ? 'Bill' : 'Category'} name<input name="name" required maxlength="60" autocomplete="off" /></label>
    <label>Section<select name="group">
      ${groups.map((g) => `<option value="${esc(g.id)}" ${g.id === preset ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}
    </select></label>
    <label>Due day <span class="optional">${bill ? '' : '(optional)'}</span><input name="dueDay" ${bill ? 'required' : ''} type="number" min="1" max="31" placeholder="—" /></label>
    ${
      bill
        ? `<label>Payment amount<input name="amount" inputmode="decimal" placeholder="Optional"></label>
    <label>Pay from<select name="accountId"><option value="">Choose later</option>${accounts.map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}</select></label>
    <label>Repeat from ${esc(state.selectedMonth)}<select name="repeat"><option value="1">Monthly</option><option value="3">Quarterly</option><option value="6">Every six months</option><option value="12">Yearly</option><option value="0">Once</option></select></label>
    <label>Last payment month (optional)<input type="month" name="endMonth" min="${esc(state.selectedMonth)}" max="2099-12"></label>
    ${reminderSelect(3)}<small>For a loan or EMI, enter the instalment due and the final payment month. Interest is not calculated. Add an account and amount for Before payday.</small>`
        : ''
    }
    <div class="dialog-actions">
      <button type="button" class="button secondary cancel-dialog">Cancel</button>
      <button class="button primary" type="submit">Add ${bill ? 'bill' : 'category'}</button>
    </div>
  </form>`);
  if (bill) {
    const fields = dialog.querySelector('#category-form').elements;
    let previous = '';
    fields.commitment.onchange = () => {
      const value = fields.commitment.value;
      if (!fields.name.value || fields.name.value === previous) fields.name.value = value;
      previous = value;
      const kind = /^(Loan|EMI)/.test(value) ? 'debt' : 'bills';
      fields.group.value =
        groups.find((g) => kindOf(g) === kind)?.id ?? preset ?? groups[0]?.id ?? '';
    };
    fields.repeat.onchange = () => {
      fields.endMonth.disabled = fields.repeat.value === '0';
    };
  }
  dialog.querySelector('#category-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    const name = String(fd.get('name')).trim();
    const groupId = String(fd.get('group'));
    const dayText = String(fd.get('dueDay')).trim();
    const day = dayText ? Number(dayText) : null;
    if (!name || (day != null && (!Number.isInteger(day) || day < 1 || day > 31))) return;
    const state = ctx.getState();
    const budgetId = state.selectedProfile;
    const month = state.selectedMonth;
    const { saved, failure } = attempt(ctx, (latest) => {
      const id = addLine(latest, budgetId, month, groupId, { name });
      // The due day belongs to the line in the selected month only, as before.
      const line = latest.months[`${month}|${budgetId}`].groups
        .flatMap((g) => g.items)
        .find((i) => i.id === id);
      line.dueDay = day;
      if (bill) {
        const amount = parseMoney(String(fd.get('amount') ?? ''), latest.currency);
        if (amount === 0) throw Error('Use a positive amount or leave it blank.');
        const accountId = String(fd.get('accountId') ?? '');
        const interval = Number(fd.get('repeat'));
        const endMonth = interval ? fd.get('endMonth') : month;
        if (endMonth && endMonth < month)
          throw Error('The last payment cannot be before the first.');
        const first = Number(month.slice(-2));
        const active = Array.from({ length: 12 }, (_, i) => i + 1).filter((n) =>
          interval ? (n - first) % interval === 0 : n === first,
        );
        if (amount != null) line.planned = amount;
        (latest.schedules ??= []).push({
          profile: budgetId,
          itemId: id,
          day,
          active,
          startMonth: month,
          ...(endMonth ? { endMonth } : {}),
          ...(amount != null ? { amount } : {}),
          ...(accountId ? { accountId } : {}),
          ...(fd.get('reminderDays') !== ''
            ? { reminderDays: Number(fd.get('reminderDays')) }
            : {}),
        });
      }
    });
    if (!saved) return showDialogError(dialog, failure.message);
    dialog.close();
    ctx.render();
  });
}
