// Section and line structure rules for one budget (TRD F1, "Where structure lives" and
// "Kinds and the income boundary"). Pure state mutations, called inside commitState.
//
// Every edit applies to the open months of one budget from `from` onward that contain the
// section or line. Earlier months and closed months are never touched, so history stays true
// and assertClosedUnchanged keeps passing. Validation runs before any mutation, so a refused
// edit leaves the state exactly as it was.
import { kindOf, parts } from './ledger.mjs';

export const KINDS = ['income', 'adjustments', 'bills', 'debt', 'business', 'living', 'savings'];

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
const MAX_SECTIONS = 20;
const MAX_LINES = 1000;

// One item of an impact list in words: its planned amount, its actual and its percentage, so a
// confirmation never hides an amount it removes. `money` formats cents.
export function describeAmount(a, money) {
  const parts = [];
  if (a.planned != null) parts.push(`${money(a.planned)} planned`);
  if (a.actual != null) parts.push(`${money(a.actual)} actual`);
  if (a.rate != null)
    parts.push(`${Number((a.rate * 100).toFixed(2)).toLocaleString()}% of income`);
  return `${a.lineName} in ${monthName(a.month)} (${parts.join(', ')})`;
}

export function monthName(month) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!match) throw new Error('Choose a month.');
  return `${MONTH_NAMES[Number(match[2]) - 1]} ${match[1]}`;
}

function previousMonth(month) {
  const [year, number] = month.split('-').map(Number);
  if (number === 1) return `${year - 1}-12`;
  return `${year}-${String(number - 1).padStart(2, '0')}`;
}

// Every month of one budget, in month order: { key, month, profile }.
function budgetMonths(state, budgetId) {
  return Object.keys(state.months)
    .filter((key) => key.split('|')[1] === budgetId)
    .sort()
    .map((key) => ({ key, month: key.slice(0, 7), profile: state.months[key] }));
}

// Scope: sorted month keys ('YYYY-MM|budget') that an edit from `from` touches.
export function scope(state, budgetId, from, { sectionId, lineId } = {}) {
  return budgetMonths(state, budgetId)
    .filter(
      ({ month, profile }) =>
        month >= from &&
        !profile.closed &&
        (!sectionId || findGroup(profile, sectionId)) &&
        (!lineId || findItem(profile, lineId)),
    )
    .map(({ key }) => key);
}

function requireOpen(keys, from) {
  if (keys.length === 0)
    throw new Error(`There are no open months from ${monthName(from)} onward.`);
  return keys;
}

// The reach sentence shown above the structure editor.
export function reachText(state, budgetId, from) {
  const budget = budgetMonths(state, budgetId);
  const earlier = budget.some(({ month }) => month < from);
  const closed = budget.some(({ profile }) => profile.closed);
  const first = `Applies to ${monthName(from)} and later open months.`;
  if (!earlier && !closed) return first;
  if (earlier && closed)
    return `${first} ${monthName(previousMonth(from))} and closed months keep their sections.`;
  if (earlier) return `${first} ${monthName(previousMonth(from))} keeps its sections.`;
  return `${first} Closed months keep their sections.`;
}

export function addSection(state, budgetId, from, { name, kind, ids = () => randomId('s-') } = {}) {
  const label = cleanName(name);
  assertKind(kind);
  const keys = requireOpen(scope(state, budgetId, from), from);
  for (const key of keys) {
    const profile = state.months[key];
    if (profile.groups.length >= MAX_SECTIONS)
      throw new Error('A budget can have up to 20 sections.');
    assertSectionName(profile, label, null);
  }
  const id = freshId(ids, takenIds(state, budgetId, 'groups'));
  for (const key of keys) state.months[key].groups.push({ id, name: label, kind, items: [] });
  return id;
}

export function renameSection(state, budgetId, from, sectionId, name) {
  const label = cleanName(name);
  const keys = requireOpen(scope(state, budgetId, from, { sectionId }), from);
  for (const key of keys) assertSectionName(state.months[key], label, sectionId);
  for (const key of keys) findGroup(state.months[key], sectionId).name = label;
}

export function moveSection(state, budgetId, from, sectionId, direction) {
  if (direction !== -1 && direction !== 1) throw new Error('Move a section up or down.');
  const keys = requireOpen(scope(state, budgetId, from, { sectionId }), from);
  for (const key of keys) {
    const groups = state.months[key].groups;
    const index = groups.findIndex((g) => g.id === sectionId);
    const target = index + direction;
    if (target < 0 || target >= groups.length) continue;
    [groups[index], groups[target]] = [groups[target], groups[index]];
  }
}

