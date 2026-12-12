const cents = (value) => Number.isSafeInteger(value) && Math.abs(value) <= 1e12;
const text = (value) => typeof value === 'string' && value.length > 0 && value.length <= 120;
const validDate = (value) =>
  typeof value === 'string' &&
  /^20\d\d-\d\d-\d\d$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
function requireAccount(accounts, p, id) {
  const acc = accounts?.find((a) => a.id === id && a.profile === p.id);
  if (!acc) throw Error('Choose an account in the same budget.');
  return acc;
}
function verifyTransfer(p, accounts, t) {
  if (
    !t ||
    !text(t.id) ||
    !validDate(t.date) ||
    !cents(t.amount) ||
    t.amount <= 0 ||
    typeof t.note !== 'string' ||
    t.note.length > 120
  )
    throw Error('Enter a valid transfer date, amount and note.');
  requireAccount(accounts, p, t.fromAccountId);
  requireAccount(accounts, p, t.toAccountId);
  if (t.fromAccountId === t.toAccountId) throw Error('Choose different accounts for a transfer.');
}
function writable(p) {
  if (p.closed) throw Error('Reopen this month before editing.');
}
export function addTransfer(p, accounts, record) {
  writable(p);
  verifyTransfer(p, accounts, record);
  if (p.transfers?.some((t) => t.id === record.id)) throw Error('Transfer already exists.');
  (p.transfers ??= []).push({ ...record });
}
export function editTransfer(p, accounts, id, patch) {
  writable(p);
  const t = p.transfers?.find((t) => t.id === id);
  if (!t) throw Error('Transfer not found.');
  const next = { ...t, ...patch, id };
  verifyTransfer(p, accounts, next);
  Object.assign(t, next);
}
export function undoTransfer(p, id) {
  writable(p);
  if (!p.transfers?.some((t) => t.id === id)) throw Error('Transfer not found.');
  if (p.statementRows?.some((r) => r.entryId === 'transfer:' + id))
    throw Error('Release the statement match before undoing this transfer.');
  p.transfers = p.transfers.filter((t) => t.id !== id);
}
export function reconciliationEntries(s, p, accountId, period) {
  requireAccount(s.accounts, p, accountId);
  const entries = [];
  const incomeIds = new Set(p.groups.find((g) => g.id === 'income')?.items.map((i) => i.id));
  for (const t of p.transactions ?? []) {
    if (t.accountId !== accountId || !t.date.startsWith(period + '-')) continue;
    entries.push({
      id: 'txn:' + t.id,
      date: t.date,
      note: t.note,
      amount: t.amount * (incomeIds.has(t.itemId) ? 1 : -1) * (t.refund ? -1 : 1),
    });
  }
  for (const t of p.transfers ?? []) {
    if (
      !t.date.startsWith(period + '-') ||
      (t.fromAccountId !== accountId && t.toAccountId !== accountId)
    )
      continue;
    entries.push({
      id: 'transfer:' + t.id,
      date: t.date,
      note: t.note || 'Account transfer',
      amount: t.fromAccountId === accountId ? -t.amount : t.amount,
    });
  }
  return entries.sort((a, b) => a.date.localeCompare(b.date));
}
export function statementBasis(s, p, accountId, period) {
  const account = requireAccount(s.accounts, p, accountId);
  let opening = account.opening;
  const pending = new Map();
  const monthKeys = Object.keys(s.months)
    .filter((k) => k.endsWith('|' + p.id) && k.slice(0, 7) < period)
    .sort();
  for (const key of [...monthKeys, period + '|' + p.id]) {
    const month = key.slice(0, 7),
      profile = month === period ? p : s.months[key];
    for (const entry of reconciliationEntries(s, profile, accountId, month)) {
      if (pending.has(entry.id))
        throw Error('Two uncleared account entries have the same identifier.');
      pending.set(entry.id, entry);
    }
    if (month < period) {
      const rec = profile.reconciliations?.find((r) => r.accountId === accountId);
      if (rec) {
        opening = rec.ending;
        for (const id of rec.clearedIds) pending.delete(id);
      }
    }
  }
  return { opening, entries: [...pending.values()] };
}
function checkEnding(s, p, accountId, period, rec) {
  if (
    !cents(rec.ending) ||
    !Array.isArray(rec.clearedIds) ||
    new Set(rec.clearedIds).size !== rec.clearedIds.length
  )
    throw Error('Enter a valid ending balance and clear each entry once.');
  const { opening, entries } = statementBasis(s, p, accountId, period);
  const available = new Map(entries.map((e) => [e.id, e.amount]));
  let balance = opening;
  for (const id of rec.clearedIds) {
    if (!available.has(id))
      throw Error('A cleared entry changed. Review the account statement again.');
    balance += available.get(id);
  }
  if (balance !== rec.ending) throw Error('The statement ending and cleared balance do not match.');
}
export function saveReconciliation(s, p, accountId, period, { ending, clearedIds }) {
  writable(p);
  if (
    Object.entries(s.months).some(
      ([key, m]) =>
        key.endsWith('|' + p.id) &&
        key.slice(0, 7) > period &&
        m.reconciliations?.some((r) => r.accountId === accountId),
    )
  )
    throw Error('Reopen later account statements first.');
  const rec = { accountId, ending, clearedIds: [...clearedIds] };
  checkEnding(s, p, accountId, period, rec);
  p.reconciliations = [...(p.reconciliations ?? []).filter((r) => r.accountId !== accountId), rec];
}
function shape(obj, keys) {
  if (
    !obj ||
    typeof obj !== 'object' ||
    Object.keys(obj).length !== keys.length ||
    keys.some((k) => !Object.hasOwn(obj, k))
  )
    throw Error('Invalid statement or transfer record.');
}
export function validateAccountMonth(s, p, period) {
  for (const key of ['transfers', 'statementRows', 'reconciliations'])
    if (p[key] !== undefined && !Array.isArray(p[key])) throw Error('Invalid ' + key + ' list.');
  const ids = new Set();
  for (const t of p.transfers ?? []) {
    shape(t, ['id', 'fromAccountId', 'toAccountId', 'date', 'amount', 'note']);
    verifyTransfer(p, s.accounts, t);
    if (!t.date.startsWith(period + '-') || ids.has(t.id))
      throw Error('Duplicate transfer or incorrect month.');
    ids.add(t.id);
  }
  const fingerprints = new Set(),
    links = new Set(),
    byAccount = new Map();
  for (const r of p.statementRows ?? []) {
    shape(r, ['accountId', 'fingerprint', 'action', 'entryId', 'date', 'delta']);
    requireAccount(s.accounts, p, r.accountId);
    const fp = JSON.parse(r.fingerprint);
    const key = JSON.stringify([r.accountId, r.fingerprint]);
    if (
      JSON.stringify(fp) !== r.fingerprint ||
      !Array.isArray(fp) ||
      fp.length !== 5 ||
      fp[0] !== r.date ||
      !validDate(r.date) ||
      !r.date.startsWith(period + '-') ||
      !['debit', 'credit'].includes(fp[1]) ||
      !cents(fp[2]) ||
      fp[2] <= 0 ||
      typeof fp[3] !== 'string' ||
      !Number.isSafeInteger(fp[4]) ||
      fp[4] < 1 ||
      r.delta !== (fp[1] === 'credit' ? fp[2] : -fp[2]) ||
      fingerprints.has(key)
    )
      throw Error('Invalid statement fingerprint.');
    fingerprints.add(key);
    if (r.action === 'skip' && r.entryId === null) continue;
    if (!['link', 'new', 'both', 'manual-total'].includes(r.action))
      throw Error('Invalid statement decision.');
    if (!byAccount.has(r.accountId))
      byAccount.set(
        r.accountId,
        new Map(reconciliationEntries(s, p, r.accountId, period).map((e) => [e.id, e])),
      );
    const entry = byAccount.get(r.accountId).get(r.entryId),
      link = JSON.stringify([r.accountId, r.entryId]);
    if (
      !entry ||
      entry.amount !== r.delta ||
      entry.date !== r.date ||
      links.has(link) ||
      (r.action !== 'link' && !entry.id.startsWith('txn:'))
    )
      throw Error('Release the statement match before changing this entry.');
    links.add(link);
  }
  const accounts = new Set();
  for (const rec of p.reconciliations ?? []) {
    shape(rec, ['accountId', 'ending', 'clearedIds']);
    if (accounts.has(rec.accountId)) throw Error('Duplicate account statement.');
    accounts.add(rec.accountId);
    checkEnding(s, p, rec.accountId, period, rec);
  }
}

export function reopenStatement(s, p, accountId, period) {
  writable(p);
  if (
    Object.entries(s.months).some(
      ([k, m]) =>
        k.endsWith('|' + p.id) &&
        k.slice(0, 7) > period &&
        m.reconciliations?.some((r) => r.accountId === accountId),
    )
  )
    throw Error('Reopen the later account statement first.');
  p.reconciliations = (p.reconciliations ?? []).filter((r) => r.accountId !== accountId);
}
export function releaseMatch(p, accountId, fingerprint) {
  writable(p);
  if (p.reconciliations?.some((r) => r.accountId === accountId))
    throw Error('Reopen the account statement first.');
  p.statementRows = (p.statementRows ?? []).filter(
    (r) => r.accountId !== accountId || r.fingerprint !== fingerprint,
  );
}
