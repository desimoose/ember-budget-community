// Carry-in represents previously recorded cash and cannot receive entries.
export const CARRY = 'carry-reserve';
export const canRecord = (item) => item.id !== CARRY;
export const rows = (p) => p.groups.flatMap((g) => g.items);

// A section's role. Version 2 sections carry `kind`; version 1 sections use their fixed id.
export const kindOf = (group) => group.kind ?? group.id;

export const months = Array.from(
  { length: 12 },
  (_, i) => '2027-' + String(i + 1).padStart(2, '0'),
);

export function monthsFor(month) {
  const year = month.slice(0, 4);
  return Array.from({ length: 12 }, (_, i) => year + '-' + String(i + 1).padStart(2, '0'));
}

export function scheduledDay(month, day, active, rule) {
  if ((rule?.startMonth && month < rule.startMonth) || (rule?.endMonth && month > rule.endMonth))
    return null;
  const m = Number(month.slice(-2));
  const year = Number(month.slice(0, 4));
  return day && (!active || active.includes(m))
    ? Math.min(day, new Date(year, m, 0).getDate())
    : null;
}

export function copyPlan(source, target, overwrite = false) {
  // A line id must be unique in the month, so a line whose id is already anywhere in the target
  // is never added again. The validator rejects duplicate ids.
  const present = (id) => target.groups.some((g) => g.items.some((i) => i.id === id));
  // Checked before anything changes. Each section the target lacks adds one to it, and a month
  // holds at most 20 sections.
  const added = source.groups.filter((g) => !target.groups.some((t) => t.id === g.id)).length;
  if (target.groups.length + added > 20)
    throw new Error('This month already has 20 sections, so the plan could not be copied.');
  for (const group of source.groups) {
    const dest = target.groups.find((g) => g.id === group.id);
    // TRD F1 rule 3: a section the target lacks is added with its lines, planned copied and
    // actual blank. Matching lines in a matching section follow the rules below.
    if (!dest) {
      target.groups.push({
        ...group,
        items: group.items
          .filter((item) => canRecord(item) && !present(item.id))
          .map((item) => ({ ...item, actual: null })),
      });
      continue;
    }
    for (const item of group.items) {
      // A carry-in belongs only to the month it was planned for.
      if (!canRecord(item)) continue;
      const match = dest.items.find((i) => i.id === item.id);
      if (match) {
        if (item.planned != null && (overwrite || match.planned == null))
          match.planned = item.planned;
        if (item.dueDay != null && (overwrite || match.dueDay == null)) match.dueDay = item.dueDay;
      } else if (!present(item.id)) dest.items.push({ ...item, actual: null });
    }
  }
}

export const signed = (t) => (t.refund ? -t.amount : t.amount);

// F4 · An entry's parts: one per budget line it touches. A single entry is one part; a split
// entry is one part per split. Every read of an entry's line goes through these helpers
// (tests/splits.test.mjs fails on a bare `t.itemId` read elsewhere).
export const parts = (t) =>
  Array.isArray(t.splits) ? t.splits : [{ itemId: t.itemId, amount: t.amount }];
export const touches = (t, itemId) => parts(t).some((part) => part.itemId === itemId);
// The signed cents one part adds to its line. A refund reverses every part.
export const partSigned = (t, part) => (t.refund ? -part.amount : part.amount);
// The signed cents an entry adds to one line.
export const signedOn = (t, itemId) =>
  parts(t).reduce((sum, part) => (part.itemId === itemId ? sum + partSigned(t, part) : sum), 0);
// +1 when the entry is income, -1 when it is spending. Every part of a split shares one
// direction (validateExtras), so the first part decides. `p` is the entry's month.
export function direction(t, p) {
  const id = parts(t)[0]?.itemId;
  return p?.groups?.some((g) => kindOf(g) === 'income' && g.items?.some((i) => i.id === id))
    ? 1
    : -1;
}

