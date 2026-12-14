import { validateAccountMonth } from './accounting.mjs';
import { CARRY, validateExtras, parts, partSigned, kindOf, fillScheduledPlans } from './ledger.mjs';
import { parseAmount } from './parse.mjs';
import { validImportProfile, PROFILE_LIMIT } from './import-profiles.mjs';
const MAX_CENTS = 1_000_000_000_000;
const KINDS = ['income', 'adjustments', 'bills', 'debt', 'business', 'living', 'savings'];
const CURRENCIES = ['CAD', 'USD', 'GBP', 'EUR'];
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

export function parseMoney(value, currency = 'CAD') {
  return parseAmount(value, { currency, allowSign: false });
}

// Accepts a version 1 or version 2 seed file. The seed's version is the seed file's format,
// not the ledger's: a new ledger is always the current version (3).
export function createState(seed) {
  if (
    !seed ||
    ![1, 2].includes(seed.version) ||
    !Array.isArray(seed.profiles) ||
    seed.profiles.length < 1
  )
    throw new Error('Invalid seed.');
  return {
    version: 3,
    currency: 'CAD',
    months: {},
    selectedMonth: '2027-01',
    selectedProfile: 'profile-1',
    budgets: seed.profiles.map((p, index) => ({
      id: p.id,
      name: `Budget ${index + 1}`,
      archived: false,
      template: null,
    })),
    rules: [],
    importProfiles: [],
  };
}

export function getProfile(state, seed, month, id) {
  if (!validMonth(month)) throw new Error('Invalid month or profile.');
  const budget = state.budgets.find((b) => b.id === id);
  if (!budget) throw new Error('Unknown profile.');
  const key = `${month}|${id}`;
  if (!own(state.months, key)) state.months[key] = newMonth(state, seed, month, budget);
  state.months[key].name = budget.name;
  return state.months[key];
}

// TRD F1 rule 1. A new month copies the structure of the budget's nearest month: the latest
// earlier one, else the earliest later one. Amounts are blank and nothing else is carried over.
// Only a budget with no months uses its template, and failing that the seed profile.
function newMonth(state, seed, month, budget) {
  const existing = Object.keys(state.months)
    .map((key) => key.split('|'))
    .filter(([, budgetId]) => budgetId === budget.id)
    .map(([monthText]) => monthText)
    .sort();
  const nearest = existing.filter((m) => m < month).at(-1) ?? existing.find((m) => m > month);
  let created;
  if (nearest !== undefined) {
    const source = state.months[`${nearest}|${budget.id}`];
    created = { id: budget.id, name: budget.name, groups: blankAmounts(source.groups) };
  } else if (budget.template !== null) {
    created = { id: budget.id, name: budget.name, groups: structuredClone(budget.template.groups) };
  } else {
    const source = seed.profiles.find((p) => p.id === budget.id);
    if (!source) throw new Error('Unknown profile.');
    created = upgradeMonthV1(structuredClone(source), budget.id);
  }
  fillScheduledPlans(created, state.schedules ?? [], month);
  return created;
}

// Copies sections and lines exactly, with planned and actual set to null.
function blankAmounts(groups) {
  return structuredClone(groups).map((group) => ({
    ...group,
    items: group.items.map((item) => ({ ...item, planned: null, actual: null })),
  }));
}

// Pure. Turns a version 1 month into version 2 shape: each section gets its kind, and each
// line gets countsAs (the one version 1 special case is Budget 2's adjustments-15 line).
// A month that already has kinds is returned as an unchanged copy.
export function upgradeMonthV1(month, budgetId) {
  const copy = structuredClone(month);
  if (copy.groups.some((group) => own(group, 'kind'))) return copy;
  return {
    ...copy,
    groups: copy.groups.map((group) => ({
      id: group.id,
      name: group.name,
      kind: group.id,
      items: group.items.map((item) => ({
        ...item,
        countsAs:
          budgetId === 'profile-2' && group.id === 'adjustments' && item.id === 'adjustments-15'
            ? 'savings'
            : null,
      })),
    })),
  };
}

