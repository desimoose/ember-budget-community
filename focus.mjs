import { parts } from './ledger.mjs';
import { esc, money } from './format.mjs';
const normalize = (x) =>
  String(x ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim();
export function findEntries(s, query) {
  const q = normalize(query);
  if (!q) return [];
  const out = [],
    id = s.selectedProfile;
  const prefs = new Map(
    (s.linePreferences ?? []).filter((r) => r.profile === id).map((r) => [r.item, r.note]),
  );
  const seen = new Set();
  const months = Object.keys(s.months)
    .filter((k) => k.endsWith('|' + id))
    .sort()
    .reverse();
  for (const key of months) {
    const m = s.months[key],
      month = key.slice(0, 7);
    const labels = new Map();
    for (const group of m.groups)
      for (const row of group.items) {
        labels.set(row.id, row.name);
        if (!seen.has(row.id) && normalize([row.name, prefs.get(row.id)].join(' ')).includes(q)) {
          seen.add(row.id);
          out.push({
            view: 'budget',
            id: row.id,
            label: row.name,
            month: s.months[s.selectedMonth + '|' + id]?.groups.some((g) =>
              g.items.some((i) => i.id === row.id),
            )
              ? s.selectedMonth
              : month,
            detail: group.name,
          });
        }
      }
    for (const t of [...(m.transactions ?? [])].reverse()) {
      const lines = parts(t)
        .map((part) => [labels.get(part.itemId), part.note].filter(Boolean).join(' '))
        .join(', ');
      const account = s.accounts?.find((a) => a.id === t.accountId && a.profile === id)?.name;
      if (
        normalize(
          [t.date, t.payee, t.note, lines, account, (t.amount / 100).toFixed(2)].join(' '),
        ).includes(q)
      )
        out.push({
          view: 'transactions',
          id: t.id,
          label: t.payee || t.note || lines,
          month,
          detail: t.date + ' · ' + money(t.amount, s.currency),
        });
    }
  }
  return out;
}
function line(s, id) {
  const p = s.months[s.selectedMonth + '|' + s.selectedProfile];
  const row = p?.groups.flatMap((g) => g.items).find((i) => i.id === id);
  if (!row || p.closed) throw Error('Reopen the month or refresh your budget first.');
  return row;
}
export function saveLine(s, id, note, star) {
  line(s, id);
  if (note.length > 500) throw Error('Keep notes to 500 characters.');
  s.version = 4;
  s.linePreferences = (s.linePreferences ?? []).filter(
    (r) => r.profile !== s.selectedProfile || r.item !== id,
  );
  if (note.trim() || star)
    s.linePreferences.push({ profile: s.selectedProfile, item: id, note: note.trim(), star });
}
export function reverseCell(s, r) {
  if (s.selectedMonth !== r.month || s.selectedProfile !== r.profile)
    throw Error('Return to the edited month first.');
  const row = line(s, r.id);
  if (row[r.field] !== r.after)
    throw Error('This amount changed since your edit. Refresh before continuing.');
  row[r.field] = r.before;
}
export function linePreference(s, id) {
  return s.linePreferences?.find((r) => r.profile === s.selectedProfile && r.item === id);
}
export function searchResults(items) {
  return (
    items
      .slice(0, 60)
      .map(
        (r, i) =>
          `<button type="button" data-match="${i}"><span>${esc(r.label)}</span><small>${r.view === 'budget' ? 'Category · ' + r.month + ' · ' : ''}${esc(r.detail)}</small></button>`,
      )
      .join('') || '<p>No matches in this budget.</p>'
  );
}
