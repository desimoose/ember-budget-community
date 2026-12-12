import { createState, getProfile, parseMoney } from './core.mjs';
export function monthToday(d = new Date()) {
  return String(d.getFullYear()) + '-' + String(d.getMonth() + 1).padStart(2, '0');
}
export function startPlan(s, seed, input) {
  if (Object.keys(s.months).length || s.accounts?.length || seed.source)
    throw Error('A budget already exists. Open Budget to edit it.');
  const amounts = ['income', 'housing', 'food', 'save'].map((k) => parseMoney(input[k] || ''));
  if (!amounts[0]) throw Error('Enter your expected income.');
  const p = getProfile(s, seed, input.month, s.selectedProfile);
  s.currency = input.currency;
  s.selectedMonth = input.month;
  for (const [id, value] of [
    'income-4',
    'bills-20',
    s.selectedProfile === 'profile-2' ? 'bills-36' : 'bills-35',
    'savings-44',
  ].map((id, i) => [id, amounts[i]])) {
    const item = p.groups.flatMap((g) => g.items).find((i) => i.id === id);
    if (value != null && !item) throw Error('Use Budget to set up your custom categories.');
    if (item) item.planned = value;
  }
}
export function spending(result) {
  const rows = result.groups
    .filter((g) => ['living', 'bills', 'business'].includes(g.id))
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
  const item = (id) => p.groups.flatMap((g) => g.items).find((i) => i.id === id);
  item('income-4').actual = 300000;
  item('bills-20').actual = 125000;
  item('living-21').planned = 10000;
  item('living-21').actual = 6500;
  item('savings-44').actual = 45000;
  const phone = p.groups.find((g) => g.id === 'bills').items[3];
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
      itemId: 'bills-35',
      refund: false,
      note: 'Market',
      accountId: 'acct-demo-0',
    },
  ];
  return s;
}
