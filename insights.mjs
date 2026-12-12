import { esc, money } from './format.mjs';
import { annual } from './ledger.mjs';

const cents = (value) => Number.isSafeInteger(value);

function profileTransactions(s, p) {
  const id = s?.selectedProfile;
  const all = [];
  for (const [key, month] of Object.entries(s?.months ?? {})) {
    if (key.endsWith(`|${id}`) && key.slice(0, 7) <= s.selectedMonth && month?.transactions)
      all.push(...month.transactions);
  }
  const currentKey = `${s?.selectedMonth}|${id}`;
  if (p?.transactions && s?.months?.[currentKey] !== p) {
    const index = all.findIndex((t) => t.date?.slice(0, 7) === s.selectedMonth);
    if (index < 0) all.push(...p.transactions);
    else {
      const current = s.months?.[currentKey]?.transactions ?? [];
      const ids = new Set(current.map((t) => t.id));
      all.splice(0, all.length, ...all.filter((t) => !ids.has(t.id)), ...p.transactions);
    }
  }
  return all;
}

function profileForTransaction(s, p, t) {
  const key = `${t.date?.slice(0, 7)}|${s?.selectedProfile}`;
  if (key === `${s?.selectedMonth}|${s?.selectedProfile}`) return p;
  return s?.months?.[key];
}

function categoryFor(p, itemId) {
  return p?.groups?.find((g) => g.items?.some((item) => item.id === itemId))?.id;
}

function accountData(s, p) {
  const transactions = profileTransactions(s, p);
  return (s?.accounts ?? [])
    .filter((a) => a.profile === s?.selectedProfile)
    .map((a) => {
      let balance = a.opening;
      for (const [key, month] of Object.entries(s.months ?? {})) {
        if (!key.endsWith('|' + s.selectedProfile) || key.slice(0, 7) > s.selectedMonth) continue;
        for (const transfer of month.transfers ?? []) {
          if (transfer.fromAccountId === a.id) balance -= transfer.amount;
          if (transfer.toAccountId === a.id) balance += transfer.amount;
        }
      }
      for (const t of transactions) {
        if (t.accountId !== a.id || !cents(t.amount) || t.amount < 0) continue;
        const category = categoryFor(profileForTransaction(s, p, t), t.itemId);
        const direction = category === 'income' ? 1 : -1;
        balance += (t.refund ? -1 : 1) * direction * t.amount;
      }
      return { ...a, balance };
    });
}

function yearRows(s) {
  const monthIndex = Math.max(0, Math.min(11, Number(s?.selectedMonth?.slice(5, 7) || 1) - 1));
  return annual(s).slice(0, monthIndex + 1);
}

function insightData(s) {
  const rows = yearRows(s);
  const totals = { income: 0, spending: 0, savings: 0 };
  const counts = { income: 0, spending: 0, savings: 0 };
  for (const row of rows)
    for (const key of Object.keys(totals)) {
      if (row[key] == null) continue;
      totals[key] += row[key];
      counts[key]++;
    }
  const forecast = Object.fromEntries(
    Object.keys(totals).map((key) => [
      key,
      counts[key] ? Math.round((totals[key] * 12) / counts[key]) : null,
    ]),
  );
  const displayTotals = Object.fromEntries(
    Object.keys(totals).map((key) => [key, counts[key] ? totals[key] : null]),
  );
  return { rows, totals, displayTotals, counts, forecast };
}

function accountScreen(s, p) {
  const currency = s.currency || 'CAD';
  const data = accountData(s, p);
  const worth = data.reduce((sum, account) => sum + account.balance, 0);
  const activity = profileTransactions(s, p)
    .filter((t) => t.accountId && data.some((a) => a.id === t.accountId))
    .sort((a, b) => b.date.localeCompare(a.date));
  return `<section class="insights-screen accounts-screen">
    <header class="section-heading"><div><p class="eyebrow">Balances and activity</p><h1>Accounts</h1></div></header>
    <section class="panel"><h2>Net worth</h2><p class="big">${money(worth, currency)}</p><p class="muted">Assets and liabilities are shown with signed balances.</p></section>
    <section class="panel"><h2>Your accounts</h2><div class="table-wrap"><table><thead><tr><th>Name</th><th>Type</th><th>Opening balance</th><th>Current balance</th><th></th></tr></thead><tbody>
    ${data.map((a) => `<tr><td>${esc(a.name)}</td><td>${a.kind === 'liability' ? 'Liability' : 'Asset'}</td><td>${money(a.opening, currency)}</td><td>${money(a.balance, currency)}</td><td><button class="text-button" data-action="edit-opening" data-account-id="${esc(a.id)}">Edit opening</button></td></tr>`).join('') || '<tr><td colspan="5">No accounts for this profile yet.</td></tr>'}
    </tbody></table></div></section>
    <section class="panel"><h2>Add an account</h2><form data-action="add-account" class="account-form"><label>Account name<input name="name" required maxlength="120" autocomplete="off"></label><label>Type<select name="kind"><option value="asset">Asset</option><option value="liability">Liability</option></select></label><label>Opening balance<input name="opening" inputmode="decimal" placeholder="0.00"></label><button class="button primary" type="submit">Add account</button></form></section>
    <section class="panel"><h2>Recent account activity</h2><div class="table-wrap"><table><thead><tr><th>Date</th><th>Account</th><th>Category</th><th>Note</th><th>Amount</th></tr></thead><tbody>
    ${
      activity
        .slice(0, 100)
        .map((t) => {
          const a = data.find((x) => x.id === t.accountId);
          const cat = categoryFor(profileForTransaction(s, p, t), t.itemId);
          const dir = cat === 'income' ? 1 : -1;
          return `<tr><td>${esc(t.date)}</td><td>${esc(a?.name)}</td><td>${esc(cat || 'Spending')}${t.refund ? ' · refund' : ''}</td><td>${esc(t.note || '')}</td><td>${money((t.refund ? -1 : 1) * dir * t.amount, currency)}</td></tr>`;
        })
        .join('') || '<tr><td colspan="5">No account activity through this month.</td></tr>'
    }
    </tbody></table></div></section>
  </section>`;
}

