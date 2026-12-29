import { scheduledDay } from './ledger.mjs';
import { budgetStore, backupSent } from './workspace.mjs';
import { calculate } from './core.mjs';
import { native, saveFile } from './platform.mjs';
import { backupPayload, loadState } from './state.mjs';
export async function downloadJSON(seed) {
  const loaded = loadState(budgetStore(), seed);
  const { filename, contents, type } = backupPayload(loaded, loaded.state);
  const saved = await exportFile(filename, contents, type);
  if (saved && !loaded.persistenceBlocked) backupSent(native ? 'JSON file saved' : 'JSON download requested');
}
// Saves a file and reports a failure where the save status already is.
let before;
export async function exportFile(filename, contents, type) {
  const status = document.querySelector('#save-status');
  try {
    const saved = await saveFile(filename, contents, type);
    // A file that worked takes back an earlier failure, but never another message.
    if (saved && status && before?.shown === status.textContent) {
      status.textContent = before.text;
      status.classList.toggle('error-text', before.error);
    }
    if (saved) before = undefined;
    return saved;
  } catch (error) {
    if (status) {
      if (before?.shown !== status.textContent)
        before = { text: status.textContent, error: status.classList.contains('error-text') };
      status.textContent = 'File not saved. ' + (error.message || 'Try another location.');
      status.classList.add('error-text');
      before.shown = status.textContent;
    }
    return false;
  }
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
  exportFile(
    `ember-budget-${state.selectedMonth}-${state.selectedProfile}.csv`,
    rows.map((row) => row.map(csvCell).join(',')).join('\r\n'),
    'text/csv;charset=utf-8',
  );
}
