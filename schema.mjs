import { calculate, upgradeMonthV1, validateBackup } from './core.mjs';
import { annual, monthsFor, progress, signed, validateExtras } from './ledger.mjs';
import { validateAccountMonth } from './accounting.mjs';
import { accountData } from './insights.mjs';

// 3 (Ember 2.1) only adds optional fields to 2, so 2 loads as current with no upgrade step.
// The bump exists so Ember 2.0 shows its newer-version message instead of "invalid".
export const CURRENT_VERSION = 3;
export const UPGRADE_LABEL = 'Before upgrade to version 2';

export class NewerVersionError extends Error {
  constructor() {
    super('This was saved by a newer Ember. Update this copy of Ember to open it.');
    this.name = 'NewerVersionError';
  }
}

// Version 1 validator: copied verbatim from core.mjs validateBackup at commit e0c1bc8,
// with its private helpers. It defines what a version 1 save means. Do not edit.
const MAX_CENTS = 1_000_000_000_000;
const GROUP_IDS = ['income', 'adjustments', 'bills', 'debt', 'business', 'living', 'savings'];
const CURRENCIES = ['CAD', 'USD', 'GBP', 'EUR'];
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

export function validateV1(input) {
  const fail = (message) => {
    throw new Error(`Invalid backup: ${message}`);
  };
  if (!plainObject(input)) fail('expected an object.');
  rejectUnsafeKeys(input);
  const allowedKeys = [
    'version',
    'currency',
    'months',
    'selectedMonth',
    'selectedProfile',
    'profileNames',
    'goals',
    'schedules',
    'accounts',
  ];
  for (const key of Object.keys(input))
    if (!allowedKeys.includes(key)) fail(`unexpected field ${key}.`);
  for (const key of allowedKeys.slice(0, 5)) if (!own(input, key)) fail(`missing field ${key}.`);
  if (input.version !== 1) fail('unsupported version.');
  if (!CURRENCIES.includes(input.currency)) fail('unsupported currency.');
  if (!plainObject(input.months)) fail('months must be an object.');
  if (!validMonth(input.selectedMonth) || !validProfileId(input.selectedProfile))
    fail('invalid selection.');
  const months = Object.create(null);
  for (const [key, profile] of Object.entries(input.months)) {
    const match = /^((?:20[0-9]{2})-(?:0[1-9]|1[0-2]))\|(profile-[1-3])$/.exec(key);
    if (!match) fail('invalid month key.');
    months[key] = cleanProfile(profile, fail);
    if (months[key].id !== match[2]) fail('profile id does not match its month key.');
  }
  const profileNames = {};
  for (let index = 1; index <= 3; index++) {
    const id = `profile-${index}`;
    const name = input.profileNames?.[id] ?? `Budget ${index}`;
    if (typeof name !== 'string' || !name.trim() || name.length > 100)
      fail('invalid profile name.');
    profileNames[id] = name.trim();
  }
  if (input.profileNames !== undefined) {
    if (!plainObject(input.profileNames)) fail('invalid profile names.');
    rejectUnsafeKeys(input.profileNames);
    exactKeys(input.profileNames, ['profile-1', 'profile-2', 'profile-3'], fail);
  }
  const extras = validateExtras(input, months, fail);
  const finalMonths = extras.months || months;
  for (const [key, profile] of Object.entries(finalMonths)) {
    for (const field of ['transfers', 'statementRows', 'reconciliations']) {
      if (own(input.months[key], field)) profile[field] = structuredClone(input.months[key][field]);
    }
  }
  for (const [key, profile] of Object.entries(finalMonths)) {
    validateAccountMonth({ ...input, months: finalMonths }, profile, key.slice(0, 7));
    if (profile.closed) {
      const calc = calculate(profile);
      if (
        !plainObject(profile.closed) ||
        typeof profile.closed.opening !== 'number' ||
        typeof profile.closed.ending !== 'number'
      ) {
        fail('invalid closed object.');
      }
      if (profile.closed.ending !== profile.closed.opening + calc.actualRemaining) {
        fail('closed ending does not match opening + actual remaining.');
      }
      if (calc.actualIncome === null) {
        fail('closed month missing actual income.');
      }
    }
  }
  return {
    version: 1,
    currency: input.currency,
    months: finalMonths,
    selectedMonth: input.selectedMonth,
    selectedProfile: input.selectedProfile,
    profileNames,
    ...extras,
  };
}