// Why a new single entry can't be saved in `month` (YYYY-MM) of budget month `p`, or null.
// Quick entry and the F5 entry row share it, so both refuse the same things. `kind` limits the
// line to one section kind ('spending' means any non-income kind); null allows any line.
export function entryProblem(p, accounts, record, { month, kind = null }) {
  if (p.closed) return 'This month is closed. Reopen it before adding entries.';
  if (!Number.isSafeInteger(record.amount) || record.amount <= 0)
    return 'Enter an amount greater than zero.';
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(record.date ?? '') ||
    !Number.isFinite(Date.parse(record.date + 'T00:00:00Z')) ||
    new Date(record.date + 'T00:00:00Z').toISOString().slice(0, 10) !== record.date ||
    record.date.slice(0, 7) !== month
  )
    return `Choose a date in ${month}.`;
  const group = p.groups.find((g) => g.items.some((i) => canRecord(i) && i.id === record.itemId));
  if (!group) return 'Choose a category.';
  const k = kindOf(group);
  if (kind && (kind === 'spending' ? k === 'income' : k !== kind))
    return 'Choose a valid category for this entry.';
  if (record.accountId && !accounts?.some((a) => a.id === record.accountId && a.profile === p.id))
    return 'Choose an account in this budget.';
  if (record.payee !== undefined && (!record.payee.trim() || record.payee.length > 60))
    return 'Keep the payee to 60 characters.';
  if ((record.note ?? '').length > 120) return 'Keep the note to 120 characters.';
  return null;
}

// The one save path for a new single entry, shared by quick entry and the F5 entry row
// (TRD F5): check it, add it, and mark a bill paid when the entry covers it.
export function addEntry(p, accounts, record, { month, kind = null, markBill = false }) {
  const problem = entryProblem(p, accounts, record, { month, kind });
  if (problem) throw Error(problem);
  p.transactions = [...(p.transactions ?? []), record];
  if (markBill) markCoveredBill(p, record.itemId);
}

// An entry that looks like `record` again: same total, date and refund flag, on the same line
// (a split entry counts whatever its lines, because it is one entry).
export function duplicateOf(p, record) {
  return (p.transactions ?? []).find(
    (t) =>
      t.amount === record.amount &&
      t.date === record.date &&
      !!t.refund === !!record.refund &&
      (!t.splits ? t.itemId === record.itemId : true),
  );
}

// F4 · Why `list` is not a valid split of `total` cents in month `p`, or null when it is.
// SCHEMA: 2 to 20 parts, each a positive whole number of cents on a line in this month,
// summing exactly to the total, all on income lines or all on non-income lines.
export const MAX_PARTS = 20;
export function splitProblem(p, total, list) {
  if (!Array.isArray(list) || list.length < 2) return 'A split needs at least two parts.';
  if (list.length > MAX_PARTS) return `A split can have at most ${MAX_PARTS} parts.`;
  const kinds = new Map(p.groups.flatMap((g) => g.items.filter(canRecord).map((i) => [i.id, kindOf(g)])));
  if (list.some((part) => !kinds.has(part?.itemId))) return 'Choose a line for every part.';
  if (list.some((part) => !Number.isSafeInteger(part.amount) || part.amount <= 0))
    return 'Give every part an amount above zero.';
  if (new Set(list.map((part) => kinds.get(part.itemId) === 'income')).size > 1)
    return "A split can't mix income and spending lines: an entry has one direction for account balances.";
  if (list.reduce((sum, part) => sum + part.amount, 0) !== total)
    return 'The parts must add up to the entry total.';
  return null;
}

// Turns entry `id` in month `p` into a split of `total` cents (its own amount unless given).
// Parts keep a note only when it has text.
export function splitEntry(p, id, list, total) {
  const t = p.transactions?.find((x) => x.id === id);
  if (!t) throw Error('That entry is no longer here. Reload and try again.');
  const clean = list.map(({ itemId, amount, note }) => {
    const text = typeof note === 'string' ? note.trim().slice(0, 120) : '';
    return text ? { itemId, amount, note: text } : { itemId, amount };
  });
  const amount = total ?? t.amount;
  const problem = splitProblem(p, amount, clean);
  if (problem) throw Error(problem);
  // A split keeps the entry's direction: account balances depend on it.
  if (direction({ splits: clean }, p) !== direction(t, p))
    throw Error(
      direction(t, p) > 0
        ? 'This is an income entry, so every part must be on an income line.'
        : 'This is a spending entry, so no part can be on an income line.',
    );
  t.amount = amount;
  t.itemId = null;
  t.splits = clean;
}

