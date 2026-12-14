import { esc, money } from './format.mjs';
import { annual, kindOf, parts, direction } from './ledger.mjs';
import { parseAmount } from './parse.mjs';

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
  const group = p?.groups?.find((g) => g.items?.some((item) => item.id === itemId));
  return group ? kindOf(group) : undefined;
}

export function accountData(s, p) {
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
        balance += (t.refund ? -1 : 1) * direction(t, profileForTransaction(s, p, t)) * t.amount;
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
    <header class="section-heading"><div><h1>Accounts</h1></div></header>
    <section class="panel"><h2>Net worth</h2><p class="big">${money(worth, currency)}</p><p class="muted">Assets and liabilities are shown with signed balances.</p></section>
    <section class="panel"><h2>Your accounts</h2><div class="table-wrap"><table><thead><tr><th>Name</th><th>Type</th><th>Opening balance</th><th>Current balance</th><th></th></tr></thead><tbody>
    ${data.map((a) => `<tr><td>${esc(a.name)}</td><td data-label="Type">${a.kind === 'liability' ? 'Liability' : 'Asset'}</td><td data-label="Opening balance">${money(a.opening, currency)}</td><td data-label="Current balance">${money(a.balance, currency)}</td><td><button class="text-button" data-action="edit-opening" data-account-id="${esc(a.id)}">Edit opening</button></td></tr>`).join('') || '<tr><td colspan="5">No accounts for this profile yet.</td></tr>'}
    </tbody></table></div></section>
    <section class="panel"><h2>Add an account</h2><form data-action="add-account" class="account-form"><label>Account name<input name="name" required maxlength="120" autocomplete="off"></label><label>Type<select name="kind"><option value="asset">Asset</option><option value="liability">Liability</option></select></label><label>Opening balance<input name="opening" inputmode="decimal" placeholder="0.00"></label><button class="button primary" type="submit">Add account</button></form></section>
    <section class="panel"><h2>Recent account activity</h2><div class="table-wrap"><table><thead><tr><th>Date</th><th>Account</th><th>Category</th><th>Note</th><th>Amount</th></tr></thead><tbody>
    ${
      activity
        .slice(0, 100)
        .map((t) => {
          const a = data.find((x) => x.id === t.accountId);
          const month = profileForTransaction(s, p, t);
          const cat = categoryFor(month, parts(t)[0]?.itemId);
          const dir = direction(t, month);
          return `<tr><td>${esc(t.date)}</td><td data-label="Account">${esc(a?.name)}</td><td data-label="Category">${esc(cat || 'Spending')}${t.refund ? ' · refund' : ''}</td><td data-label="Note">${esc(t.note || '')}</td><td data-label="Amount">${money((t.refund ? -1 : 1) * dir * t.amount, currency)}</td></tr>`;
        })
        .join('') || '<tr><td colspan="5">No account activity through this month.</td></tr>'
    }
    </tbody></table></div></section>
  </section>`;
}

// PRD F10. Month-end balances of one budget's accounts for each month of a year, from
// accountData, the same function the Accounts screen uses. Liabilities keep their sign, as on the
// Accounts screen, so net = assets + liabilities. A month between the budget's first and last
// saved months has a figure even when it was never saved, as the Accounts screen shows one
// (balances carry forward). Months outside that range, or a budget with no accounts, are null (a
// gap), never zero.
export function netWorthSeries(state, budgetId, year) {
  const own = (state?.accounts ?? []).filter((a) => a.profile === budgetId);
  const saved = Object.keys(state?.months ?? {})
    .filter((key) => key.split('|')[1] === budgetId)
    .map((key) => key.slice(0, 7))
    .sort();
  return Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, '0')}`;
    if (!own.length || !saved.length || month < saved[0] || month > saved.at(-1))
      return { month, assets: null, liabilities: null, net: null };
    const p = state.months[`${month}|${budgetId}`];
    let assets = 0;
    let liabilities = 0;
    for (const a of accountData({ ...state, selectedProfile: budgetId, selectedMonth: month }, p))
      if (a.kind === 'liability') liabilities += a.balance;
      else assets += a.balance;
    return { month, assets, liabilities, net: assets + liabilities };
  });
}

const monthName = (month, style = 'long') =>
  new Date(month + '-01T12:00:00').toLocaleDateString('en', {
    month: style,
    ...(style === 'long' ? { year: 'numeric' } : {}),
  });

function netWorthYears(s) {
  const years = new Set([s.selectedMonth.slice(0, 4)]);
  for (const key of Object.keys(s.months ?? {}))
    if (key.endsWith('|' + s.selectedProfile)) years.add(key.slice(0, 4));
  return [...years].sort();
}

