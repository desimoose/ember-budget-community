// Starting a month (PRD F9, TRD "F9 · Starting points"). Each function changes one month of one
// budget in state, and runs inside commitState like the rules in structure.mjs. Only open months
// change. Entries and paid flags are never copied.
import { copyPlan, signedOn, touches, kindOf } from './ledger.mjs';
import { templateStructure } from './templates.mjs';

// The average looks at this many earlier months that contain the line.
const AVERAGE_WINDOW = 3;

// A month with no amounts, entries or marks. A template only replaces a month that is empty.
export function monthIsEmpty(month) {
  const lines = month.groups.flatMap((g) => g.items);
  return (
    lines.every((i) => i.planned == null && i.actual == null) &&
    !month.transactions?.length &&
    !month.paid?.length &&
    !month.autoPaid?.length &&
    !month.transfers?.length &&
    !month.statementRows?.length &&
    !month.reconciliations?.length
  );
}

// Copies the planned amounts of the latest earlier month into this one. Actuals and entries stay
// behind, and planned amounts already in this month are kept (copyPlan with overwrite false).
export function startFromLastMonth(state, budgetId, month) {
  const earlier = Object.keys(state.months)
    .filter((key) => key.split('|')[1] === budgetId && key.slice(0, 7) < month)
    .sort()
    .at(-1);
  if (earlier === undefined) throw new Error('There is no earlier month to copy.');
  copyPlan(state.months[earlier], openMonth(state, budgetId, month), false);
}

// Replaces the sections of an empty month with a starter template's sections, all blank.
export function startFromTemplate(state, budgetId, month, template) {
  const target = openMonth(state, budgetId, month);
  if (!monthIsEmpty(target))
    throw new Error('This month is not empty. Start from a template only in an empty month.');
  target.groups = templateStructure(template).groups;
}

// The planned value a line would take: the average of its actuals in up to three earlier months.
// A month's actual is the manual actual plus its entries (the same sum calculate() uses). A month
// with neither is skipped. `months` and `actuals` list the counted months, `skipped` the rest.
export function averagePreview(state, budgetId, month, lineId) {
  const window = Object.keys(state.months)
    .filter((key) => key.split('|')[1] === budgetId && key.slice(0, 7) < month)
    .map((key) => ({ month: key.slice(0, 7), profile: state.months[key] }))
    .filter(({ profile }) => findItem(profile, lineId))
    .sort((a, b) => (a.month < b.month ? 1 : -1))
    .slice(0, AVERAGE_WINDOW)
    .reverse();
  const counted = [];
  const skipped = [];
  for (const { month: earlier, profile } of window) {
    const manual = findItem(profile, lineId).actual;
    const entries = (profile.transactions ?? []).filter((t) => touches(t, lineId));
    if (manual == null && entries.length === 0) {
      skipped.push(earlier);
      continue;
    }
    counted.push({
      month: earlier,
      actual: (manual ?? 0) + entries.reduce((sum, t) => sum + signedOn(t, lineId), 0),
    });
  }
  const total = counted.reduce((sum, c) => sum + c.actual, 0);
  const average = counted.length ? Math.round(total / counted.length) : null;
  // Refunds larger than spending give a negative average. A planned amount is never negative,
  // so `planned` (what applyAverage saves) stops at 0 and `clamped` says that happened.
  return {
    months: counted.map((c) => c.month),
    actuals: counted.map((c) => c.actual),
    skipped,
    average,
    planned: average === null ? null : Math.max(0, average),
    clamped: average !== null && average < 0,
  };
}

// The sentence the average preview shows when the plan was raised to 0, else ''.
export function averageNote(preview) {
  return preview.clamped
    ? 'Refunds were larger than spending, so the average is below zero. The plan will be set to 0.'
    : '';
}

// Sets this month's planned amount to the average, or 0 when the average is below zero. Refuses when there is nothing to average, or
// when the line is planned as a percentage (set it back to an amount first).
export function applyAverage(state, budgetId, month, lineId) {
  const { planned } = averagePreview(state, budgetId, month, lineId);
  if (planned === null) throw new Error('There are no earlier actuals to average.');
  const profile = openMonth(state, budgetId, month);
  const item = findItem(profile, lineId);
  if (!item) throw new Error('Unknown line.');
  if (item.rate != null) throw new Error('Set this line back to an amount first.');
  if (kindOf(profile.groups.find((g) => g.items.includes(item))) === 'income')
    throw new Error('Income lines are entered as amounts.');
  item.planned = planned;
}

function openMonth(state, budgetId, month) {
  const profile = state.months[`${month}|${budgetId}`];
  if (!profile) throw new Error('Open the month before starting it.');
  if (profile.closed) throw new Error('This month is closed. Reopen it to change its plan.');
  return profile;
}

function findItem(profile, lineId) {
  return profile.groups.flatMap((g) => g.items).find((i) => i.id === lineId);
}
