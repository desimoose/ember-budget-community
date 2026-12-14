import { createState } from './core.mjs';
import { canonical, NewerVersionError, UpgradeCheckError, readAnyVersion } from './schema.mjs';

export const STORAGE_KEY = 'ember-budget-v1';

// `upgrade` exists so tests can run a buggy migration. Production callers never pass it.
export function loadState(storage, seed, { upgrade } = {}) {
  const raw = storage.getItem(STORAGE_KEY);
  if (raw === null)
    return { state: createState(seed), raw, persistenceBlocked: false, needsUpgrade: false };

  try {
    const read = readAnyVersion(raw, { upgrade });
    return {
      state: read.state,
      raw,
      persistenceBlocked: read.from < 2,
      needsUpgrade: read.from === 1,
    };
  } catch (error) {
    // A version 1 ledger that fails its upgrade check is intact. It is not damaged: nothing is
    // saved, and start() shows the upgrade-failed panel.
    if (error instanceof UpgradeCheckError)
      return {
        state: createState(seed),
        raw,
        persistenceBlocked: true,
        error,
        newer: false,
        upgradeFailed: true,
      };
    return {
      state: createState(seed),
      raw,
      persistenceBlocked: true,
      error,
      newer: error instanceof NewerVersionError,
    };
  }
}

// Nothing may be saved until the stored text is version 2 or 3. This stops a save from writing
// over a version 1 save before its upgrade has run.
export function readFreshState(storage, seed) {
  const raw = storage.getItem(STORAGE_KEY);
  if (raw === null) return createState(seed);
  const read = readAnyVersion(raw);
  if (read.from < 2) throw new Error('Ember has not finished updating your budgets. Reload Ember.');
  return read.state;
}

// The only place that saves the version 1 to version 2 upgrade. Order matters:
// 1. read the stored text, 2. pin a recovery copy of the exact original text,
// 3. check the copy is really there, 4. check the other tab did not change the text,
// 5. check the new text round trips, 6. save with a compare, 7. read back.
// `pin` is async (raw) => boolean. Any throw leaves the store unchanged.
export async function upgradeStored(store, pin) {
  const raw = store.getItem(STORAGE_KEY);
  if (raw === null) return { upgraded: false };
  const read = readAnyVersion(raw);
  if (read.from >= 2) return { upgraded: false, state: read.state };
  if ((await pin(raw)) !== true)
    throw Error(
      "Ember couldn't keep a copy from before the update, so it didn't update. Nothing was changed.",
    );
  if (store.getItem(STORAGE_KEY) !== raw)
    throw Error('Your budget changed in another tab. Reload Ember.');
  const text = JSON.stringify(read.state);
  const again = readAnyVersion(text);
  if (again.from < 2 || canonical(again.state) !== canonical(read.state))
    throw Error('Upgrade check failed: saved text');
  try {
    store.setItem(STORAGE_KEY, text, raw);
  } catch (error) {
    if (error?.name === 'QuotaExceededError')
      throw Error(
        "There isn't enough storage space on this device to update your budgets. Nothing was changed. Download your data, free some space, then reload Ember.",
      );
    throw error;
  }
  if (store.getItem(STORAGE_KEY) !== text) throw Error('Upgrade check failed: saved text');
  return { upgraded: true, state: read.state };
}

export function setProfileName(state, budgetId, name) {
  const budget = state.budgets.find((b) => b.id === budgetId);
  if (!budget) throw new Error('Unknown profile.');
  const cleanName = String(name).trim();
  if (!cleanName || cleanName.length > 100) throw new Error('Enter a name up to 100 characters.');
  budget.name = cleanName;
  for (const [key, profile] of Object.entries(state.months)) {
    if (key.endsWith(`|${budgetId}`)) profile.name = cleanName;
  }
}

const BUDGET_LIMIT = 12;
const BASE36 = 'abcdefghijklmnopqrstuvwxyz0123456789';

// Eight characters from [a-z0-9]. Bytes at 252 and above are skipped so no character is favoured.
function randomSuffix() {
  let out = '';
  while (out.length < 8) {
    const [byte] = crypto.getRandomValues(new Uint8Array(1));
    if (byte < 252) out += BASE36[byte % 36];
  }
  return out;
}

function findBudget(state, id) {
  const budget = state.budgets.find((b) => b.id === id);
  if (!budget) throw new Error('Unknown profile.');
  return budget;
}

function monthsOf(state, id) {
  return Object.entries(state.months)
    .filter(([key]) => key.split('|')[1] === id)
    .map(([, month]) => month);
}

// `template` is { groups } with every amount blank, or null. `ids` returns the eight characters
// after "b-" and exists so tests can fix the id.
export function createBudget(state, { name, template = null, ids = randomSuffix }) {
  if (state.budgets.length >= BUDGET_LIMIT) throw new Error('You can have up to 12 budgets.');
  const cleanName = typeof name === 'string' ? name.trim() : '';
  if (!cleanName || cleanName.length > 100) throw new Error('Enter a name up to 100 characters.');
  const suffix = ids();
  if (!/^[a-z0-9]{8}$/.test(suffix)) throw new Error('Invalid budget id.');
  const id = 'b-' + suffix;
  if (state.budgets.some((b) => b.id === id)) throw new Error('That budget id is already used.');
  // A budget with no months opens its first month from this template (core.mjs newMonth).
  if (template === null) throw new Error('Choose how the new budget starts.');
  if (template.groups.some((g) => g.items.some((i) => i.planned !== null || i.actual !== null)))
    throw new Error('Template amounts must be empty.');
  state.budgets.push({
    id,
    name: cleanName,
    archived: false,
    template: { groups: structuredClone(template.groups) },
  });
  state.selectedProfile = id;
  return id;
}