// Chart geometry in SVG units. The SVG stretches to its box, so month labels, the scale and the
// focused point are HTML laid over twelve equal columns that line up with x().
const W = 1200;
const H = 240;
const PAD = 30;

function readout(point, currency) {
  if (!point || point.net == null)
    return `<strong>No account data</strong> <span>${point ? esc(monthName(point.month)) : ''}</span>`;
  return `<strong>${esc(money(point.net, currency))}</strong> <span>at the end of ${esc(monthName(point.month))} · Assets ${esc(money(point.assets, currency))} · Liabilities ${esc(money(point.liabilities, currency))}</span>`;
}

export function netWorthPanel(s, year = s.selectedMonth.slice(0, 4)) {
  const currency = s.currency || 'CAD';
  const points = netWorthSeries(s, s.selectedProfile, year);
  const values = points.flatMap((p) => (p.net == null ? [] : [p.assets, p.liabilities, p.net]));
  const picker = `<label class="nw-year">Year<select data-action="net-worth-year">${netWorthYears(s)
    .map((y) => `<option ${y === year ? 'selected' : ''}>${esc(y)}</option>`)
    .join('')}</select></label>`;
  const head = `<header class="nw-head"><h2>Net worth</h2>${picker}</header>`;
  if (!values.length)
    return `<section class="panel net-worth" data-year="${esc(year)}">${head}<p class="muted">No account balances in ${esc(year)}. Add an account on the Accounts screen to see your net worth at each month end.</p></section>`;
  const max = Math.max(0, ...values);
  const min = Math.min(0, ...values);
  const span = max - min || 1;
  const x = (i) => ((i + 0.5) / 12) * W;
  const y = (v) => PAD + ((max - v) / span) * (H - 2 * PAD);
  const path = (key) => {
    const parts = [];
    let run = [];
    points.forEach((p, i) => {
      if (p[key] == null) {
        if (run.length) parts.push(run);
        run = [];
      } else run.push(`${x(i).toFixed(1)} ${y(p[key]).toFixed(1)}`);
    });
    if (run.length) parts.push(run);
    // A month on its own draws as a dot: a zero-length segment with a round cap.
    return parts.map((r) => 'M' + (r.length === 1 ? r[0] + 'L' + r[0] : r.join('L'))).join('');
  };
  const latest = points.findLast((p) => p.net != null);
  const pct = (v) => ((y(v) / H) * 100).toFixed(2);
  const cols = points
    .map((p, i) => {
      const label =
        p.net == null
          ? `${monthName(p.month)}: no account data`
          : `${monthName(p.month)}: net worth ${money(p.net, currency)}, assets ${money(p.assets, currency)}, liabilities ${money(p.liabilities, currency)}`;
      return `<button type="button" class="nw-col" data-nw-index="${i}" ${p.net == null ? '' : `data-nw-top="${pct(p.net)}"`} aria-label="${esc(label)}"><span aria-hidden="true">${esc(monthName(p.month, 'short'))}</span></button>`;
    })
    .join('');
  const rows = points
    .map((p) =>
      p.net == null
        ? `<tr><th scope="row">${esc(monthName(p.month))}</th><td colspan="3">No account data</td></tr>`
        : `<tr><th scope="row">${esc(monthName(p.month))}</th><td data-label="Assets">${esc(money(p.assets, currency))}</td><td data-label="Liabilities">${esc(money(p.liabilities, currency))}</td><td data-label="Net worth">${esc(money(p.net, currency))}</td></tr>`,
    )
    .join('');
  return `<section class="panel net-worth" data-year="${esc(year)}" data-points="${esc(JSON.stringify(points))}" data-currency="${esc(currency)}">${head}
    <p class="nw-readout">${readout(latest, currency)}</p>
    <figure class="nw-chart">
      <div class="nw-plot">
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true" focusable="false">
          <line class="nw-zero" x1="0" x2="${W}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" />
          <path class="nw-liabilities" d="${path('liabilities')}" />
          <path class="nw-assets" d="${path('assets')}" />
          <path class="nw-net" d="${path('net')}" />
        </svg>
        <span class="nw-scale nw-max">${esc(money(max, currency))}</span>
        <span class="nw-scale nw-min">${esc(money(min, currency))}</span>
        <span class="nw-dot" style="left:${(((points.indexOf(latest) + 0.5) / 12) * 100).toFixed(2)}%;top:calc(var(--nw-h) * ${pct(latest.net)} / 100)"></span>
        <div class="nw-cols" role="group" aria-label="Net worth by month, ${esc(year)}">${cols}</div>
      </div>
      <figcaption class="nw-key"><span class="key-net">Net worth</span><span class="key-assets">Assets</span><span class="key-liabilities">Liabilities</span></figcaption>
    </figure>
    <details class="nw-table"><summary>Show table</summary><div class="table-wrap"><table><thead><tr><th>Month end</th><th>Assets</th><th>Liabilities</th><th>Net worth</th></tr></thead><tbody>${rows}</tbody></table></div></details>
  </section>`;
}

