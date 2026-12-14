import { createState, getProfile, parseMoney } from './core.mjs';
import { kindOf } from './ledger.mjs';
import { templateStructure } from './templates.mjs';
export function monthToday(d = new Date()) {
  return String(d.getFullYear()) + '-' + String(d.getMonth() + 1).padStart(2, '0');
}

// The four lines a first plan fills: income, housing, groceries and savings (PRD F9). A starter
// template names them in `roles`. Without one (Blank, or an older caller), the seed profile's
// lines are found by kind and position, which gives the same lines the seed always used:
// the first income line, the first bills line, the line named Grocery, and the first savings line.
export function planRoles(profile, template = null) {
  if (template) return template.roles;
  const lines = profile.groups.flatMap((g) => g.items);
  const first = (kind) => profile.groups.find((g) => kindOf(g) === kind)?.items[0]?.id ?? null;
  return {
    income: first('income'),
    housing: first('bills'),
    groceries: lines.find((i) => /^groc(ery|eries)$/i.test(i.name))?.id ?? null,
    savings: first('savings'),
  };
}

export function startPlan(s, seed, input) {
  if (Object.keys(s.months).length || s.accounts?.length || seed.source)
    throw Error('A budget already exists. Open Budget to edit it.');
  const amounts = ['income', 'housing', 'food', 'save'].map((k) =>
    parseMoney(input[k] || '', input.currency),
  );
  if (!amounts[0]) throw Error('Enter your expected income.');
  const template = input.template ?? null;
  s.currency = input.currency;
  s.selectedMonth = input.month;
  if (template) {
    // The budget keeps its structure, so later months without earlier months start from it.
    const budget = s.budgets.find((b) => b.id === s.selectedProfile);
    if (!budget) throw Error('Unknown profile.');
    budget.template = templateStructure(template);
    budget.name = template.name;
  }
  // A first-time user plans one budget. The seed's other budgets are empty here (no months or
  // accounts exist yet), so drop any that nothing refers to instead of showing "Budget 2" and
  // "Budget 3" beside it. More budgets can be added from Settings at any time.
  const used = (id) =>
    [s.schedules, s.goals, s.rules, s.importProfiles].some((list) =>
      (list ?? []).some((x) => x.profile === id || x.budgetId === id),
    );
  s.budgets = s.budgets.filter((b) => b.id === s.selectedProfile || used(b.id));
  const p = getProfile(s, seed, input.month, s.selectedProfile);
  const roles = planRoles(p, template);
  const lines = [roles.income, roles.housing, roles.groceries, roles.savings];
  lines.forEach((id, i) => {
    const value = amounts[i];
    const item = id == null ? undefined : findItem(p, id);
    if (value != null && !item) throw Error('Use Budget to set up your custom categories.');
    if (item) item.planned = value;
  });
}

export function spending(result) {
  const rows = result.groups
    .filter((g) => ['living', 'bills', 'business'].includes(kindOf(g)))
    .flatMap((g) => g.items);
  const total = (k) => rows.reduce((n, i) => n + (i[k] ?? 0), 0);
  const plan = total('planned'),
    spent = total('actual');
  return { plan, spent, left: plan - spent };
}

export function demoState(seed) {
  const s = createState(seed);
  startPlan(s, seed, {
    month: monthToday(),
    currency: 'CAD',
    income: '3000',
    housing: '1250',
    save: '500',
    food: '315',
  });
  const p = getProfile(s, seed, s.selectedMonth, s.selectedProfile);
  const roles = planRoles(p);
  const item = (id) => findItem(p, id);
  const living = p.groups.find((g) => kindOf(g) === 'living').items;
  const bills = p.groups.find((g) => kindOf(g) === 'bills').items;
  item(roles.income).actual = 300000;
  item(roles.housing).actual = 125000;
  // A demo-only sample spend line (Presto in the public seeds); not a starting-point role.
  const spend = living.find((i) => i.id === 'living-21') ?? living[0];
  spend.planned = 10000;
  spend.actual = 6500;
  item(roles.savings).actual = 45000;
  const phone = bills[3];
  phone.planned = 8500;
  phone.dueDay = 23;
  s.accounts = ['Chequing', 'Savings'].map((name, i) => ({
    name,
    id: 'acct-demo-' + i,
    kind: 'asset',
    opening: i ? 45000 : 75000,
    profile: s.selectedProfile,
  }));
  p.transactions = [
    {
      id: 'demo-market',
      amount: 10000,
      date: s.selectedMonth + '-02',
      itemId: roles.groceries,
      refund: false,
      note: 'Market',
      accountId: 'acct-demo-0',
    },
  ];
  return s;
}

function findItem(profile, id) {
  return profile.groups.flatMap((g) => g.items).find((i) => i.id === id);
}
