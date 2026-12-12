import { validateAccountMonth } from './accounting.mjs';
import { validateExtras, signed } from './ledger.mjs';
const MAX_CENTS = 1_000_000_000_000;
const GROUP_IDS = ['income', 'adjustments', 'bills', 'debt', 'business', 'living', 'savings'];
const CURRENCIES = ['CAD', 'USD', 'GBP', 'EUR'];
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

export function parseMoney(value) {
  if (typeof value !== 'string') throw new TypeError('Amount must be text.');
  const text = value.trim();
  if (text === '') return null;
  if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(text))
    throw new Error('Enter a non-negative amount with up to two decimal places.');
  const [whole = '0', fraction = ''] = text.split('.');
  const cents = Number(whole) * 100 + Number((fraction + '00').slice(0, 2));
  if (!Number.isSafeInteger(cents) || cents > MAX_CENTS)
    throw new Error('Amount is outside the supported range.');
  return cents;
}

export function createState(seed) {
  if (!seed || seed.version !== 1 || !Array.isArray(seed.profiles) || seed.profiles.length < 1)
    throw new Error('Invalid seed.');
  return {
    version: 1,
    currency: 'CAD',
    months: {},
    selectedMonth: '2027-01',
    selectedProfile: 'profile-1',
    profileNames: Object.fromEntries(
      seed.profiles.map((p, index) => [p.id, `Budget ${index + 1}`]),
    ),
  };
}

export function getProfile(state, seed, month, id) {
  if (!validMonth(month) || !validProfileId(id)) throw new Error('Invalid month or profile.');
  const key = `${month}|${id}`;
  if (!own(state.months, key)) {
    const source = seed.profiles.find((p) => p.id === id);
    if (!source) throw new Error('Unknown profile.');
    state.months[key] = structuredClone(source);
  }
  if (state.profileNames?.[id]) state.months[key].name = state.profileNames[id];
  return state.months[key];
}

export function calculate(profile) {
  if (!profile || !Array.isArray(profile.groups)) throw new TypeError('Invalid profile.');
  const sourceGroups = profile.transactions?.length
    ? structuredClone(profile.groups)
    : profile.groups;
  if (profile.transactions?.length) {
    const byId = new Map(sourceGroups.flatMap((g) => g.items.map((i) => [i.id, i])));
    for (const t of profile.transactions) {
      const i = byId.get(t.itemId);
      i.actual = (i.actual ?? 0) + signed(t);
    }
  }
  const incomeGroup = sourceGroups.find((g) => g.id === 'income');
  const incomePlanned = incomeGroup ? sumField(incomeGroup.items, 'planned') : null;
  const incomeActual = incomeGroup ? sumField(incomeGroup.items, 'actual') : null;
  let completed = 0,
    possible = 0;
  const groups = sourceGroups.map((group) => {
    const items = group.items.map((item) => {
      let planned = item.planned;
      if (item.rate !== null && item.rate !== undefined && group.id === 'adjustments') {
        planned = incomePlanned === null ? null : Math.round(incomePlanned * item.rate);
      }
      possible++;
      if (planned !== null && planned !== undefined) completed++;
      const actual = item.actual ?? null;
      const variance =
        planned === null || actual === null
          ? null
          : group.id === 'income'
            ? actual - planned
            : planned - actual;
      return { ...item, planned, actual, variance };
    });
    return {
      id: group.id,
      name: group.name,
      items,
      planned: sumField(items, 'planned'),
      actual: sumField(items, 'actual'),
    };
  });
  const allocatedGroups = groups.filter((g) => g.id !== 'income');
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