export function calculate(profile) {
  if (!profile || !Array.isArray(profile.groups)) throw new TypeError('Invalid profile.');
  const sourceGroups = profile.transactions?.length
    ? structuredClone(profile.groups)
    : profile.groups;
  if (profile.transactions?.length) {
    const byId = new Map(sourceGroups.flatMap((g) => g.items.map((i) => [i.id, i])));
    for (const t of profile.transactions)
      for (const part of parts(t)) {
        const i = byId.get(part.itemId);
        i.actual = (i.actual ?? 0) + partSigned(t, part);
      }
  }
  // Every income section counts (version 2 allows more than one).
  const incomeItems = sourceGroups.filter((g) => kindOf(g) === 'income').flatMap((g) => g.items);
  const hasIncome = sourceGroups.some((g) => kindOf(g) === 'income');
  const incomePlanned = hasIncome ? sumField(incomeItems, 'planned') : null;
  const incomeActual = hasIncome ? sumField(incomeItems, 'actual') : null;
  let completed = 0,
    possible = 0;
  const groups = sourceGroups.map((group) => {
    const items = group.items.map((item) => {
      let planned = item.planned;
      if (item.rate !== null && item.rate !== undefined && kindOf(group) !== 'income') {
        planned = incomePlanned === null ? null : Math.round(incomePlanned * item.rate);
      }
      possible++;
      if (planned !== null && planned !== undefined) completed++;
      const actual = item.actual ?? null;
      const variance =
        planned === null || actual === null
          ? null
          : kindOf(group) === 'income'
            ? actual - planned
            : planned - actual;
      return { ...item, planned, actual, variance };
    });
    return {
      id: group.id,
      name: group.name,
      kind: kindOf(group),
      items,
      planned: sumField(items, 'planned'),
      actual: sumField(items, 'actual'),
    };
  });
  const incomeIds = new Set(sourceGroups.filter((g) => kindOf(g) === 'income').map((g) => g.id));
  const allocatedGroups = groups.filter((g) => !incomeIds.has(g.id));
  const allocated = sumValues(allocatedGroups.map((g) => g.planned)) ?? 0;
  const actualAllocated = sumValues(allocatedGroups.map((g) => g.actual)) ?? 0;
  const remaining = incomePlanned === null ? null : incomePlanned - allocated;
  const actualRemaining = incomeActual === null ? null : incomeActual - actualAllocated;
  const completion = possible
    ? completed === possible
      ? 100
      : Math.min(99, Math.floor((completed * 100) / possible))
    : 0;
  return {
    income: incomePlanned,
    allocated,
    remaining,
    actualIncome: incomeActual,
    actualAllocated,
    actualRemaining,
    completion,
    balanced: remaining === 0 && completed === possible,
    groups,
  };
}

