// Starter templates for F9 (TRD "F9 · Starting points"). A template is a version 2 budget
// structure with every amount blank, plus `roles`: the line IDs that hold income, housing,
// groceries and savings. plan.mjs reads the roles instead of assuming fixed line IDs.
import { validateBackup } from './core.mjs';

export const TEMPLATE_IDS = ['renter', 'family', 'freelancer', 'student'];
const ROLES = ['income', 'housing', 'groceries', 'savings'];

// Loads one starter template and checks it the way a backup is checked: the structure is put
// into a throwaway one-month ledger and run through validateBackup. The role lines must exist.
export async function loadTemplate(id, fetchImpl = fetch) {
  if (!TEMPLATE_IDS.includes(id)) throw new Error('Choose a starter template.');
  const response = await fetchImpl(`./data/templates/${id}.json`);
  if (!response.ok) throw new Error(`Could not load the ${id} starter.`);
  const template = await response.json();
  if (template.id !== id || template.version !== 2) throw new Error(`Invalid ${id} starter.`);
  const groups = templateStructure(template).groups;
  validateBackup({
    version: 2,
    currency: 'CAD',
    months: { '2027-01|profile-1': { id: 'profile-1', name: template.name, groups } },
    selectedMonth: '2027-01',
    selectedProfile: 'profile-1',
    budgets: [{ id: 'profile-1', name: template.name, archived: false, template: null }],
  });
  const lines = new Set(groups.flatMap((g) => g.items.map((i) => i.id)));
  for (const role of ROLES)
    if (!lines.has(template.roles?.[role]))
      throw new Error(`The ${id} starter has no ${role} line.`);
  return { ...template, groups };
}

// The structure a new budget or month starts with: a deep copy with every amount blank.
export function templateStructure(template) {
  return {
    groups: structuredClone(template.groups).map((group) => ({
      ...group,
      items: group.items.map((item) => ({ ...item, planned: null, actual: null })),
    })),
  };
}

// The starting-point choice for the first-visit form (PRD F9, APP_FLOW "First visit"). The names
// and summaries are fixed here so the form renders before any template file loads. Blank keeps
// the standard sections and is the default, so the form works as before when nothing is chosen.
const STARTERS = [
  ['renter', 'Renter', 'Rent, utilities, transit and a savings line.'],
  ['family', 'Family', 'Housing, childcare, groceries and kids’ activities, with a savings line.'],
  ['freelancer', 'Freelancer', 'Client income, business costs, a tax set-aside and savings.'],
  ['student', 'Student', 'Tuition, books, rent and part-time income, with an emergency fund.'],
  ['blank', 'Blank', 'The standard sections, every amount empty.'],
];
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export function starterFieldset() {
  const options = STARTERS.map(
    ([id, name, summary]) =>
      `<label class="starter-option"><input type="radio" name="starter" value="${id}"${id === 'blank' ? ' checked' : ''}><span><strong>${escapeHtml(name)}</strong><small>${escapeHtml(summary)}</small></span></label>`,
  ).join('');
  return `<fieldset class="starter-choice"><legend>Pick a starting point</legend>${options}</fieldset>`;
}
// Turns the form's `starter` value into the `template` startPlan expects.
export async function withStarter(data, fetchImpl = fetch) {
  const { starter = 'blank', ...rest } = data;
  if (starter === 'blank') return rest;
  return { ...rest, template: await loadTemplate(starter, fetchImpl) };
}