export function changeKind(state, budgetId, from, sectionId, kind) {
  assertKind(kind);
  const keys = requireOpen(scope(state, budgetId, from, { sectionId }), from);
  const budget = budgetMonths(state, budgetId);

  // A section's kind in each scope month decides whether it is income there.
  for (const key of keys) {
    const profile = state.months[key];
    const isIncome = kindOf(findGroup(profile, sectionId)) === 'income';
    if (
      isIncome &&
      kind !== 'income' &&
      profile.groups.filter((g) => kindOf(g) === 'income').length === 1
    )
      throw new Error('Every month needs an income section.');
  }

  // Income holds amounts only: a percentage or a savings line has no place in it.
  if (kind === 'income')
    for (const key of keys)
      for (const item of findGroup(state.months[key], sectionId).items) {
        if (item.rate !== null)
          throw new Error(
            `“${item.name}” is planned as a percentage, so this section can’t become Income. Set it back to an amount first.`,
          );
        if (item.countsAs !== null)
          throw new Error(`“${item.name}” counts as savings, so this section can’t become Income.`);
      }

  const lineIds = new Set();
  for (const { profile } of budget) {
    const group = findGroup(profile, sectionId);
    if (group) for (const item of group.items) lineIds.add(item.id);
  }

  const crossesIncome = keys.some(
    (key) => (kindOf(findGroup(state.months[key], sectionId)) === 'income') !== (kind === 'income'),
  );
  if (crossesIncome) assertIncomeBoundary(state, budgetId, budget, sectionId, lineIds, kind);

  // A tracker's kind must keep matching its line's section kind.
  for (const goal of state.goals ?? [])
    if (goal.profile === budgetId && lineIds.has(goal.itemId) && goal.kind !== kind)
      throw new Error(`“${goal.name}” tracks a line in this section. Remove the tracker first.`);

  for (const key of keys) findGroup(state.months[key], sectionId).kind = kind;
}

// Moving a section into or out of Income changes how account balances take its sign, so
// any use of its lines in the whole budget blocks the change.
function assertIncomeBoundary(state, budgetId, budget, sectionId, lineIds, kind) {
  const refuse = (use) => new Error(`${use}, so it can’t move into or out of Income.`);
  for (const { month, profile } of budget)
    if (touchesAny(profile, lineIds))
      throw refuse(`Entries in ${monthName(month)} use this section`);
  for (const { month, profile } of budget)
    if (profile.closed && findGroup(profile, sectionId))
      throw refuse(`${monthName(month)} is closed and uses this section`);
  for (const goal of state.goals ?? [])
    if (goal.profile === budgetId && lineIds.has(goal.itemId))
      throw new Error(
        `“${goal.name}” tracks a line in this section, so it can’t move into or out of Income. Remove the tracker first.`,
      );
}

export function addLine(
  state,
  budgetId,
  from,
  sectionId,
  { name, ids = () => randomId('l-') } = {},
) {
  const label = cleanName(name);
  const keys = requireOpen(scope(state, budgetId, from, { sectionId }), from);
  for (const key of keys) {
    const count = state.months[key].groups.reduce((sum, g) => sum + g.items.length, 0);
    if (count >= MAX_LINES) throw new Error('A month can have up to 1000 lines.');
  }
  const id = freshId(ids, takenIds(state, budgetId, 'items'));
  for (const key of keys)
    findGroup(state.months[key], sectionId).items.push({
      id,
      name: label,
      planned: null,
      actual: null,
      rate: null,
      dueDay: null,
      source: null,
      formula: null,
      countsAs: null,
    });
  return id;
}

export function renameLine(state, budgetId, from, lineId, name) {
  const label = cleanName(name);
  const keys = requireOpen(scope(state, budgetId, from, { lineId }), from);
  for (const key of keys) findItem(state.months[key], lineId).name = label;
}