function cleanProfile(profile, fail) {
  if (!plainObject(profile)) fail('profile must be an object.');
  rejectUnsafeKeys(profile);
  const optionalKeys = [
    'transactions',
    'paid',
    'autoPaid',
    'closed',
    'transfers',
    'statementRows',
    'reconciliations',
  ].filter((k) => own(profile, k));
  exactKeys(profile, ['id', 'name', 'groups', ...optionalKeys], fail);
  if (
    !validProfileId(profile.id) ||
    typeof profile.name !== 'string' ||
    profile.name.length > 100 ||
    !Array.isArray(profile.groups) ||
    profile.groups.length !== 7
  )
    fail('invalid profile.');
  const seenGroups = new Set(),
    seenItems = new Set();
  let itemCount = 0;
  const groups = profile.groups.map((group) => {
    if (!plainObject(group)) fail('group must be an object.');
    rejectUnsafeKeys(group);
    exactKeys(group, ['id', 'name', 'items'], fail);
    if (
      !GROUP_IDS.includes(group.id) ||
      seenGroups.has(group.id) ||
      typeof group.name !== 'string' ||
      group.name.length > 100 ||
      !Array.isArray(group.items)
    )
      fail('invalid or duplicate group.');
    seenGroups.add(group.id);
    const items = group.items.map((item) => {
      if (++itemCount > 1000) fail('too many items in profile.');
      if (!plainObject(item)) fail('item must be an object.');
      rejectUnsafeKeys(item);
      exactKeys(
        item,
        ['id', 'name', 'planned', 'actual', 'rate', 'dueDay', 'source', 'formula'],
        fail,
      );
      if (!validText(item.id, 120) || !validText(item.name, 200) || seenItems.has(item.id))
        fail('invalid or duplicate item id.');
      seenItems.add(item.id);
      for (const field of ['planned', 'actual'])
        if (
          item[field] !== null &&
          (!Number.isSafeInteger(item[field]) || item[field] < 0 || item[field] > MAX_CENTS)
        )
          fail(`invalid ${field} amount.`);
      if (
        item.rate !== null &&
        (typeof item.rate !== 'number' ||
          !Number.isFinite(item.rate) ||
          item.rate < 0 ||
          item.rate > 1 ||
          group.id !== 'adjustments')
      )
        fail('invalid percentage rate.');
      if (
        item.dueDay !== null &&
        (!Number.isInteger(item.dueDay) || item.dueDay < 1 || item.dueDay > 31)
      )
        fail('invalid due day.');
      if (
        (item.source !== null && (typeof item.source !== 'string' || item.source.length > 300)) ||
        (item.formula !== null && !validText(item.formula, 200))
      )
        fail('invalid item metadata.');
      return {
        id: item.id,
        name: item.name,
        planned: item.planned,
        actual: item.actual,
        rate: item.rate,
        dueDay: item.dueDay,
        source: item.source,
        formula: item.formula,
      };
    });
    return { id: group.id, name: group.name, items };
  });
  if (seenGroups.size !== 7) fail('missing group.');

  return { id: profile.id, name: profile.name, groups };
}

function exactKeys(obj, allowed, fail) {
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(obj)) if (!allowedSet.has(key)) fail(`unexpected field ${key}.`);
  for (const key of allowed) if (!own(obj, key)) fail(`missing field ${key}.`);
}
function rejectUnsafeKeys(value) {
  if (!value || typeof value !== 'object') return;
  for (const key of Object.keys(value)) {
    if (key === '__proto__' || key === 'prototype' || key === 'constructor')
      throw new Error('Invalid backup: unsafe object key.');
    rejectUnsafeKeys(value[key]);
  }
}
function plainObject(x) {
  return (
    x !== null &&
    typeof x === 'object' &&
    !Array.isArray(x) &&
    (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null)
  );
}
function validText(s, max) {
  return typeof s === 'string' && s.length > 0 && s.length <= max;
}
function validMonth(m) {
  return typeof m === 'string' && /^(?:20[0-9]{2})-(?:0[1-9]|1[0-2])$/.test(m);
}
function validProfileId(id) {
  return typeof id === 'string' && /^profile-[1-3]$/.test(id);
}