function bindNetWorth(panel, s) {
  if (!panel || panel.dataset.bound === 'true') return;
  panel.dataset.bound = 'true';
  panel.querySelector('[data-action="net-worth-year"]')?.addEventListener('change', (event) => {
    const fresh = document.createElement('div');
    fresh.innerHTML = netWorthPanel(s, event.target.value);
    const next = fresh.firstElementChild;
    panel.replaceWith(next);
    bindNetWorth(next, s);
    next.querySelector('[data-action="net-worth-year"]')?.focus();
  });
  const points = JSON.parse(panel.dataset.points || '[]');
  const dot = panel.querySelector('.nw-dot');
  const out = panel.querySelector('.nw-readout');
  for (const col of panel.querySelectorAll('.nw-col')) {
    const show = () => {
      const i = Number(col.dataset.nwIndex);
      out.innerHTML = readout(points[i], panel.dataset.currency);
      if (dot) {
        dot.hidden = col.dataset.nwTop == null;
        dot.style.left = (((i + 0.5) / 12) * 100).toFixed(2) + '%';
        dot.style.top = `calc(var(--nw-h) * ${col.dataset.nwTop ?? 0} / 100)`;
      }
    };
    col.addEventListener('mouseenter', show);
    col.addEventListener('focus', show);
    col.addEventListener('click', show);
  }
}

function insightsScreen(s) {
  const currency = s.currency || 'CAD';
  const data = insightData(s);
  const populated = Object.values(data.counts).some(Boolean);
  const rows = data.rows
    .map(
      (row) =>
        `<tr><th scope="row">${esc(row.month)}</th><td data-label="Income">${money(row.income, currency)}</td><td data-label="Spending">${money(row.spending, currency)}</td><td data-label="Savings">${money(row.savings, currency)}</td></tr>`,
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
  return `<section class="insights-screen"><header class="section-heading"><div><h1>Insights</h1><p class="heading-copy">Year to date · ${esc(s.selectedMonth.slice(0, 4))}</p></div></header>
    <section class="metrics-grid"><article class="panel"><h2>Income</h2><p class="big">${money(data.displayTotals.income, currency)}</p></article><article class="panel"><h2>Spending</h2><p class="big">${money(data.displayTotals.spending, currency)}</p></article><article class="panel"><h2>Savings</h2><p class="big">${money(data.displayTotals.savings, currency)}</p></article></section>
    <section class="panel forecast-panel"><h2>Estimated full-year pace</h2><p class="muted">Annualised from months with recorded actuals. This is a simple estimate, not a prediction.</p><dl><dt>Income</dt><dd>${money(data.forecast.income, currency)}</dd><dt>Spending</dt><dd>${money(data.forecast.spending, currency)}</dd><dt>Savings</dt><dd>${money(data.forecast.savings, currency)}</dd><dt>Net cash flow (income − spending)</dt><dd>${money(data.forecast.income == null || data.forecast.spending == null ? null : data.forecast.income - data.forecast.spending, currency)}</dd></dl></section>
    ${netWorthPanel(s)}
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
  bindNetWorth(document.querySelector?.('.net-worth'), s);
  const signedCents = (text) =>
    parseAmount(text, { currency: s.currency || 'CAD', allowSign: true });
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
          let opening;
          try {
            opening = signedCents(openingText) ?? 0;
          } catch (error) {
            return status(error.message, true);
          }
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
          const value = window.prompt('Opening balance (use a negative value for a liability):');
          if (value == null) return;
          let opening;
          try {
            opening = signedCents(value);
          } catch (error) {
            return status(error.message, true);
          }
          if (opening == null) return status('Enter an opening balance.');
          change((st) => {
            const account = st.accounts?.find((a) => a.id === accountId);
            if (!account) throw new Error('Account not found.');
            account.opening = account.kind === 'liability' ? -Math.abs(opening) : opening;
          }, 'Edit opening balance');
        });
    });
}