export function validateBackup(input) {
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
    'budgets',
    'goals',
    'schedules',
    'accounts',
    'rules',
    'importProfiles',
    'importProfileArchive',
    'linePreferences',
  ];
  for (const key of Object.keys(input))
    if (!allowedKeys.includes(key)) fail(`unexpected field ${key}.`);
  for (const key of allowedKeys.slice(0, 6)) if (!own(input, key)) fail(`missing field ${key}.`);
  if (![2, 3, 4].includes(input.version)) fail('unsupported version.');
  if (!CURRENCIES.includes(input.currency)) fail('unsupported currency.');
  if (!Array.isArray(input.budgets) || input.budgets.length < 1 || input.budgets.length > 12)
    fail('invalid budgets.');
  const budgetIds = new Set();
  const budgets = input.budgets.map((budget) => {
    const clean = cleanBudget(budget, fail);
    if (budgetIds.has(clean.id)) fail('duplicate budget id.');
    budgetIds.add(clean.id);
    return clean;
  });
  if (!plainObject(input.months)) fail('months must be an object.');
  const selected = budgets.find((b) => b.id === input.selectedProfile);
  if (!validMonth(input.selectedMonth) || !selected || selected.archived)
    fail('invalid selection.');
  const months = Object.create(null);
  for (const [key, profile] of Object.entries(input.months)) {
    const match = /^((?:20[0-9]{2})-(?:0[1-9]|1[0-2]))\|([a-z0-9-]{1,40})$/.exec(key);
    if (!match || !budgetIds.has(match[2])) fail('invalid month key.');
    months[key] = cleanMonth(profile, fail);
    if (months[key].id !== match[2]) fail('profile id does not match its month key.');
  }
  // A made budget ("b-" id) opens its first month from its template; with neither a template
  // nor a month of its own there is nothing to open, and getProfile would fail on every view.
  for (const budget of budgets) {
    if (!budget.id.startsWith('b-') || budget.template !== null) continue;
    if (!Object.keys(months).some((key) => key.endsWith(`|${budget.id}`)))
      fail(`the budget “${budget.name}” has no months and no sections to start one from.`);
  }
  const extras = validateExtras(input, months, fail);
  if (own(input, 'linePreferences')) {
    const seen = new Set();
    if (
      input.version !== 4 ||
      !Array.isArray(input.linePreferences) ||
      input.linePreferences.length > 24000
    )
      fail('invalid category preferences.');
    const linesByProfile = new Map();
    for (const profile of Object.values(months)) {
      if (!linesByProfile.has(profile.id)) linesByProfile.set(profile.id, new Set());
      const ids = linesByProfile.get(profile.id);
      for (const group of profile.groups) for (const item of group.items) ids.add(item.id);
    }
    extras.linePreferences = input.linePreferences.map((r) => {
      if (
        !plainObject(r) ||
        Object.keys(r).length !== 4 ||
        !budgetIds.has(r.profile) ||
        typeof r.item !== 'string' ||
        !r.item ||
        r.item.length > 120 ||
        typeof r.star !== 'boolean' ||
        typeof r.note !== 'string' ||
        r.note.length > 500
      )
        fail('invalid category preference.');
      if (!linesByProfile.get(r.profile)?.has(r.item)) fail('invalid category preference target.');
      const key = JSON.stringify([r.profile, r.item]);
      if (seen.has(key)) fail('duplicate category preference.');
      seen.add(key);
      return { ...r };
    });
  }
  if (own(input, 'rules')) extras.rules = cleanRules(input.rules, budgetIds, fail);
  if (own(input, 'importProfiles'))
    extras.importProfiles = cleanImportProfiles(input.importProfiles, fail);
  if (own(input, 'importProfileArchive')) {
    const archive = input.importProfileArchive;
    if (
      !Array.isArray(archive) ||
      archive.some((text) => typeof text !== 'string') ||
      new Set(archive).size !== archive.length
    )
      fail('invalid import profile archive.');
    extras.importProfileArchive = [...archive];
  }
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
    version: input.version === 4 ? 4 : 3,
    currency: input.currency,
    months: finalMonths,
    selectedMonth: input.selectedMonth,
    selectedProfile: input.selectedProfile,
    budgets,
    ...extras,
  };
}

function cleanBudget(budget, fail) {
  if (!plainObject(budget)) fail('budget must be an object.');
  rejectUnsafeKeys(budget);
  exactKeys(budget, ['id', 'name', 'archived', 'template'], fail);
  if (!validBudgetId(budget.id)) fail('invalid budget id.');
  if (typeof budget.name !== 'string') fail('invalid budget name.');
  const name = budget.name.trim();
  if (!name || name.length > 100) fail('invalid budget name.');
  if (typeof budget.archived !== 'boolean') fail('invalid archived flag.');
  let template = null;
  if (budget.template !== null) {
    if (!plainObject(budget.template)) fail('invalid template.');
    rejectUnsafeKeys(budget.template);
    exactKeys(budget.template, ['groups'], fail);
    const groups = cleanGroups(budget.template.groups, fail);
    for (const group of groups)
      for (const item of group.items)
        if (item.planned !== null || item.actual !== null) fail('template amounts must be empty.');
    template = { groups };
  }
  return { id: budget.id, name, archived: budget.archived, template };
}

function cleanMonth(profile, fail) {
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
  if (!validBudgetId(profile.id) || typeof profile.name !== 'string' || profile.name.length > 100)
    fail('invalid profile.');

  return { id: profile.id, name: profile.name, groups: cleanGroups(profile.groups, fail) };
}

