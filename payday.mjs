import { reconciliationEntries } from './accounting.mjs';
import { kindOf, scheduledDay, parts } from './ledger.mjs';

const validDate = (d) =>
  /^20\d\d-\d\d-\d\d$/.test(d) &&
  Number.isFinite(Date.parse(d)) &&
  new Date(d).toISOString().slice(0, 10) === d;
function safe(n) {
  if (!Number.isSafeInteger(n)) throw Error('Check the amounts before calculating.');
  return n;
}
function recorded(state, id, today, until) {
  const account = state.accounts?.find(
    (a) => a.profile === state.selectedProfile && a.id === id && a.kind === 'asset',
  );
  if (!account) throw Error('Choose a cash account in this budget.');
  let balance = account.opening;
  const events = [];
  for (const [key, m] of Object.entries(state.months)) {
    const period = key.slice(0, 7);
    if (key !== period + '|' + account.profile || period > until.slice(0, 7)) continue;
    for (const row of reconciliationEntries(state, m, id, period)) {
      if (row.date <= today) balance = safe(balance + row.amount);
      else if (row.date <= until)
        events.push({
          date: row.date,
          amount: row.amount,
          name: row.payee || row.note || (row.amount > 0 ? 'Recorded deposit' : 'Recorded payment'),
        });
    }
  }
  return { balance, events };
}
export const asOf = (state, id, today) => recorded(state, id, today, today).balance;

// A forecast never creates a budget month. Reuse only the line names and roles across months.
export function forecast(
  state,
  { account, today, until, cushion = 0, opening, preview = 0, on = today, income = false },
) {
  if (
    !validDate(today) ||
    !validDate(until) ||
    today >= until ||
    Date.parse(until) - Date.parse(today) > 366 * 86400000
  )
    throw Error('Choose a payday within the next year.');
  if (
    safe(preview) < 0 ||
    safe(cushion) < 0 ||
    (preview && (!validDate(on) || on < today || on > until))
  )
    throw Error('Use positive amounts and preview a date between today and payday.');
  const { balance, events } = recorded(state, account, today, until);
  const warnings = new Set();
  const id = state.selectedProfile;
  const keys = Object.keys(state.months)
    .filter((k) => k.endsWith('|' + id))
    .sort();
  const rules = (state.schedules ?? []).filter((r) => r.profile === id);
  const cursor = new Date(today);
  cursor.setUTCDate(1);
  while (cursor.toISOString().slice(0, 7) <= until.slice(0, 7)) {
    const month = cursor.toISOString().slice(0, 7);
    const m = state.months[month + '|' + id];
    const source = m ?? state.months[keys.filter((k) => k.slice(0, 7) < month).at(-1) ?? keys[0]];
    const lines = new Map();
    for (const group of source?.groups ?? [])
      for (const item of group.items)
        lines.set(item.id, { item, credit: kindOf(group) === 'income' });
    const due = [...rules];
    // A month not opened yet inherits its due-day lines from the month it would copy, so a
    // bill with a due day and no schedule still shows up (as a warning) instead of vanishing.
    for (const g of source?.groups ?? [])
      for (const i of g.items)
        if (i.dueDay && !rules.some((r) => r.itemId === i.id))
          due.push({ itemId: i.id, day: i.dueDay });
    for (const r of due) {
      if (r.accountId && r.accountId !== account) continue;
      const day = scheduledDay(month, r.day, r.active, r);
      if (!day) continue;
      const date = month + '-' + String(day).padStart(2, '0');
      if (date > until || (m?.paid?.includes(r.itemId) && !m.autoPaid?.includes(r.itemId)))
        continue;
      const { item, credit } = lines.get(r.itemId) ?? {};
      if (!item) {
        warnings.add('A scheduled category is missing. Review your bills.');
        continue;
      }
      if (credit && (!income || date <= today || date === until)) continue;
      const name = item.name;
      const tx = m?.transactions ?? [];
      if (tx.some((t) => !t.refund && t.date <= date && t.id === 's-' + date + '-' + item.id))
        continue;
      if (!r.accountId || !r.amount) {
        warnings.add(name + ' needs ' + (!r.accountId ? 'an account' : 'an amount') + ' in Calendar.');
        continue;
      }
      const matches = tx.filter(
        (t) =>
          !t.refund &&
          t.accountId === account &&
          t.date <= date &&
          parts(t).some((part) => part.itemId === item.id),
      );
      if (
        matches.some(
          (t) =>
            t.date === date &&
            parts(t).some((part) => part.itemId === item.id && part.amount === r.amount),
        )
      )
        continue;
      if (matches.length) {
        warnings.add(name + ' has a possible match. Check the date and amount in Calendar.');
        if (credit) continue;
      }
      if (date < today) {
        warnings.add(name + ' is overdue. Check whether it was paid.');
        continue;
      }
      events.push({ date, name, amount: credit ? r.amount : -r.amount });
    }
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  if (preview) events.push({ name: 'Preview only', amount: -preview, date: on, preview: true });
  events.sort((a, b) => a.date.localeCompare(b.date) || a.amount - b.amount);
  let running = safe(opening ?? balance),
    low = running,
    day = today;
  for (const event of events) {
    running = safe(running + event.amount);
    event.balance = running;
    if (running < low) {
      low = running;
      day = event.date;
    }
  }
  return { low, day, room: safe(low - cushion), events, warnings: [...warnings] };
}