// Puts the whole amount back on the first part's line.
export function unsplitEntry(p, id) {
  const t = p.transactions?.find((x) => x.id === id);
  if (!t) throw Error('That entry is no longer here. Reload and try again.');
  if (!Array.isArray(t.splits)) throw Error('That entry is not split.');
  t.itemId = t.splits[0].itemId;
  delete t.splits;
}

export function annual(state) {
  return monthsFor(state.selectedMonth).map((month) => {
    const p = state.months[month + '|' + state.selectedProfile];
    const result = { month, income: null, spending: null, savings: null };
    if (p)
      for (const group of p.groups) {
        const kind = kindOf(group);
        let field = ['savings', 'income'].includes(kind) ? kind : 'spending';
        for (const i of group.items) {
          if (i.actual != null) {
            const target = i.countsAs === 'savings' ? 'savings' : field;
            result[target] = (result[target] ?? 0) + i.actual;
          }
        }
        const targets = new Map(
          group.items.map((i) => [i.id, i.countsAs === 'savings' ? 'savings' : field]),
        );
        for (const t of p.transactions ?? [])
          for (const part of parts(t)) {
            if (targets.has(part.itemId)) {
              const target = targets.get(part.itemId);
              result[target] = (result[target] ?? 0) + partSigned(t, part);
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
      p.groups
        .filter((g) => kindOf(g) === goal.kind)
        .flatMap((g) => g.items)
        .find((i) => i.id === goal.itemId)?.actual ?? 0;
    for (const t of p.transactions ?? []) total += signedOn(t, goal.itemId);
  }
  return total;
}

export function validateExtras(input, monthsData, fail) {
  const amount = (n) => Number.isSafeInteger(n) && n >= 0 && n <= 1e12;
  const signedAmount = (n) => Number.isSafeInteger(n) && Math.abs(n) <= 1e12;
  const label = (s) => typeof s === 'string' && s.trim() && s.length <= 120;
  // Version 2 ledgers list their budgets; version 1 input (validated by schema.mjs) has none.
  const budgetIds = Array.isArray(input.budgets)
    ? input.budgets.map((b) => b.id)
    : ['profile-1', 'profile-2', 'profile-3'];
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
      budgetIds.includes(r.profile) &&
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
    const rows = p.groups.flatMap((g) => g.items).filter(canRecord);
    for (const item of rows) {
      itemPresence.get(profile).add(item.id);
      if (!itemGroups.get(profile).has(item.id)) itemGroups.get(profile).set(item.id, new Set());
      const group = p.groups.find((g) => g.items.some((i) => i.id === item.id));
      if (group) itemGroups.get(profile).get(item.id).add(kindOf(group));
    }
  }

  for (const [k, p] of Object.entries(monthsData)) {
    const original = input.months[k];
    const profile = k.split('|')[1];
    const items = new Map(rows(p).filter(canRecord).map((i) => [i.id, i.actual ?? 0]));
    list(
      original.transactions,
      'id date amount itemId note refund accountId payee splits',
      'id date amount itemId note',
      (t) => {
        // SCHEMA: itemId is null if and only if splits is present.
        const splitOk = () =>
          t.itemId === null &&
          splitProblem(p, t.amount, t.splits) === null &&
          t.splits.every(
            (part) =>
              Object.keys(part).every((k) => ['itemId', 'amount', 'note'].includes(k)) &&
              (!('note' in part) || (typeof part.note === 'string' && part.note.length <= 120)),
          );
        const isSplit = 'splits' in t;
        const lineOk = isSplit ? splitOk() : items.has(t.itemId);
        if (
          !label(t.id) ||
          !lineOk ||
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
        // F3: optional display name from a rule, 1 to 60 characters. `note` keeps the bank text.
        if (
          t.payee !== undefined &&
          (typeof t.payee !== 'string' || !t.payee.trim() || t.payee.length > 60)
        )
          return false;
        if (t.accountId !== undefined) {
          if (typeof t.accountId !== 'string' || !accountsMap.has(t.accountId)) return false;
          if (accountsMap.get(t.accountId) !== profile) return false;
        }

        for (const part of parts(t)) {
          const newSum = items.get(part.itemId) + partSigned(t, part);
          if (!Number.isSafeInteger(newSum) || Math.abs(newSum) > 1e12) return false;
          items.set(part.itemId, newSum);
        }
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

  const common = (r) => budgetIds.includes(r.profile) && label(r.itemId);
  const key = (r) => r.profile + '|' + r.itemId;
  list(
    input.goals,
    'profile itemId kind name opening target plan',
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
      if (
        Object.hasOwn(r, 'plan') &&
        (!Array.isArray(input.budgets) ||
          r.kind !== 'savings' ||
          !itemId.startsWith('pot-') ||
          !validPotPlan(r.plan))
      )
        return false;
      return true;
    },
    key,
  );
  // amount and accountId exist only in version 2 (input.budgets is present only there).
  const version2 = Array.isArray(input.budgets);
  list(
    input.schedules,
    'profile itemId day active reminderDays' +
      (version2 ? ' amount accountId startMonth endMonth' : ''),
    'profile itemId day active',
    (r) => {
      if (
        !common(r) ||
        ['startMonth', 'endMonth'].some(
          (k) => k in r && (typeof r[k] !== 'string' || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(r[k])),
        ) ||
        (r.startMonth && r.endMonth && r.endMonth < r.startMonth) ||
        ('reminderDays' in r &&
          (!Number.isInteger(r.reminderDays) || r.reminderDays < 0 || r.reminderDays > 31)) ||
        ('amount' in r && !(Number.isSafeInteger(r.amount) && r.amount > 0 && r.amount <= 1e12)) ||
        ('accountId' in r &&
          (typeof r.accountId !== 'string' || accountsMap.get(r.accountId) !== r.profile)) ||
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
      for (const item of p.groups.filter((g) => kindOf(g) === 'savings').flatMap((g) => g.items)) {
        const id = p.id + '|' + item.id;
        if (pots.has(id)) totals.set(item.id, pots.get(id) + (item.actual ?? 0));
      }
      for (const t of p.transactions ?? [])
        for (const part of parts(t))
          if (totals.has(part.itemId))
            totals.set(part.itemId, totals.get(part.itemId) + partSigned(t, part));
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
      const day = scheduledDay(month, rule.day, rule.active, rule);
      if (!day) continue;
      const date = month + '-' + String(day).padStart(2, '0');
      const days = (Date.parse(date + 'T00:00:00Z') - today) / 86400000;
      if (days <= rule.reminderDays) reminders.push({ month, date, days, item });
    }
  }
  return reminders.sort((a, b) => a.days - b.days || a.item.name.localeCompare(b.item.name));
}

// PRD F8: a scheduled line's blank planned amount takes the schedule's amount; a set value is never overwritten.
export function fillScheduledPlans(month, schedules, monthText) {
  for (const r of schedules) {
    if (r.profile !== month.id || r.amount == null || !scheduledDay(monthText, r.day, r.active, r))
      continue;
    const item = rows(month).find((i) => i.id === r.itemId);
    if (item && item.planned == null) item.planned = r.amount;
  }
}

// PRD F8 "Due today". Schedules with an amount, in the budget's open month for today's date,
// whose due day is today, not marked paid and not already recorded today for that amount.
// `p` is that month. Nothing is recorded here; the Home card's Record button does that.
export function dueToday(state, p, now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const month = now.getFullYear() + '-' + pad(now.getMonth() + 1);
  const date = month + '-' + pad(now.getDate());
  if (!p || p.closed || p.id !== state.selectedProfile || state.selectedMonth !== month) return [];
  const due = [];
  for (const rule of state.schedules ?? []) {
    if (rule.profile !== p.id || rule.amount == null) continue;
    if (scheduledDay(month, rule.day, rule.active, rule) !== now.getDate()) continue;
    // Bills are lines outside income sections, as on the Bills screen; income is never offered.
    const group = p.groups.find((g) => g.items.some((i) => i.id === rule.itemId));
    if (!group || kindOf(group) === 'income') continue;
    const item = group.items.find((i) => i.id === rule.itemId);
    if (p.paid?.includes(item.id)) continue;
    // Recorded from the card: the entry's id names this line and due date, and stays the same
    // when Activity edits the entry's amount, date or account. Entries from before that id
    // existed count by an exact match.
    const id = scheduledId(item.id, date);
    const recorded = (p.transactions ?? []).some(
      (t) =>
        t.id === id ||
        (!t.refund &&
          t.date === date &&
          parts(t).some((part) => part.itemId === item.id && part.amount === rule.amount)),
    );
    if (!recorded) due.push({ rule, item, date });
  }
  return due.sort((a, b) => a.item.name.localeCompare(b.item.name));
}

// "s-" + due date + "-" + line id. Unique in a month, because the card records a line once per
// due date; within the validator's 120-character limit for every line id up to 107 characters.
const scheduledId = (itemId, date) => 's-' + date + '-' + itemId;

// The entry a due schedule records: the same shape quick entry saves for a bill.
export function scheduledEntry({ rule, item, date }) {
  return {
    id: scheduledId(item.id, date),
    itemId: item.id,
    amount: rule.amount,
    date,
    note: '',
    refund: false,
    ...(rule.accountId ? { accountId: rule.accountId } : {}),
  };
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
    (sum, t) => sum + signedOn(t, item.id),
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
  const group = p.groups.find((x) => kindOf(x) === 'savings');
  if (!group) throw Error('Add a savings section first.');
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
      countsAs: null,
    });
}
const validPotDate = (date) =>
  typeof date === 'string' &&
  /^20\d\d-\d\d-\d\d$/.test(date) &&
  Number.isFinite(Date.parse(date)) &&
  new Date(date).toISOString().slice(0, 10) === date;

function validPotPlan(plan) {
  return (
    !!plan &&
    Object.keys(plan).length === 3 &&
    validPotDate(plan.payday) &&
    validPotDate(plan.deadline) &&
    plan.payday <= plan.deadline &&
    ['weekly', 'biweekly', 'monthly'].includes(plan.cadence)
  );
}

export function setPotPlan(goal, plan) {
  if (plan === undefined) delete goal.plan;
  else if (validPotPlan(plan)) goal.plan = { ...plan };
  else throw Error('Choose a payday, a frequency and a target date on or after that payday.');
}

// Local today is inclusive. UTC calendar arithmetic avoids daylight saving shifts.
export function potPlan(s, g, now = new Date()) {
  if (!g.plan) return null;
  const remaining = g.target - progress(s, g);
  if (remaining <= 0) return null;
  const { payday, deadline, cadence } = g.plan;
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
  const day = iso(today);
  const month = day.slice(0, 7);
  const entries = s.months[month + '|' + g.profile]?.transactions ?? [];
  const contributed =
    month <= s.selectedMonth && entries.some((t) => t.date === day && signedOn(t, g.itemId) > 0);
  const from = contributed ? today + 86400000 : today;
  const start = Date.parse(payday),
    end = Date.parse(deadline);
  let next, count;
  if (cadence === 'monthly') {
    // Anchor on the original day so Jan 31 advances to Feb 28/29 and then Mar 31.
    const index = (ms) => new Date(ms).getUTCFullYear() * 12 + new Date(ms).getUTCMonth();
    const due = (i) => {
      const year = Math.floor(i / 12),
        monthIndex = i % 12;
      const last = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
      return Date.UTC(year, monthIndex, Math.min(Number(payday.slice(-2)), last));
    };
    let first = Math.max(index(start), index(from));
    if (due(first) < from) first++;
    next = due(first);
    count = index(end) - first + (due(index(end)) <= end ? 1 : 0);
  } else {
    const interval = (cadence === 'weekly' ? 7 : 14) * 86400000;
    next = start + Math.max(0, Math.ceil((from - start) / interval)) * interval;
    count = Math.floor((end - next) / interval) + 1;
  }
  if (count <= 0) return { count: 0, next: null, cents: 0 };
  return { next: iso(next), count, cents: Math.ceil(remaining / count) };
}

export function createPot(s, p, name, target, opening, plan) {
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
  setPotPlan(goal, plan);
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
        for (const t of month.transactions ?? []) balance += signedOn(t, itemId);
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