// Swaps with the neighbour in direction -1 (up) or +1 (down). At either end nothing moves.
export function reorderBudget(state, id, direction) {
  if (direction !== -1 && direction !== 1) throw new Error('Move a budget one place up or down.');
  const index = state.budgets.findIndex((b) => b.id === id);
  if (index < 0) throw new Error('Unknown profile.');
  const target = index + direction;
  if (target < 0 || target >= state.budgets.length) return;
  [state.budgets[index], state.budgets[target]] = [state.budgets[target], state.budgets[index]];
}

// Entries are everything that moves money or balances in the budget's months, so a budget with
// any of them is never deleted by accident.
// `seed` is the app's seed file: a migrated budget (template null) started from its profile.
export function budgetUsage(state, id, seed) {
  const own = monthsOf(state, id);
  const entries = own.reduce(
    (n, m) =>
      n +
      (m.transactions?.length ?? 0) +
      (m.transfers?.length ?? 0) +
      (m.statementRows?.length ?? 0) +
      (m.reconciliations?.length ?? 0),
    0,
  );
  const amounts = own.reduce(
    (n, m) =>
      n +
      m.groups.flatMap((g) => g.items).filter((i) => i.planned != null || i.actual != null).length,
    0,
  );
  // Due days and bill schedules are plans the user set up, so deleting would drop them. A due day
  // copied unchanged from where the budget started is not the user's own, and is not counted: the
  // budget's template, or for a migrated budget (template null) its seed profile. Without either,
  // every due day counts, so the budget is kept.
  const start = findBudget(state, id).template ??
    seed?.profiles?.find((p) => p.id === id) ?? { groups: [] };
  const startDays = new Map(
    start.groups.flatMap((g) => g.items.map((i) => [i.id, i.dueDay ?? null])),
  );
  const dueDays = own.reduce(
    (n, m) =>
      n +
      m.groups
        .flatMap((g) => g.items)
        .filter((i) => i.dueDay != null && startDays.get(i.id) !== i.dueDay).length,
    0,
  );
  return {
    entries,
    closedMonths: own.filter((m) => Boolean(m.closed)).length,
    months: own.length,
    accounts: (state.accounts ?? []).filter((a) => a.profile === id).length,
    goals: (state.goals ?? []).filter((g) => g.profile === id).length,
    amounts,
    schedules: (state.schedules ?? []).filter((s) => s.profile === id).length,
    dueDays,
    rules: (state.rules ?? []).filter((r) => r.budgetId === id).length,
  };
}

// A budget can be deleted only while it holds no money data at all; otherwise it is archived,
// which keeps everything.
export function budgetHoldsData(usage) {
  return (
    usage.entries > 0 ||
    usage.closedMonths > 0 ||
    usage.amounts > 0 ||
    usage.accounts > 0 ||
    usage.goals > 0 ||
    usage.schedules > 0 ||
    usage.dueDays > 0 ||
    usage.rules > 0
  );
}

export function archiveBudget(state, id) {
  const budget = findBudget(state, id);
  if (budget.archived) return;
  if (state.budgets.filter((b) => !b.archived).length <= 1)
    throw new Error('Keep at least one active budget.');
  budget.archived = true;
  if (state.selectedProfile === id)
    state.selectedProfile = state.budgets.find((b) => !b.archived).id;
}

export function unarchiveBudget(state, id) {
  findBudget(state, id).archived = false;
}

// Deleting needs the name typed, no entries and no closed months, and another active budget.
// Archive is the choice when the budget holds data.
export function deleteBudget(state, id, typedName, seed) {
  const budget = findBudget(state, id);
  if (typedName !== budget.name) throw new Error('Type the budget name to delete it.');
  const usage = budgetUsage(state, id, seed);
  if (state.linePreferences?.some(r=>r.profile===id))throw Error("This budget holds notes or favourites. Archive it instead.");
  if (budgetHoldsData(usage))
    throw new Error(
      'This budget holds amounts, entries, accounts, trackers, bill schedules, due days, rules or closed months. Archive it instead.',
    );
  if (!budget.archived && state.budgets.filter((b) => !b.archived).length <= 1)
    throw new Error('Keep at least one active budget.');
  state.budgets = state.budgets.filter((b) => b.id !== id);
  for (const key of Object.keys(state.months))
    if (key.split('|')[1] === id) delete state.months[key];
  for (const list of ['goals', 'schedules', 'accounts'])
    if (state[list]) state[list] = state[list].filter((r) => r.profile !== id);
  if (state.rules) state.rules = state.rules.filter((r) => r.budgetId !== id);
  if (state.selectedProfile === id)
    state.selectedProfile = state.budgets.find((b) => !b.archived).id;
}

export function backupPayload(loaded, state) {
  if (loaded.persistenceBlocked) {
    return {
      filename: 'ember-budget-unvalidated-backup.txt',
      contents: loaded.raw ?? '',
      type: 'text/plain;charset=utf-8',
      unvalidated: true,
    };
  }
  return {
    filename: `ember-budget-${state.selectedMonth}.json`,
    contents: JSON.stringify(state, null, 2),
    type: 'application/json',
    unvalidated: false,
  };
}