// Version 1 annual totals: copied verbatim from ledger.mjs annual at commit e0c1bc8.
// It exists so the upgrade check can compare the old meaning with the new one.
function annualV1(state) {
  const isProfile2 = state.selectedProfile === 'profile-2';
  return monthsFor(state.selectedMonth).map((month) => {
    const p = state.months[month + '|' + state.selectedProfile];
    const result = { month, income: null, spending: null, savings: null };
    if (p)
      for (const group of p.groups) {
        let field = ['savings', 'income'].includes(group.id) ? group.id : 'spending';
        for (const i of group.items) {
          if (i.actual != null) {
            if (isProfile2 && group.id === 'adjustments' && i.id === 'adjustments-15') {
              result.savings = (result.savings ?? 0) + i.actual;
            } else {
              result[field] = (result[field] ?? 0) + i.actual;
            }
          }
        }
        const ids = new Set(group.items.map((i) => i.id));
        for (const t of p.transactions ?? []) {
          if (ids.has(t.itemId)) {
            const net = signed(t);
            if (isProfile2 && group.id === 'adjustments' && t.itemId === 'adjustments-15') {
              result.savings = (result.savings ?? 0) + net;
            } else {
              result[field] = (result[field] ?? 0) + net;
            }
          }
        }
      }
    return result;
  });
}

const without = (object, key) =>
  Object.fromEntries(Object.entries(object).filter(([k]) => k !== key));

export function upgradeV1(v1) {
  const months = {};
  for (const [key, month] of Object.entries(v1.months)) {
    months[key] = upgradeMonthV1(month, key.split('|')[1]);
  }
  const out = {
    version: CURRENT_VERSION,
    currency: v1.currency,
    months,
    selectedMonth: v1.selectedMonth,
    selectedProfile: v1.selectedProfile,
    budgets: ['profile-1', 'profile-2', 'profile-3'].map((id) => ({
      id,
      name: v1.profileNames[id],
      archived: false,
      template: null,
    })),
  };
  for (const key of ['goals', 'schedules', 'accounts']) {
    if (v1[key] !== undefined) out[key] = structuredClone(v1[key]);
  }
  out.rules = [];
  out.importProfiles = [];
  return out;
}

export function downgradeV2(v2) {
  const ids = v2.budgets.map((b) => b.id).join(',');
  if (ids !== 'profile-1,profile-2,profile-3')
    throw new Error(
      'Only budgets profile-1, profile-2 and profile-3, in that order, can downgrade.',
    );
  const months = {};
  for (const [key, month] of Object.entries(v2.months)) {
    months[key] = {
      ...structuredClone(month),
      groups: structuredClone(month.groups).map((group) => ({
        ...without(group, 'kind'),
        items: group.items.map((item) => without(item, 'countsAs')),
      })),
    };
  }
  const out = {
    version: 1,
    currency: v2.currency,
    months,
    selectedMonth: v2.selectedMonth,
    selectedProfile: v2.selectedProfile,
    profileNames: Object.fromEntries(v2.budgets.map((b) => [b.id, b.name])),
  };
  for (const key of ['goals', 'schedules', 'accounts']) {
    if (v2[key] !== undefined) out[key] = structuredClone(v2[key]);
  }
  return out;
}