export function setRate(state, budgetId, from, lineId, rate, { confirmed } = {}) {
  if (
    rate !== null &&
    !(typeof rate === 'number' && Number.isFinite(rate) && rate >= 0 && rate <= 1)
  )
    throw new Error('Enter a percentage from 0% to 100%.');
  const keys = requireOpen(scope(state, budgetId, from, { lineId }), from);
  for (const key of keys)
    if (kindOf(groupOfItem(state.months[key], lineId)) === 'income')
      throw new Error('Income lines are entered as amounts, not percentages.');

  // The planned amounts a percentage replaces, listed before anything changes.
  const cleared = [];
  for (const key of keys) {
    const item = findItem(state.months[key], lineId);
    if (item.planned != null)
      cleared.push({
        month: key.slice(0, 7),
        lineId,
        lineName: item.name,
        planned: item.planned,
      });
  }
  if (rate !== null)
    assertConfirmed(
      { amounts: cleared },
      confirmed,
      cleared.length > 0,
      'Confirm the planned amounts that will be replaced by the percentage.',
    );
  // Turning a percentage back into an amount leaves each affected month's plan blank, so those
  // months are listed and confirmed first, like any other removal.
  if (rate === null) {
    const ending = [];
    for (const key of keys) {
      const item = findItem(state.months[key], lineId);
      if (item.rate != null)
        ending.push({
          month: key.slice(0, 7),
          lineId,
          lineName: item.name,
          planned: null,
          actual: item.actual,
          rate: item.rate,
        });
    }
    assertConfirmed(
      { amounts: ending },
      confirmed,
      ending.length > 0,
      'Confirm the percentage lines that will become blank amounts.',
    );
  }

  for (const key of keys) {
    const item = findItem(state.months[key], lineId);
    item.rate = rate;
    if (rate !== null) item.planned = null;
  }
}

// What a delete would remove. Pure: returns records by reference from `state`.
export function deleteImpact(state, budgetId, from, target = {}) {
  const keys = scope(state, budgetId, from, target);
  const blocked = [];
  const amounts = [];
  const targeted = new Set();
  for (const key of keys) {
    const profile = state.months[key];
    const month = key.slice(0, 7);
    const lines = targetLines(profile, target);
    const ids = new Set(lines.map(({ item }) => item.id));
    for (const id of ids) targeted.add(id);
    if (touchesAny(profile, ids)) blocked.push({ month, reason: 'entries' });
    else if ((profile.paid ?? []).some((id) => ids.has(id)))
      blocked.push({ month, reason: 'paid' });
    if (target.sectionId) {
      const group = findGroup(profile, target.sectionId);
      const incomeSections = profile.groups.filter((g) => kindOf(g) === 'income');
      if (kindOf(group) === 'income' && incomeSections.length === 1)
        blocked.push({ month, reason: 'last income section' });
    }
    for (const { item } of lines)
      if (item.planned != null || item.actual != null || item.rate != null)
        amounts.push({
          month,
          lineId: item.id,
          lineName: item.name,
          planned: item.planned,
          actual: item.actual,
          // A percentage line has no amount yet, but deleting it still needs confirming.
          ...(item.rate != null ? { rate: item.rate } : {}),
        });
  }

  // Keep references if the line survives in history or outside the deleted section.
  const surviving = new Set();
  const affected = new Set(keys);
  for (const { key, profile } of budgetMonths(state, budgetId)) {
    const removed = new Set(
      affected.has(key) ? targetLines(profile, target).map(({ item }) => item.id) : [],
    );
    for (const group of profile.groups)
      for (const item of group.items) if (!removed.has(item.id)) surviving.add(item.id);
  }
  const gone = new Set([...targeted].filter((id) => !surviving.has(id)));

  return {
    blocked,
    amounts,
    goals: (state.goals ?? []).filter((g) => g.profile === budgetId && gone.has(g.itemId)),
    schedules: (state.schedules ?? []).filter((s) => s.profile === budgetId && gone.has(s.itemId)),
    rules: (state.rules ?? []).filter((r) => r.budgetId === budgetId && gone.has(r.itemId)),
    linePreferences: (state.linePreferences ?? []).filter(
      (r) => r.profile === budgetId && gone.has(r.item),
    ),
  };
}

export function deleteSection(state, budgetId, from, sectionId, { confirmed } = {}) {
  removeStructure(state, budgetId, from, { sectionId }, confirmed);
}

export function deleteLine(state, budgetId, from, lineId, { confirmed } = {}) {
  removeStructure(state, budgetId, from, { lineId }, confirmed);
}

