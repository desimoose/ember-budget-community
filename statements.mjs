import { reconciliationEntries } from './accounting.mjs';
import { canRecord, kindOf, touches, signedOn } from './ledger.mjs';
import { matchIn } from './rules.mjs';
function findItemByIdOrName(p, idOrName) {
  if (!p || !p.groups) return null;
  for (const group of p.groups) {
    for (const item of group.items || []) {
      if (!canRecord(item)) continue;
      if (item.id === idOrName || item.name === idOrName) return item;
    }
  }
  return null;
}

function chooseItem(p, row) {
  if (!p || !p.groups) return null;
  if (row.itemId) {
    const item = findItemByIdOrName(p, row.itemId);
    if (item) return item.id;
  }
  if (row.category) {
    const item = findItemByIdOrName(p, row.category);
    if (item) return item.id;
  }
  const description = (row.description || '').toLowerCase();
  if (!description) return null;
  const matches = [];
  for (const group of p.groups) {
    for (const item of group.items || []) {
      if (!canRecord(item)) continue;
      if (item.name && description.includes(item.name.toLowerCase())) {
        matches.push(item);
      }
    }
  }
  if (matches.length === 1) return matches[0].id;
  return null;
}

function validateScope(s, p, accountId, period) {
  const account = s.accounts?.find((a) => a.id === accountId && a.profile === p.id);
  if (!account || s.selectedMonth !== period || s.selectedProfile !== p.id)
    throw Error('Select the account and budget month again.');
  return account;
}

export function reviewStatement(parsedRows, s, p, accountId, period) {
  const account = validateScope(s, p, accountId, period);
  const entries = reconciliationEntries(s, p, accountId, period);
  const decisions = (p.statementRows ?? []).filter((r) => r.accountId === accountId);
  const used = new Set(decisions.map((r) => r.entryId));
  const occurrences = new Map();
  return parsedRows
    .filter(
      (r) =>
        r.date.startsWith(period + '-') &&
        (!r.account ||
          [account.name.toLowerCase(), account.id.toLowerCase()].includes(
            r.account.trim().toLowerCase(),
          )),
    )
    .map((r) => {
      const full = [r.date, r.flow, r.amountCents, r.description.trim()];
      const key = JSON.stringify(full);
      const occurrence = (occurrences.get(key) ?? 0) + 1;
      occurrences.set(key, occurrence);
      const fingerprint = JSON.stringify([...full, occurrence]);
      const previous = decisions.find((d) => d.fingerprint === fingerprint);
      const delta = r.flow === 'credit' ? r.amountCents : -r.amountCents;
      const matches = entries.filter(
        (e) =>
          e.date === r.date &&
          e.amount === delta &&
          (!used.has(e.id) || previous?.entryId === e.id),
      );
      // F3: a rule comes before the name guess; a category the row names itself wins.
      const ruled =
        !r.itemId && !r.category ? matchIn(s, p, { description: r.description, accountId }) : null;
      return {
        ...r,
        accountId,
        itemId: ruled?.itemId || chooseItem(p, r),
        // E-3: the rule's payee goes with its category onto a new entry.
        ...(ruled?.payee ? { payee: ruled.payee } : {}),
        fingerprint,
        matches,
        targetId: previous ? previous.entryId : matches.length === 1 ? matches[0].id : null,
        decision: previous?.action ?? (matches.length ? 'link' : 'new'),
        saved: !!previous,
      };
    });
}

function categoryGroup(p, id) {
  return p.groups.find((g) => g.items.some((i) => canRecord(i) && i.id === id));
}

export function applyStatement(s, p, accountId, period, rows) {
  validateScope(s, p, accountId, period);
  if (p.closed) throw Error('Reopen this budget month to review its statement.');
  const entries = reconciliationEntries(s, p, accountId, period);
  p.statementRows ??= [];
  for (const row of rows) {
    const { amountCents, date, flow, fingerprint, decision } = row;
    const previous = p.statementRows.find(
      (r) => r.accountId === accountId && r.fingerprint === fingerprint,
    );
    if (previous) {
      if (!row.saved || previous.action !== decision || previous.entryId !== (row.targetId ?? null))
        throw Error('This statement changed. Preview it again.');
      continue;
    }
    if (row.saved || row.accountId !== accountId || !date.startsWith(period + '-'))
      throw Error('Statement selection changed. Preview it again.');
    const delta = flow === 'credit' ? amountCents : -amountCents;
    let entryId = null;
    if (decision === 'link') {
      const entry = entries.find(
        (e) => e.id === row.targetId && e.date === date && e.amount === delta,
      );
      if (
        !entry ||
        p.statementRows.some((r) => r.accountId === accountId && r.entryId === entry.id)
      )
        throw Error('Select a matching entry that has not already been linked.');
      entryId = entry.id;
    } else if (['both', 'new', 'manual-total'].includes(decision)) {
      const group = categoryGroup(p, row.itemId);
      if (!group) throw Error('Choose a budget category for each purchase.');
      const item = group.items.find((i) => i.id === row.itemId);
      const refund = kindOf(group) === 'income' ? flow === 'debit' : flow === 'credit';
      if (decision === 'manual-total') {
        if (refund || (item.actual ?? 0) < amountCents)
          throw Error('The remaining manual actual must cover the receipt.');
        item.actual -= amountCents;
      }
      const id = crypto.randomUUID();
      (p.transactions ??= []).push({
        id,
        date,
        amount: amountCents,
        refund,
        note: row.description.slice(0, 120),
        itemId: item.id,
        accountId,
        ...(row.payee ? { payee: row.payee } : {}),
      });
      entryId = 'txn:' + id;
    } else if (decision !== 'skip') throw Error('Choose a decision for every row.');
    p.statementRows.push({ accountId, fingerprint, action: decision, entryId, date, delta });
  }
}

export function projectedActual(p, rows, itemId) {
  const group = categoryGroup(p, itemId);
  if (!group) return null;
  let total = group.items.find((i) => i.id === itemId).actual;
  for (const t of p.transactions ?? []) {
    if (touches(t, itemId)) total = (total ?? 0) + signedOn(t, itemId);
  }
  for (const row of rows) {
    if (row.saved || row.itemId !== itemId || !['new', 'both'].includes(row.decision)) continue;
    const refund = kindOf(group) === 'income' ? row.flow === 'debit' : row.flow === 'credit';
    total = (total ?? 0) + (refund ? -row.amountCents : row.amountCents);
  }
  return total;
}
