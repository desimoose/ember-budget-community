import { scheduledDay } from './ledger.mjs';
import { budgetStore, backupSent } from './workspace.mjs';
import { calculate } from './core.mjs';
import { backupPayload, loadState } from './state.mjs';
export function downloadJSON(seed) {
  const loaded = loadState(budgetStore(), seed);
  const { filename, contents, type } = backupPayload(loaded, loaded.state);
  download(filename, contents, type);
  if (!loaded.persistenceBlocked) backupSent('JSON download requested');
}
function download(filename, contents, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([contents], { type }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function csvCell(value) {
  let s = String(value ?? '');
  if (typeof value !== 'number' && /^[\s]*[=+\-@]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
export function exportCSV(state, profile) {
  const rows = [
    ['Profile', profile.name],
    ['Month', state.selectedMonth],
    ['Currency', state.currency],
    ['Section', 'Category', 'Source', 'Due day', 'Planned', 'Actual', 'Variance'],
  ];
  for (const g of calculate(profile).groups)
    for (const i of g.items) {
      const rule = state.schedules?.find((r) => r.profile === profile.id && r.itemId === i.id);
      rows.push([
        g.name,
        i.name,
        i.source,
        scheduledDay(state.selectedMonth, rule?.day ?? i.dueDay, rule?.active, rule),
        i.planned == null ? '' : i.planned / 100,
        i.actual == null ? '' : i.actual / 100,
        i.variance == null ? '' : i.variance / 100,
      ]);
    }
  download(
    `ember-budget-${state.selectedMonth}-${state.selectedProfile}.csv`,
    rows.map((row) => row.map(csvCell).join(',')).join('\r\n'),
    'text/csv;charset=utf-8',
  );
}