function removeStructure(state, budgetId, from, target, confirmed) {
  const keys = requireOpen(scope(state, budgetId, from, target), from);
  const impact = deleteImpact(state, budgetId, from, target);
  if (impact.blocked.some((b) => b.reason === 'last income section'))
    throw new Error('Every month needs an income section.');
  if (impact.blocked.length) {
    const months = [...new Set(impact.blocked.map((b) => monthName(b.month)))];
    throw new Error(`Move or remove the entries and paid marks first: ${months.join(', ')}`);
  }
  const removing = [impact.amounts, impact.goals, impact.schedules, impact.rules, impact.linePreferences]
    .some((list) => list.length > 0);
  assertConfirmed(
    impact,
    confirmed,
    removing,
    'Confirm the listed items before removing them.',
  );

  for (const key of keys) {
    const profile = state.months[key];
    const ids = new Set(targetLines(profile, target).map(({ item }) => item.id));
    if (target.sectionId) profile.groups = profile.groups.filter((g) => g.id !== target.sectionId);
    else
      for (const group of profile.groups) group.items = group.items.filter((i) => !ids.has(i.id));
    if (profile.paid) profile.paid = profile.paid.filter((id) => !ids.has(id));
    if (profile.autoPaid) profile.autoPaid = profile.autoPaid.filter((id) => !ids.has(id));
  }
  if (state.goals) state.goals = state.goals.filter((g) => !impact.goals.includes(g));
  if (state.schedules)
    state.schedules = state.schedules.filter((s) => !impact.schedules.includes(s));
  if (state.rules) state.rules = state.rules.filter((r) => !impact.rules.includes(r));
  if (impact.linePreferences.length) {
    const removed = new Set(impact.linePreferences);
    state.linePreferences = state.linePreferences.filter((r) => !removed.has(r));
  }
}

// A confirmation is either true (tests and old callers) or the digest of the impact the user
// saw. The digest is sorted-key JSON, so the same impact always gives the same text.
export function impactDigest(impact) {
  return JSON.stringify(sortKeys(impact));
}

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, sortKeys(value[key])]),
    );
  return value;
}

// Refuses a confirmation that does not match the impact now. A string digest must match even
// when nothing needs confirming; `needed` says whether this edit removes or replaces anything.
function assertConfirmed(impact, confirmed, needed, message) {
  if (typeof confirmed === 'string' && confirmed !== impactDigest(impact)) {
    const error = new Error('Something changed since you confirmed. Review the list again.');
    error.impact = impact;
    throw error;
  }
  if (needed && confirmed !== true && typeof confirmed !== 'string') {
    const error = new Error(message);
    error.impact = impact;
    throw error;
  }
}

// ---- helpers -------------------------------------------------------------------------------

function findGroup(profile, sectionId) {
  return profile.groups.find((g) => g.id === sectionId);
}

function findItem(profile, lineId) {
  for (const group of profile.groups) {
    const item = group.items.find((i) => i.id === lineId);
    if (item) return item;
  }
  return undefined;
}

function groupOfItem(profile, lineId) {
  return profile.groups.find((g) => g.items.some((i) => i.id === lineId));
}

// The lines an edit or delete targets in one month: every line of a section, or one line.
function targetLines(profile, { sectionId, lineId }) {
  const found = [];
  for (const group of profile.groups) {
    if (sectionId) {
      if (group.id === sectionId) for (const item of group.items) found.push({ group, item });
    } else {
      for (const item of group.items) if (item.id === lineId) found.push({ group, item });
    }
  }
  return found;
}

// True when an entry (or a split part) in the month uses one of the line IDs.
function touchesAny(profile, ids) {
  return (profile.transactions ?? []).some((t) => parts(t).some((part) => ids.has(part.itemId)));
}

function cleanName(name) {
  const text = typeof name === 'string' ? name.trim() : '';
  if (text.length < 1 || text.length > 60) throw new Error('Enter a name up to 60 characters.');
  return text;
}

function assertKind(kind) {
  if (!KINDS.includes(kind)) throw new Error('Choose a section kind.');
}

function assertSectionName(profile, label, exceptId) {
  const wanted = label.toLowerCase();
  if (profile.groups.some((g) => g.id !== exceptId && g.name.toLowerCase() === wanted))
    throw new Error('A section with that name already exists.');
}

// Every section ID or line ID used anywhere in the budget, so a new ID never collides.
function takenIds(state, budgetId, field) {
  const taken = new Set();
  for (const { profile } of budgetMonths(state, budgetId))
    for (const group of profile.groups) {
      if (field === 'groups') taken.add(group.id);
      else for (const item of group.items) taken.add(item.id);
    }
  return taken;
}

function freshId(next, taken) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const id = next();
    if (!taken.has(id)) return id;
  }
  throw new Error('Could not make a new id.');
}

// Eight characters from [a-z0-9], unbiased (bytes 252 and above are rejected).
function randomId(prefix) {
  let out = '';
  while (out.length < 8) {
    for (const byte of crypto.getRandomValues(new Uint8Array(16)))
      if (byte < 252 && out.length < 8) out += ID_CHARS[byte % 36];
  }
  return prefix + out;
}