export function canonical(value) {
  return JSON.stringify(sortKeys(value));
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

function stripCalculated(result) {
  return {
    ...result,
    groups: result.groups.map((group) => ({
      ...without(group, 'kind'),
      items: group.items.map((item) => without(item, 'countsAs')),
    })),
  };
}

function validationResult(state, p, period) {
  try {
    validateAccountMonth(state, p, period);
    return 'ok';
  } catch (error) {
    return error.message;
  }
}

export function derivedViews(state, version) {
  const keys = Object.keys(state.months).sort();
  const budgets = [...new Set(keys.map((key) => key.split('|')[1]))].sort();
  const views = { months: {}, annual: {}, accounts: {}, goals: {} };
  for (const key of keys) {
    const p = state.months[key];
    views.months[key] = {
      calculate: stripCalculated(calculate(p)),
      validation: validationResult(state, p, key.slice(0, 7)),
    };
  }
  for (const budget of budgets) {
    const years = [
      ...new Set(keys.filter((key) => key.endsWith('|' + budget)).map((key) => key.slice(0, 4))),
    ].sort();
    for (const year of years) {
      const clone = { ...state, selectedProfile: budget, selectedMonth: `${year}-01` };
      views.annual[`${budget}|${year}`] = version === 1 ? annualV1(clone) : annual(clone);
    }
  }
  for (const key of keys) {
    const clone = {
      ...state,
      selectedProfile: key.split('|')[1],
      selectedMonth: key.slice(0, 7),
    };
    views.accounts[key] = accountData(clone, state.months[key]).map((a) => ({
      id: a.id,
      balance: a.balance,
    }));
  }
  for (const goal of state.goals ?? []) {
    const months = keys
      .filter((key) => key.endsWith('|' + goal.profile))
      .map((key) => key.slice(0, 7));
    views.goals[`${goal.profile}|${goal.itemId}`] = Object.fromEntries(
      months.map((month) => [
        month,
        progress({ ...state, selectedProfile: goal.profile, selectedMonth: month }, goal),
      ]),
    );
  }
  return views;
}

// A version 1 ledger whose upgrade check fails. `v1` is the validated version 1 ledger, which is
// intact. The failure is in the migration, not in the saved text.
export class UpgradeCheckError extends Error {
  constructor(reason, v1) {
    super(`Upgrade check failed: ${reason}`);
    this.reason = reason;
    this.v1 = v1;
  }
}

// Written from the version 2 rules alone. It does not call the migration.
function additionsHold(v2) {
  const budgets = v2.budgets;
  if (
    !Array.isArray(budgets) ||
    budgets.map((b) => b.id).join(',') !== 'profile-1,profile-2,profile-3'
  )
    return false;
  if (!budgets.every((b) => b.archived === false && b.template === null)) return false;
  if (!Array.isArray(v2.rules) || v2.rules.length !== 0) return false;
  if (!Array.isArray(v2.importProfiles) || v2.importProfiles.length !== 0) return false;
  for (const [key, month] of Object.entries(v2.months)) {
    const budgetId = key.split('|')[1];
    for (const group of month.groups) {
      if (group.kind !== group.id) return false;
      for (const item of group.items) {
        const savings =
          budgetId === 'profile-2' && group.id === 'adjustments' && item.id === 'adjustments-15';
        if (item.countsAs !== (savings ? 'savings' : null)) return false;
      }
    }
  }
  return true;
}

// `upgrade` is the migration under test. The determinism step runs that same function, so a bug
// inside it cannot make its own output look correct.
export function checkInvariants(v1, v2, upgrade = upgradeV1) {
  const steps = [
    ['round trip', () => canonical(downgradeV2(v2)) === canonical(v1)],
    ['additions', () => additionsHold(v2)],
    ['derived views', () => canonical(derivedViews(v1, 1)) === canonical(derivedViews(v2, 2))],
    [
      'not deterministic',
      () =>
        canonical(upgrade(v1)) === canonical(v2) &&
        canonical(upgrade(downgradeV2(v2))) === canonical(v2),
    ],
    ['not valid version 2', () => canonical(validateBackup(structuredClone(v2))) === canonical(v2)],
  ];
  for (const [which, check] of steps) {
    let passed = false;
    try {
      passed = check();
    } catch {
      passed = false;
    }
    if (!passed) throw new UpgradeCheckError(which, v1);
  }
}

// Computes the version 2 ledger with `upgrade` and checks it. Returns the version 2 ledger.
export function checkUpgrade(v1, upgrade = upgradeV1) {
  let v2;
  try {
    v2 = upgrade(v1);
  } catch {
    // A migration that crashes on valid version 1 data is a failed upgrade, not damaged data.
    throw new UpgradeCheckError('migration failed', v1);
  }
  checkInvariants(v1, v2, upgrade);
  return v2;
}

// `upgrade` exists so tests can run a buggy migration. Production callers never pass it.
export function readAnyVersion(raw, { upgrade } = {}) {
  const input = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (input === null || typeof input !== 'object' || Array.isArray(input))
    throw new Error('Invalid backup: expected an object.');
  if (Number.isInteger(input.version) && input.version > CURRENT_VERSION)
    throw new NewerVersionError();
  if (input.version === 2 || input.version === 3)
    return { state: validateBackup(input), from: input.version };
  if (input.version === 1) {
    const v1 = validateV1(input);
    const v2 = checkUpgrade(v1, upgrade);
    return { state: validateBackup(v2), from: 1, v1 };
  }
  throw new Error('Invalid backup: unsupported version.');
}