// Shared by months and budget templates: 1 to 20 sections, at least one income section.
function cleanGroups(groups, fail) {
  if (!Array.isArray(groups) || groups.length < 1 || groups.length > 20) fail('invalid groups.');
  const seenGroups = new Set(),
    seenItems = new Set();
  let itemCount = 0;
  const cleaned = groups.map((group) => {
    if (!plainObject(group)) fail('group must be an object.');
    rejectUnsafeKeys(group);
    exactKeys(group, ['id', 'name', 'kind', 'items'], fail);
    if (
      typeof group.id !== 'string' ||
      !/^[a-z0-9-]{1,40}$/.test(group.id) ||
      seenGroups.has(group.id) ||
      !KINDS.includes(group.kind) ||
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
        ['id', 'name', 'planned', 'actual', 'rate', 'dueDay', 'source', 'formula', 'countsAs'],
        fail,
      );
      if (!validText(item.id, 120) || !validText(item.name, 200) || seenItems.has(item.id))
        fail('invalid or duplicate item id.');
      seenItems.add(item.id);
      if (
        item.id === CARRY &&
        (group.kind !== 'income' || item.actual !== null || item.dueDay !== null)
      )
        fail('Carry-in is for planned income only.');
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
          group.kind === 'income')
      )
        fail('invalid percentage rate.');
      if (item.countsAs !== null && item.countsAs !== 'savings') fail('invalid countsAs.');
      if (item.countsAs === 'savings' && group.kind === 'income')
        fail('an income line cannot count as savings.');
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
        countsAs: item.countsAs,
      };
    });
    return { id: group.id, name: group.name, kind: group.kind, items };
  });
  if (!cleaned.some((group) => group.kind === 'income')) fail('missing income section.');
  return cleaned;
}

function cleanRules(rules, budgetIds, fail) {
  if (!Array.isArray(rules) || rules.length > 500) fail('invalid rules.');
  const required = ['id', 'budgetId', 'match', 'text', 'accountId', 'itemId'];
  return rules.map((rule) => {
    if (!plainObject(rule)) fail('invalid rule.');
    rejectUnsafeKeys(rule);
    if (
      !required.every((key) => own(rule, key)) ||
      Object.keys(rule).some((key) => ![...required, 'payee'].includes(key))
    )
      fail('invalid rule.');
    if (
      !validText(rule.id, 120) ||
      !budgetIds.has(rule.budgetId) ||
      !['contains', 'starts', 'equals'].includes(rule.match) ||
      !validText(rule.text, 80) ||
      (rule.accountId !== null && typeof rule.accountId !== 'string') ||
      !validText(rule.itemId, 120) ||
      (own(rule, 'payee') && !validText(rule.payee, 60))
    )
      fail('invalid rule.');
    return structuredClone(rule);
  });
}

// Saved bank import settings (B-6). Same shape check as the import screen, at most 50, and no
// two with the same id or name.
function cleanImportProfiles(profiles, fail) {
  if (!Array.isArray(profiles) || profiles.length > PROFILE_LIMIT) fail('invalid import profiles.');
  const ids = new Set(),
    names = new Set();
  return profiles.map((profile) => {
    if (!plainObject(profile)) fail('invalid import profile.');
    rejectUnsafeKeys(profile);
    if (!validImportProfile(profile)) fail('invalid import profile.');
    const name = profile.name.trim().toLowerCase();
    if (ids.has(profile.id) || names.has(name)) fail('duplicate import profile.');
    ids.add(profile.id);
    names.add(name);
    return structuredClone(profile);
  });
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
function validBudgetId(id) {
  return typeof id === 'string' && /^(?:profile-[1-3]|b-[a-z0-9]{8})$/.test(id);
}
function sumField(items, field) {
  return sumValues(items.map((i) => i[field] ?? null));
}
function sumValues(values) {
  const present = values.filter((v) => v !== null && v !== undefined);
  if (!present.length) return null;
  const total = present.reduce((sum, value) => sum + value, 0);
  if (!Number.isSafeInteger(total) || total > Number.MAX_SAFE_INTEGER)
    throw new RangeError('Calculated total is outside the supported range.');
  return total;
}