function insightsScreen(s) {
  const currency = s.currency || 'CAD';
  const data = insightData(s);
  const populated = Object.values(data.counts).some(Boolean);
  const rows = data.rows
    .map(
      (row) =>
        `<tr><th scope="row">${esc(row.month)}</th><td>${money(row.income, currency)}</td><td>${money(row.spending, currency)}</td><td>${money(row.savings, currency)}</td></tr>`,
    )
    .join('');
  const savingsRate =
    data.totals.income > 0 ? Math.round((data.totals.savings / data.totals.income) * 100) : null;
  const insight = !populated
    ? 'Add actual amounts to see trends and a forecast.'
    : data.totals.spending > data.totals.income
      ? 'Spending is above income so far this year. Review the largest expense categories for a practical place to adjust.'
      : savingsRate != null && savingsRate > 0
        ? `You have saved ${savingsRate}% of recorded income this year. Keep the pace and check it again next month.`
        : 'Income is covering recorded spending so far. Set a savings target to give the remaining amount a purpose.';
  return `<section class="insights-screen"><header class="section-heading"><div><p class="eyebrow">Year to date · ${esc(s.selectedMonth.slice(0, 4))}</p><h1>Insights</h1></div></header>
    <section class="metrics-grid"><article class="panel"><h2>Income</h2><p class="big">${money(data.displayTotals.income, currency)}</p></article><article class="panel"><h2>Spending</h2><p class="big">${money(data.displayTotals.spending, currency)}</p></article><article class="panel"><h2>Savings</h2><p class="big">${money(data.displayTotals.savings, currency)}</p></article></section>
    <section class="panel forecast-panel"><h2>Estimated full-year pace</h2><p class="muted">Annualised from months with recorded actuals. This is a simple estimate, not a prediction.</p><dl><dt>Income</dt><dd>${money(data.forecast.income, currency)}</dd><dt>Spending</dt><dd>${money(data.forecast.spending, currency)}</dd><dt>Savings</dt><dd>${money(data.forecast.savings, currency)}</dd><dt>Net cash flow (income − spending)</dt><dd>${money(data.forecast.income == null || data.forecast.spending == null ? null : data.forecast.income - data.forecast.spending, currency)}</dd></dl></section>
    <section class="panel"><h2>Monthly trends</h2><div class="table-wrap"><table><thead><tr><th>Month</th><th>Income</th><th>Spending</th><th>Savings</th></tr></thead><tbody>${rows || '<tr><td colspan="4">No data recorded yet.</td></tr>'}</tbody></table></div></section>
    <section class="panel actionable-insight"><h2>What to notice</h2><p>${esc(insight)}</p></section>
  </section>`;
}

export function accounts(s, p) {
  return accountScreen(s, p);
}
export function insights(s, p) {
  return insightsScreen(s, p);
}

export function bindInsights({ s, p, change, status }) {
  document
    .querySelectorAll('[data-action="add-account"], [data-action="edit-opening"]')
    .forEach((el) => {
      if (el.dataset.bound === 'true') return;
      el.dataset.bound = 'true';
      if (el.matches('form'))
        el.addEventListener('submit', (event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const name = new FormData(form).get('name')?.trim();
          const kind = new FormData(form).get('kind');
          const openingText = new FormData(form).get('opening')?.trim() || '0';
          if (!name || !['asset', 'liability'].includes(kind))
            return status('Enter a name and choose an account type.');
          const opening = parseAmount(openingText);
          if (opening == null) return status('Enter a valid opening balance.');
          change((st) => {
            st.accounts ??= [];
            st.accounts.push({
              id: `acct-${crypto.randomUUID()}`,
              profile: s.selectedProfile,
              name,
              opening: kind === 'liability' ? -Math.abs(opening) : opening,
              kind,
            });
          }, 'Add account');
        });
      else
        el.addEventListener('click', () => {
          const accountId = el.dataset.accountId;
          const value = window.prompt(
            'Opening balance in dollars (use a negative value for a liability):',
          );
          if (value == null) return;
          const opening = parseAmount(value);
          if (opening == null) return status('Enter a valid opening balance.');
          change((st) => {
            const account = st.accounts?.find((a) => a.id === accountId);
            if (!account) throw new Error('Account not found.');
            account.opening = account.kind === 'liability' ? -Math.abs(opening) : opening;
          }, 'Edit opening balance');
        });
    });
}

function parseAmount(text) {
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(text)) return null;
  const negative = text.startsWith('-');
  const [whole, fraction = ''] = (negative ? text.slice(1) : text).split('.');
  const value = Number(whole) * 100 + Number((fraction + '00').slice(0, 2));
  return Number.isSafeInteger(value) && value <= 1e12 ? (negative ? -value : value) : null;
}
