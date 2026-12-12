import { demo, budgetStore } from './workspace.mjs';
import { STORAGE_KEY } from './state.mjs';
import { startPlan, spending, monthToday } from './plan.mjs';
import { billDay } from './features.mjs';
import { accountData } from './insights.mjs';
import { esc, money } from './format.mjs';
const $ = (q) => document.querySelector(q);
const pref = (k) => {
  try {
    return localStorage.getItem('ember-' + k);
  } catch {
    return null;
  }
};
const set = (k, v) => {
  try {
    localStorage.setItem('ember-' + k, v);
  } catch {
    /* optional */
  }
};
const theme = () => {
  document.documentElement.dataset.theme = pref('theme') || 'system';
};
theme();
const period = (m) =>
  new Date(m + '-01T12:00:00').toLocaleDateString('en', { month: 'long', year: 'numeric' });
function setup(ctx, root) {
  const { state: s, seed, commit, render } = ctx;
  root.innerHTML = `<section class="welcome10"><h1>Plan your first month</h1><p>Enter what you expect to earn. You can change every amount later.</p>
 <form id="start-plan">
 <div class="pair10"><label>Month<input name="month" type="month" required min="2000-01" max="2099-12" value="${esc(s.selectedMonth)}"></label>
 <label>Currency<select name="currency">${['CAD', 'USD', 'GBP', 'EUR'].map((c) => '<option ' + (s.currency === c ? 'selected' : '') + '>' + c + '</option>').join('')}</select></label></div>
 <label>Monthly income<input name="income" required inputmode="decimal" placeholder="3000" autocomplete="off"></label>
 <div class="pair10"><label>Rent or mortgage<input name="housing" inputmode="decimal" placeholder="Optional"></label><label>Groceries<input name="food" inputmode="decimal" placeholder="Optional"></label></div>
 <label>Savings goal for the month<input name="save" inputmode="decimal" placeholder="Optional"></label>
 <button class="button primary">Create my budget</button><span role="alert"></span></form>
 <div class="welcome-options"><a href="?demo=1">Try a sample month</a><button class="text-button" id="recover10">Restore a backup</button></div>
 <p class="fine10">Saved in this browser. Download a backup in Settings before changing devices.</p></section>`;
  $('#start-plan').onsubmit = (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target));
    if (commit((fresh) => startPlan(fresh, seed, data), 'First budget')) {
      render();
      window.scrollTo(0, 0);
    } else $('#start-plan [role=alert]').textContent = $('#save-status').textContent;
  };
  $('#recover10').onclick = () => {
    window.emberNavigate('settings');
    $('#backup-json')?.closest('article')?.scrollIntoView({ block: 'center' });
  };
}
function dashboard(ctx, root) {
  const { state: s, getComputed } = ctx,
    { profile: p, result: r } = getComputed();
  const cash = (n) => money(n, s.currency),
    a = spending(r);
  const rows = r.groups
    .filter((g) => ['living', 'business', 'bills'].includes(g.id))
    .flatMap((g) => g.items)
    .filter((i) => i.actual != null || i.planned != null);
  const due = r.groups
    .filter((g) => g.id !== 'income')
    .flatMap((g) => g.items)
    .map((i) => ({ ...i, day: billDay(s, i) }))
    .filter((i) => i.day && !p.paid?.includes(i.id))
    .sort((a, b) => a.day - b.day);
  const accounts = accountData(s, p);
  const heading = root.querySelector('h1');
  if (r.income !== null && r.remaining >= 0) heading.textContent = period(s.selectedMonth);
  const date = new Date(),
    elapsed =
      s.selectedMonth === monthToday()
        ? Math.round(
            (100 * date.getDate()) / new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate(),
          )
        : null;
  const pct = a.plan ? Math.round((a.spent * 100) / a.plan) : null;
  const line = (label, n) =>
    '<li><span>' + esc(label) + '</span><strong>' + esc(cash(n)) + '</strong></li>';
  const card = document.createElement('section');
  card.className = 'daily10';
  card.innerHTML = `<div class="money10"><span>${a.left < 0 ? 'Over spending plan' : 'Left in spending categories'}</span><strong>${cash(Math.abs(a.left))}</strong>
 <progress max="100" value="${Math.max(0, Math.min(100, pct ?? 0))}" aria-label="Spending plan used"></progress>
 <p>${cash(a.spent)} spent of ${cash(a.plan)}${pct == null ? '' : ' · ' + pct + '% used'}${elapsed === null ? '' : ' · ' + elapsed + '% of month elapsed'}</p>
 <details><summary>How this is calculated</summary><p>Bills, living and business plans minus recorded spending, including refunds and unplanned costs. Savings and debt are separate. Your bank balance may differ.</p>
 <ul>${rows.map((i) => line(i.name, (i.planned ?? 0) - (i.actual ?? 0))).join('')}</ul></details></div>
 <div class="due10"><button data-jump="bills">Upcoming bills <span>View bills</span></button><ul>${
   due
     .slice(0, 3)
     .map((i) =>
       line(
         String(i.day).padStart(2, '0') + ' · ' + i.name,
         i.planned == null ? null : Math.max(0, i.planned - (i.actual ?? 0)),
       ),
     )
     .join('') || '<li>Set a due date to see bills here.</li>'
 }</ul>
 <button data-jump="accounts">Accounts <span>${accounts.length ? 'View balances' : 'Add account'}</span></button><ul>${accounts
   .slice(0, 3)
   .map((i) => line(i.name, i.balance))
   .join('')}</ul></div>`;
  root.querySelector('.hero-summary')?.after(card);
  card
    .querySelectorAll('[data-jump]')
    .forEach((b) => (b.onclick = () => window.emberNavigate(b.dataset.jump)));
  const btn = document.createElement('button');
  btn.className = 'button primary add-desk';
  btn.textContent = '+ Add transaction';
  btn.onclick = () => window.dispatchEvent(new Event('ember-quick'));
  const open = root.querySelector('.page-heading .button');
  if (open) {
    open.className = 'button secondary';
    open.after(btn);
  }
}
function historyLabel() {
  let stamp;
  try {
    stamp = JSON.parse(pref('exported'));
  } catch {
    return null;
  }
  if (!stamp?.time) return null;
  return stamp;
}
function updateBackup() {
  const label = $('#export-date');
  if (!label) return;
  const stamp = historyLabel();
  label.textContent = stamp
    ? stamp.label + ' · ' + new Date(stamp.time).toLocaleString()
    : 'No export recorded on this device.';
}
window.addEventListener('ember-exported', updateBackup);
function settings(root) {
  const panel = document.createElement('section');
  panel.className = 'panel prefs10';
  panel.innerHTML = `<label>Appearance <select id="theme10"><option value="system">Device setting</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
 <label><input type="checkbox" id="remind10"> Remind me weekly to back up when I open Ember</label>
 <p id="export-date" role="status"></p>
 <details><summary>Move to another device or web address</summary><ol><li>On the old device, download a full JSON backup or save an encrypted copy below. Check that the file exists.</li><li>Open the new app. Back up anything already there first.</li><li>Choose Restore from JSON or Load encrypted copy. Review the totals before replacing all budgets.</li><li>Compare the month and balances on both devices before deleting anything. Later changes stay separate.</li></ol></details>`;
  root.querySelector('.page-heading').after(panel);
  $('#theme10').value = pref('theme') || 'system';
  $('#theme10').onchange = (e) => {
    set('theme', e.target.value);
    theme();
  };
  $('#remind10').checked = pref('remind') === 'yes';
  $('#remind10').onchange = (e) => set('remind', e.target.checked ? 'yes' : 'no');
  updateBackup();
}
window.addEventListener('ember-ready', ({ detail: ctx }) => {
  const root = $('.content');
  if (!root) return;
  document
    .querySelectorAll('.mobile-bottom-nav [data-view],.more-destinations [data-view]')
    .forEach((b) => {
      const icon = document.querySelector('.sidebar [data-view="' + b.dataset.view + '"] svg');
      if (icon) b.querySelector('span').replaceChildren(icon.cloneNode(true));
    });

  if (demo) {
    const status = $('#save-status');
    if (status && !status.classList.contains('error-text')) status.textContent = 'Demo only';
    const footer = $('.side-footer');
    if (footer) footer.textContent = 'Sample data only';
    const banner = document.createElement('div');
    banner.className = 'demo10';
    banner.innerHTML =
      '<span>Sample month · changes reset on reload</span><a href="./">Exit demo</a>';
    root.prepend(banner);
    if (ctx.view === 'settings') {
      root.innerHTML =
        '<h1>Sample settings</h1><p>Backups and recovery are disabled for sample data.</p><a href="./">Exit demo</a>';
      return;
    }
  }
  if (ctx.view === 'settings') settings(root);
  if (ctx.view === 'overview') {
    let saved;
    try {
      saved = JSON.parse(budgetStore().getItem(STORAGE_KEY));
    } catch {
      return;
    }
    if (
      !demo &&
      !ctx.seed.source &&
      saved &&
      !Object.keys(saved.months).length &&
      !saved.accounts?.length &&
      !saved.schedules?.length &&
      !saved.goals?.length
    ) {
      setup(ctx, root);
      return;
    }
    dashboard(ctx, root);
    if (
      !demo &&
      pref('remind') === 'yes' &&
      Date.now() - (historyLabel()?.time || 0) >= 604800000
    ) {
      const b = document.createElement('button');
      b.className = 'demo10';
      b.textContent = 'Time for a backup · Open Settings';
      b.onclick = () => window.emberNavigate('settings');
      root.prepend(b);
    }
  }
  if (
    ['import', 'close'].includes(ctx.view) &&
    !ctx.state.accounts?.some((a) => a.profile === ctx.state.selectedProfile)
  ) {
    const link = document.createElement('button');
    link.className = 'button secondary';
    link.textContent = 'Create an account';
    link.onclick = () => window.emberNavigate('accounts');
    root.querySelector('section')?.append(link);
  }
});
