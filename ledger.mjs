export const rows = (p) => p.groups.flatMap((g) => g.items);

export const months = Array.from(
  { length: 12 },
  (_, i) => '2027-' + String(i + 1).padStart(2, '0'),
);

export function monthsFor(month) {
  const year = month.slice(0, 4);
  return Array.from({ length: 12 }, (_, i) => year + '-' + String(i + 1).padStart(2, '0'));
}

export function scheduledDay(month, day, active) {
  const m = Number(month.slice(-2));
  const year = Number(month.slice(0, 4));
  return day && (!active || active.includes(m))
    ? Math.min(day, new Date(year, m, 0).getDate())
    : null;
}

export function copyPlan(source, target, overwrite = false) {
  for (const group of source.groups) {
    const dest = target.groups.find((g) => g.id === group.id);
    for (const item of group.items) {
      const match = dest.items.find((i) => i.id === item.id);
      if (match) {
        if (item.planned != null && (overwrite || match.planned == null))
          match.planned = item.planned;
        if (item.dueDay != null && (overwrite || match.dueDay == null)) match.dueDay = item.dueDay;
      } else dest.items.push({ ...item, actual: null });
    }
  }
}

export const signed = (t) => (t.refund ? -t.amount : t.amount);

export function annual(state) {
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

export function progress(state, goal) {
  let total = goal.kind === 'debt' ? 0 : goal.opening;
  const selectedProfile = state.selectedProfile;
  const monthList = Object.keys(state.months)
    .filter((k) => k.endsWith('|' + selectedProfile))
    .map((k) => k.slice(0, 7))
    .filter((m) => m <= state.selectedMonth)
    .sort();
  for (const month of monthList) {
    const p = state.months[month + '|' + selectedProfile];
    if (!p) continue;
    total +=
      p.groups.find((g) => g.id === goal.kind).items.find((i) => i.id === goal.itemId)?.actual ?? 0;
    for (const t of p.transactions ?? []) {
      if (t.itemId === goal.itemId) total += signed(t);
    }
  }
  return total;
}

export function validateExtras(input, monthsData, fail) {
  const amount = (n) => Number.isSafeInteger(n) && n >= 0 && n <= 1e12;
  const signedAmount = (n) => Number.isSafeInteger(n) && Math.abs(n) <= 1e12;
  const label = (s) => typeof s === 'string' && s.trim() && s.length <= 120;
  function list(value, allowedKeys, requiredKeys, check, key) {
    if (value === undefined) return;
    const seen = new Set();
    if (!Array.isArray(value) || value.length > 10000) fail('invalid records.');
    const allowed = new Set(allowedKeys.split(' '));
    const required = new Set(requiredKeys.split(' '));
    for (const r of value) {
      const keys = Object.keys(r ?? {});
      if (
        !r ||
        typeof r !== 'object' ||
        ![...required].every((k) => keys.includes(k)) ||
        keys.some((k) => !allowed.has(k)) ||
        !check(r) ||
        seen.has(key(r))
      )
        fail('invalid or duplicate record.');
      seen.add(key(r));
    }
  }

  const accountsMap = new Map();
  list(
    input.accounts,
    'id profile name opening kind',
    'id profile name opening kind',
    (r) =>
      label(r.id) &&
      ['profile-1', 'profile-2', 'profile-3'].includes(r.profile) &&
      label(r.name) &&
      signedAmount(r.opening) &&
      ['asset', 'liability'].includes(r.kind),
    (r) => r.id,
  );
  if (input.accounts) {
    for (const a of input.accounts) accountsMap.set(a.id, a.profile);
  }

  const itemPresence = new Map();
  const itemGroups = new Map();
  for (const [k, p] of Object.entries(monthsData)) {
    const profile = k.split('|')[1];
    if (!itemPresence.has(profile)) {
      itemPresence.set(profile, new Set());
      itemGroups.set(profile, new Map());
    }
    const rows = p.groups.flatMap((g) => g.items);
    for (const item of rows) {
      itemPresence.get(profile).add(item.id);
      if (!itemGroups.get(profile).has(item.id)) itemGroups.get(profile).set(item.id, new Set());
      const group = p.groups.find((g) => g.items.some((i) => i.id === item.id));
      if (group) itemGroups.get(profile).get(item.id).add(group.id);
    }
  }

  for (const [k, p] of Object.entries(monthsData)) {
    const original = input.months[k];
    const profile = k.split('|')[1];
    const items = new Map(rows(p).map((i) => [i.id, i.actual ?? 0]));
    list(
      original.transactions,
      'id date amount itemId note refund accountId',
      'id date amount itemId note',
      (t) => {
        if (
          !label(t.id) ||
          !items.has(t.itemId) ||
          !amount(t.amount) ||
          !t.amount ||
          typeof t.note !== 'string' ||
          t.note.length > 120 ||
          typeof t.date !== 'string' ||
          t.date.length !== 10 ||
          !t.date.startsWith(k.slice(0, 7) + '-') ||
          !Number.isFinite(Date.parse(t.date)) ||
          new Date(t.date).toISOString().slice(0, 10) !== t.date
        )
          return false;
        if (t.refund !== undefined && typeof t.refund !== 'boolean') return false;
        if (t.accountId !== undefined) {
          if (typeof t.accountId !== 'string' || !accountsMap.has(t.accountId)) return false;
          if (accountsMap.get(t.accountId) !== profile) return false;
        }

        const newSum = items.get(t.itemId) + signed(t);
        if (!Number.isSafeInteger(newSum) || Math.abs(newSum) > 1e12) return false;
        items.set(t.itemId, newSum);
        return true;
      },
      (t) => t.id,
    );
    if (original.transactions) p.transactions = structuredClone(original.transactions);
    if (original.paid !== undefined) {
      if (
        !Array.isArray(original.paid) ||
        new Set(original.paid).size !== original.paid.length ||
        original.paid.some((id) => !items.has(id))
      )
        fail('invalid payment status.');
      p.paid = [...original.paid];
    }
    if (original.autoPaid !== undefined) {
      if (
        !Array.isArray(original.autoPaid) ||
        new Set(original.autoPaid).size !== original.autoPaid.length ||
        original.autoPaid.some((id) => !p.paid?.includes(id))
      )
        fail('invalid automatic payment status.');
      p.autoPaid = [...original.autoPaid];
    }
    if (original.closed !== undefined) {
      if (
        !original.closed ||
        typeof original.closed !== 'object' ||
        Object.keys(original.closed).sort().join('|') !==
          'ending opening'.split(' ').sort().join('|') ||
        !signedAmount(original.closed.opening) ||
        !signedAmount(original.closed.ending)
      )
        fail('invalid closed balance.');
      p.closed = structuredClone(original.closed);
    }
  }

  const common = (r) =>
    ['profile-1', 'profile-2', 'profile-3'].includes(r.profile) && label(r.itemId);
  const key = (r) => r.profile + '|' + r.itemId;
  list(
    input.goals,
    'profile itemId kind name opening target',
    'profile itemId kind name opening target',
    (r) => {
      if (
        !common(r) ||
        !label(r.name) ||
        !['savings', 'debt'].includes(r.kind) ||
        !amount(r.opening) ||
        !amount(r.target) ||
        r.target <= 0 ||
        (r.kind === 'debt' && r.opening !== 0)
      )
        return false;
      const profile = r.profile;
      const itemId = r.itemId;
      if (!itemPresence.get(profile)?.has(itemId)) return false;
      const groups = itemGroups.get(profile)?.get(itemId);
      if (!groups?.has(r.kind)) return false;
      return true;
    },
    key,
  );
  list(
    input.schedules,
    'profile itemId day active reminderDays',
    'profile itemId day active',
    (r) => {
      if (
        !common(r) ||
        ('reminderDays' in r &&
          (!Number.isInteger(r.reminderDays) || r.reminderDays < 0 || r.reminderDays > 31)) ||
        !Number.isInteger(r.day) ||
        r.day <= 0 ||
        r.day > 31 ||
        !Array.isArray(r.active) ||
        r.active.length === 0 ||
        new Set(r.active).size !== r.active.length ||
        r.active.some((m) => !Number.isInteger(m) || m < 1 || m > 12)
      )
        return false;
      const profile = r.profile;
      const itemId = r.itemId;
      if (!itemPresence.get(profile)?.has(itemId)) return false;
      return true;
    },
    key,
  );

  // Recheck all months on every save and restore, including edits from Transactions.
  const pots = new Map();
  for (const goal of input.goals ?? []) {
    if (goal.kind === 'savings' && goal.itemId.startsWith('pot-'))
      pots.set(key(goal), goal.opening);
  }
  if (pots.size)
    for (const month of Object.keys(monthsData).sort()) {
      const p = monthsData[month];
      const totals = new Map();
      for (const item of p.groups.find((g) => g.id === 'savings').items) {
        const id = p.id + '|' + item.id;
        if (pots.has(id)) totals.set(item.id, pots.get(id) + (item.actual ?? 0));
      }
      for (const t of p.transactions ?? [])
        if (totals.has(t.itemId)) totals.set(t.itemId, totals.get(t.itemId) + signed(t));
      for (const [itemId, balance] of totals) {
        if (!Number.isSafeInteger(balance) || balance < 0)
          fail('This change would overdraw a savings pot in ' + month.slice(0, 7) + '.');
        pots.set(p.id + '|' + itemId, balance);
      }
    }
  return Object.fromEntries(
    ['goals', 'schedules', 'accounts']
      .filter((k) => input[k])
      .map((k) => [k, structuredClone(input[k])]),
  );
}

export function billReminders(state, now = new Date()) {
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const rules = new Map(
    (state.schedules ?? [])
      .filter((r) => r.profile === state.selectedProfile && r.reminderDays != null)
      .map((r) => [r.itemId, r]),
  );
  const reminders = [];
  if (!rules.size) return reminders;
  for (const [key, p] of Object.entries(state.months)) {
    if (p.closed || p.id !== state.selectedProfile) continue;
    const month = key.slice(0, 7);
    for (const item of rows(p)) {
      const rule = rules.get(item.id);
      if (!rule || p.paid?.includes(item.id)) continue;
      const day = scheduledDay(month, rule.day, rule.active);
      if (!day) continue;
      const date = month + '-' + String(day).padStart(2, '0');
      const days = (Date.parse(date + 'T00:00:00Z') - today) / 86400000;
      if (days <= rule.reminderDays) reminders.push({ month, date, days, item });
    }
  }
  return reminders.sort((a, b) => a.days - b.days || a.item.name.localeCompare(b.item.name));
}

// Track only marks made by the payment flow. Older backups and manual marks
// have no provenance, so a transaction edit must leave those marks alone.
export function markCoveredBill(p, id) {
  const item = rows(p).find((i) => i.id === id);
  if (!item || p.paid?.includes(id) || !covered(p, item)) return;
  (p.paid ??= []).push(id);
  (p.autoPaid ??= []).push(id);
}
function covered(p, item) {
  if (!(item.planned > 0)) return false;
  const total = (p.transactions ?? []).reduce(
    (sum, t) => (t.itemId === item.id ? sum + (t.refund ? -t.amount : t.amount) : sum),
    item.actual ?? 0,
  );
  return total >= item.planned;
}
export function reconcileAutoPaid(state) {
  for (const p of Object.values(state.months)) {
    if (!p.autoPaid?.length || p.closed) continue;
    const lines = new Map(rows(p).map((i) => [i.id, i]));
    const automatic = new Set(p.autoPaid);
    p.autoPaid = p.autoPaid.filter(
      (id) => p.paid?.includes(id) && lines.has(id) && covered(p, lines.get(id)),
    );
    p.paid = (p.paid ?? []).filter((id) => !automatic.has(id) || p.autoPaid.includes(id));
    if (!p.autoPaid.length) delete p.autoPaid;
  }
}

function potLine(p, g) {
  const group = p.groups.find((x) => x.id === 'savings');
  if (!group.items.some((i) => i.id === g.itemId))
    group.items.push({
      id: g.itemId,
      name: g.name.slice(0, 110) + ' pot',
      planned: null,
      actual: null,
      rate: null,
      dueDay: null,
      source: null,
      formula: null,
    });
}
export function createPot(s, p, name, target, opening) {
  name = name.trim();
  if (p.closed || p.id !== s.selectedProfile) throw Error('Choose an open month.');
  if (
    !name ||
    name.length > 80 ||
    !Number.isSafeInteger(target) ||
    target <= 0 ||
    !Number.isSafeInteger(opening) ||
    opening < 0
  )
    throw Error('Enter a name, a positive target and your starting savings.');
  if (s.goals?.some((g) => g.profile === p.id && g.name.toLowerCase() === name.toLowerCase()))
    throw Error('That tracker already exists. Choose a different name.');
  const goal = {
    profile: p.id,
    itemId: 'pot-' + crypto.randomUUID(),
    kind: 'savings',
    name,
    target,
    opening,
  };
  potLine(p, goal);
  (s.goals ??= []).push(goal);
  return goal;
}
export function movePot(s, p, itemId, amount, release, id) {
  if (p.closed || p.id !== s.selectedProfile || s.months[s.selectedMonth + '|' + p.id] !== p)
    throw Error('Select an open month first.');
  const goal = s.goals?.find(
    (g) =>
      g.profile === p.id &&
      g.itemId === itemId &&
      g.kind === 'savings' &&
      itemId.startsWith('pot-'),
  );
  if (!goal || !Number.isSafeInteger(amount) || amount <= 0)
    throw Error('Choose a pot and enter an amount.');
  if (p.transactions?.some((t) => t.id === id)) return;
  if (release) {
    const future = Object.keys(s.months)
      .filter((k) => k.endsWith('|' + p.id) && k.slice(0, 7) >= s.selectedMonth)
      .sort();
    let balance = progress(s, goal);
    for (const k of future) {
      if (k.slice(0, 7) > s.selectedMonth) {
        const month = s.months[k];
        balance += rows(month).find((i) => i.id === itemId)?.actual ?? 0;
        for (const t of month.transactions ?? []) if (t.itemId === itemId) balance += signed(t);
      }
      if (balance < amount) throw Error('That would overdraw this pot in ' + k.slice(0, 7) + '.');
    }
  }
  potLine(p, goal);
  const now = new Date(),
    prefix = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
  const date =
    s.selectedMonth +
    '-' +
    (prefix === s.selectedMonth ? String(now.getDate()).padStart(2, '0') : '01');
  (p.transactions ??= []).push({
    id,
    date,
    itemId,
    amount,
    refund: release,
    note: (release ? 'Released from ' : 'Saved for ') + goal.name.slice(0, 96),
  });
}
