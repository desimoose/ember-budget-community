import { budgetStore, backupSent } from './workspace.mjs';
import { esc, money as format, inputValue } from './format.mjs';
import { parseMoney, getProfile } from './core.mjs';
import { readAnyVersion } from './schema.mjs';
import {
  rows,
  annual,
  months,
  progress,
  copyPlan,
  scheduledDay,
  billReminders,
  createPot,
  potPlan,
  setPotPlan,
  movePot,
  canRecord,
  kindOf,
} from './ledger.mjs';
import { copies, deleteCopy, seal, unseal, sendFile } from './vault.mjs';
import { STORAGE_KEY } from './state.mjs';
import { bindActivity } from './activity.mjs';
import { bindInsights } from './insights.mjs';
import { bindImports } from './imports.mjs';
import { bindRules } from './rules.mjs';
import { bindAppImport } from './import-apps.mjs';
import { bindPhase9 } from './phase9-ui.mjs';
import { bindClose } from './close.mjs';

const short = (m) => new Date(m + '-01T12:00').toLocaleString('en', { month: 'short' });
const options = (p, groups) =>
  p.groups
    .filter((g) => !groups || groups.includes(kindOf(g)))
    .map(
      (g) =>
        `<optgroup label="${esc(g.name)}">${g.items.filter(canRecord).map((i) => `<option value="${esc(i.id)}">${esc(i.name)}</option>`).join('')}</optgroup>`,
    )
    .join('');
const heading = (_s, title, copy) =>
  `<div class="page-heading compact-heading"><div><h1>${title}</h1><p class="heading-copy">${copy}</p></div></div>`;
const number = (name, label, min = '0.01') =>
  `<label>${label}<input type="text" inputmode="decimal" autocomplete="off" required name="${name}" ${min === '0' ? 'value="0"' : ''}></label>`;

export function rollover(s) {
  const savedMonths = Object.entries(s.months ?? {})
    .filter(([key]) => key.endsWith('|' + s.selectedProfile))
    .map(([key]) => key.split('|')[0])
    .filter((m) => m !== s.selectedMonth)
    .sort((a, b) => b.localeCompare(a));
  const defaultMonth = savedMonths.find((m) => m < s.selectedMonth) || savedMonths[0] || '';
  const formatMonth = (m) => {
    const [year] = m.split('-');
    return `${short(m)} ${year}`;
  };
  const optionsHtml = savedMonths.length
    ? savedMonths
        .map(
          (m) =>
            `<option value="${m}" ${m === defaultMonth ? 'selected' : ''}>${formatMonth(m)}</option>`,
        )
        .join('')
    : '<option value="">No saved months</option>';
  return `<details class="panel roll"><summary>Copy a monthly plan</summary><form class="flow" id="roll">
    <label>Copy from<select name="source">${optionsHtml}</select></label>
    <label><input type="checkbox" name="overwrite"> Overwrite existing planned amounts</label>
    <p>Fill empty plans and due days in ${formatMonth(s.selectedMonth)}. Keep actuals, payments and transactions.</p>
    <button class="button secondary">Copy plan</button></form></details>`;
}

const match = (s, id) => (r) => r.profile === s.selectedProfile && r.itemId === id;
export function billDay(s, i) {
  const rule = s.schedules?.find(match(s, i.id));
  return scheduledDay(s.selectedMonth, rule?.day ?? i.dueDay, rule?.active, rule);
}
export function reminderSelect(days) {
  return `<label>In-app reminder<select name="reminderDays"><option value="">Off</option>${[
    0,
    1,
    2,
    3,
    5,
    7,
    14,
    21,
    30,
    31,
    ...(days != null ? [days] : []),
  ]
    .filter((v, i, a) => a.indexOf(v) === i)
    .sort((a, b) => a - b)
    .map(
      (n) =>
        `<option value="${n}" ${n === days ? 'selected' : ''}>${n === 0 ? 'On the due date' : n === 1 ? '1 day before' : n + ' days before'}</option>`,
    )
    .join('')}</select></label>`;
}
export function reminderPanel(s) {
  const alerts = billReminders(s);
  if (!alerts.length) return '';
  const entry = ({ month, item, date, days }) => {
    const label =
      days < 0
        ? -days + ' day' + (days === -1 ? '' : 's') + ' overdue'
        : days === 0
          ? 'Due today'
          : days === 1
            ? 'Due tomorrow'
            : 'Due in ' + days + ' days';
    return `<button type="button" data-reminder-month="${month}" data-bill="${esc(item.id)}"><span>${esc(item.name)} <time datetime="${date}">${new Date(date + 'T12:00').toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' })}</time></span><strong>${label} →</strong></button>`;
  };
  return `<section class="panel bill-alerts"><h2>Bill reminders (${alerts.length})</h2>${alerts.slice(0, 3).map(entry).join('')}${alerts.length > 3 ? `<details><summary>Show ${alerts.length - 3} more</summary>${alerts.slice(3).map(entry).join('')}</details>` : ''}</section>`;
}
export function billReminderControl(s, i) {
  const lead = s.schedules?.find(match(s, i.id))?.reminderDays;
  return `<button type="button" class="button secondary" data-edit-schedule="${esc(i.id)}">${lead == null ? 'Set reminder' : lead === 0 ? 'Remind on due date' : 'Remind ' + lead + ' day' + (lead === 1 ? '' : 's') + ' before'}</button>`;
}
export function schedule(s, p) {
  return `<details class="panel roll"><summary>Manage recurring bills</summary><form class="flow" id="schedule"><label>Category<select name="itemId">${options(p, ['bills', 'business', 'debt', 'living', 'savings', 'adjustments', 'income'])}</select></label><label>Due day<input required name="day" type="number" min="1" max="31" value="1"></label>${reminderSelect()}<label>Amount<input name="amount" inputmode="decimal" autocomplete="off" placeholder="Optional"></label><label>Account<select name="accountId"><option value="">None</option>${(
    s.accounts ?? []
  )
    .filter((a) => a.profile === p.id)
    .map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`)
    .join(
      '',
    )}</select></label><label>First month<input type="month" name="startMonth" min="2000-01" max="2099-12"></label><label>Last month (optional)<input type="month" name="endMonth" min="2000-01" max="2099-12"></label><fieldset><legend>Months due</legend>${months.map((m, i) => `<label><input type="checkbox" name="active" checked value="${i + 1}">${short(m)}</label>`).join('')}</fieldset><button class="button primary">Save schedule</button></form><p>Open Home to see reminders for unpaid bills in open months. Ember doesn’t send phone notifications. Marking a bill paid leaves Actual unchanged.</p><p>Copy your plan to keep custom categories. A scheduled amount fills a blank plan in a new month. On the due date, Home lets you record the payment.</p></details>`;
}
const planFields = (plan = {}) => `
<label>Target date<input type="date" name="deadline" min="2000-01-01" max="2099-12-31" value="${esc(plan.deadline)}"></label>
<label>First payday<input type="date" name="payday" min="2000-01-01" max="2099-12-31" value="${esc(plan.payday)}"></label>
<label>Pay frequency<select name="cadence">
${[
  ['weekly', 'Weekly'],
  ['biweekly', 'Every two weeks'],
  ['monthly', 'Monthly'],
]
  .map(
    ([value, label]) =>
      `<option value="${value}" ${plan.cadence === value ? 'selected' : ''}>${label}</option>`,
  )
  .join('')}
</select></label>`;
const planFrom = ({ deadline, payday, cadence }) =>
  deadline || payday ? { deadline, payday, cadence } : undefined;
const potDate = (date) =>
  new Date(date + 'T12:00').toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

function potSuggestion(s, g) {
  const plan = potPlan(s, g);
  if (!plan) return '';
  const deadline = potDate(g.plan.deadline);
  if (!plan.count)
    return `<small class="pot-suggestion">No paydays left through ${deadline}. Edit your dates to keep planning.</small>`;
  return `<section class="pot-suggestion"><div><strong>${format(plan.cents, s.currency)} next payday</strong>
  <small>${plan.count} payday${plan.count === 1 ? '' : 's'} left through ${deadline}. Next on ${potDate(plan.next)}. Based on savings through ${new Date(s.selectedMonth + '-01T12:00').toLocaleDateString('en', { month: 'long', year: 'numeric' })}.</small></div>
  <button type="button" class="button secondary" data-pot-preview="${plan.cents}" data-pot-date="${plan.next}">Preview transfer</button></section>`;
}

function pots(s, p) {
  const all = (s.goals ?? []).filter(
    (g) => g.profile === p.id && g.kind === 'savings' && g.itemId.startsWith('pot-'),
  );
  const money = (n) => format(n, s.currency);
  return `<section class="panel records pots"><h2>Savings pots</h2>
<p>Set money aside for a specific purpose. Adding money counts once in Savings. Release it before recording what you spend. Your bank balances stay separate.</p>
${all
  .map((g) => {
    const n = progress(s, g),
      pct = Math.max(0, Math.min(100, Math.floor((100 * n) / g.target)));
    return `<article><div class="track"><strong>${esc(g.name)}</strong><small>${money(n)} of ${money(g.target)} · ${n >= g.target ? 'Target reached' : money(g.target - n) + ' to go'}</small><progress aria-label="${esc(g.name)}" max="100" value="${pct}"></progress></div><b>${pct}%</b>
 ${potSuggestion(s, g)}
 ${p.closed ? '' : `<button type="button" class="button secondary" data-plan-pot aria-expanded="false">${g.plan ? 'Edit dates' : 'Plan by payday'}</button><details><summary>Manage pot</summary><form class="flow" data-pot="${esc(g.itemId)}"><label>For ${esc(s.selectedMonth)}<select name="direction"><option value="save">Add money</option><option value="release">Release money</option></select></label>${number('amount', 'Amount')}<button class="button primary">Record</button></form><button class="button secondary" data-forget="${esc(g.itemId)}">Stop tracking</button> <small>Entries stay in your ledger.</small></details>`}</article>
${p.closed ? '' : `<form hidden class="flow pot-edit" data-pot-plan="${esc(g.itemId)}"><strong>Paydays for ${esc(g.name)}</strong>${planFields(g.plan)}<button class="button primary">Save dates</button><button type="button" class="button secondary" data-cancel-plan>Cancel</button><small>Clear both dates to remove this plan. No money moves automatically.</small><small role="alert"></small></form>`}`;
  })
  .join('')}
${
  p.closed
    ? '<p>Choose an open month to change pots.</p>'
    : `<details ${all.length ? '' : 'open'}><summary>New savings pot</summary><div class="pot-presets">${['Gifts', 'Life events', 'Vacation', 'Home repairs'].map((name) => `<button type="button" class="button secondary" data-preset="${name}">${name}</button>`).join('')}</div>
<form id="new-pot" class="flow"><label>Pot name<input name="name" required maxlength="80" placeholder="Or name your own"></label>${number('target', 'Savings target')}${number('opening', 'Already set aside', '0')}<details><summary>Plan by payday (optional)</summary><small>Enter both dates to see the amount to set aside each payday. The estimate updates as dates pass. No money moves automatically.</small><div class="flow">${planFields()}</div></details><button class="button primary">Create pot</button></form></details>`
}
<p role="alert" id="pot-notice"></p></section>`;
}
export function goals(s, p) {
  const money = (n) => format(n, s.currency);
  return (
    heading(
      s,
      'Savings & debt',
      'Progress includes actual contributions and payments from all saved months through the selected month.',
    ) +
    pots(s, p) +
    `<form class="panel flow" id="goal"><label>Savings or debt line<select name="itemId">${options(p, ['savings', 'debt'])}</select></label><label>Name<input name="name" placeholder="Emergency fund" required maxlength="100"></label>${number('target', 'Goal or starting debt')}${number('opening', 'Savings before tracking', '0')}<button class="button primary">Save tracker</button></form>
<section class="panel records"><h2>Through this month</h2><p>One tracker per line. Debt assumes all payments reduce principal. Interest and new borrowing are excluded.</p>${
      (s.goals ?? [])
        .filter((g) => g.profile === s.selectedProfile && !g.itemId.startsWith('pot-'))
        .map((g) => {
          const n = progress(s, g),
            pct = Math.min(100, Math.floor((n / g.target) * 100));
          return `<article><div class="track"><strong>${esc(g.name)}</strong><small>${g.kind === 'debt' ? 'Paid' : 'Saved'} ${money(n)} of ${money(g.target)} · ${money(Math.max(0, g.target - n))} left</small><progress aria-label="${esc(g.name)}" max="100" value="${pct}"></progress></div><b>${pct}%</b><button class="button secondary" data-forget="${esc(g.itemId)}">Remove</button></article>`;
        })
        .join('') || '<p>Choose a savings or debt category above to start tracking.</p>'
    }</section>`
  );
}
export function year(s) {
  const data = annual(s),
    fields = ['income', 'spending', 'savings'],
    totals = Object.fromEntries(
      fields.map((k) => [k, data.reduce((n, r) => (r[k] == null ? n : (n ?? 0) + r[k]), null)]),
    );
  const yearNum = s.selectedMonth.slice(0, 4);
  return (
    heading(
      s,
      `${yearNum} in review`,
      'Actual amounts by month. Spending includes deductions and debt payments. A dash means no entry.',
    ) +
    `<section class="panel records year"><table><thead><tr><th>Month</th><th>Income</th><th>Spending</th><th>Savings</th><th>Left</th></tr></thead><tbody>${[...data, totals].map((r) => `<tr><th>${r.month ? short(r.month) : 'Total'}</th>${[...fields.map((k) => r[k]), r.income == null ? null : r.income - (r.spending ?? 0) - (r.savings ?? 0)].map((v) => `<td>${format(v, s.currency)}</td>`).join('')}</tr>`).join('')}</tbody></table></section>`
  );
}
export const recovery = `<article class="panel setting-card"><h2>Recovery copies on this device</h2><p>This browser keeps up to 10 automatic saves and 10 named checkpoints, including copies made before restoring. The oldest in each group drops off first. Clearing site data removes both groups.</p><div id="copies" aria-live="polite">Checking backups…</div><div class="checkpoint-row"><label>Checkpoint label<input id="checkpoint-label" maxlength="80" placeholder="Optional"></label><button class="button secondary" id="checkpoint">Save named checkpoint</button></div></article>
<article class="panel setting-card"><h2>Move an encrypted copy</h2><p>Save a .ember file to a private folder or USB drive. Check that it exists before switching devices. The file has its own passphrase. Changing your ledger’s master passphrase does not change this file. Loading replaces all budgets. Keep your passphrase separately. Ember cannot reset it.</p><label>Passphrase (12+ characters)<input id="secret" type="password" autocomplete="off"></label><div class="setting-actions"><button class="button secondary" id="send">Save encrypted copy</button><button class="button secondary" id="receive">Load encrypted copy</button><input hidden type="file" id="encrypted" accept=".ember"><button class="button secondary" id="update-file" hidden>Update shared file</button></div><p id="transfer" role="status"></p></article>
<article class="panel setting-card"><h2>Install Ember</h2><p id="offline">Checking offline support…</p><button class="button secondary" hidden id="install">Install app</button><p>In Edge or Chrome, use the browser’s Install app menu. On iPhone, use Safari’s Share menu and Add to Home Screen. On Android, open Chrome’s menu and choose Add to Home screen, then Install. Use Settings to download a full backup before switching devices.</p></article>`;

let prompt,
  handle,
  previous,
  transferring = false;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  prompt = e;
  const b = document.querySelector('#install');
  if (b) b.hidden = false;
});

export function bindFeatures({ s, p, seed, commit, render, restore, status, blocked }) {
  const $ = (q) => document.querySelector(q);
  const change = (fn, label) => {
    const success = commit((latest) => {
      if (latest.selectedMonth !== s.selectedMonth || latest.selectedProfile !== p.id)
        throw Error('Selection changed. Reload first.');
      fn(latest, getProfile(latest, seed, s.selectedMonth, p.id));
    }, label);
    if (success) render();
    return success;
  };
  // Saves without re-rendering, for screens that keep work in progress (import review, rules).
  const quiet = (fn, label) =>
    commit((latest) => {
      if (latest.selectedMonth !== s.selectedMonth || latest.selectedProfile !== p.id)
        throw Error('Selection changed. Reload first.');
      fn(latest);
    }, label);

  bindActivity({ s, p, change, render, status });
  bindInsights({ s, p, change, render, status });
  if ($('#import-csv')) bindImports({ s, p, change, commit: quiet, render, status });
  bindRules({ s, p, change, status });
  bindAppImport({ s, p, change, status });
  bindClose({ s, p, change, render, status });
  bindPhase9({ s, p, change, render, status });

  const form = (id, fn) =>
    $(id)?.addEventListener('submit', (e) => {
      e.preventDefault();
      const data = new FormData(e.currentTarget);
      change(
        (st, pr) => fn(st, pr, Object.fromEntries(data), data),
        id === '#roll' ? 'Before rollover' : '',
      );
    });

  form('#roll', (st, pr, d) => {
    const sourceMonth = d.source;
    if (!sourceMonth) throw Error('No saved month selected.');
    const source = st.months[sourceMonth + '|' + p.id];
    if (!source) throw Error('No saved plan for that month.');
    const overwrite = !!d.overwrite;
    const changes = [];
    const previousRows = rows(pr);
    const previousMap = new Map(previousRows.map((item) => [item.id, item]));
    const preview = structuredClone(pr);
    copyPlan(source, preview, overwrite);
    const previewRows = rows(preview);
    for (const item of previewRows) {
      const oldItem = previousMap.get(item.id);
      if (!oldItem) {
        changes.push(
          `New: ${item.name} planned ${format(item.planned, s.currency)} due day ${item.dueDay ?? '—'}`,
        );
      } else if (oldItem.planned !== item.planned || oldItem.dueDay !== item.dueDay) {
        changes.push(
          `${item.name}: ${format(oldItem.planned, s.currency)} (due day ${oldItem.dueDay ?? '—'}) -> ${format(item.planned, s.currency)} (due day ${item.dueDay ?? '—'})`,
        );
      }
    }
    if (changes.length === 0) {
      status('No changes to apply.', false);
      return;
    }
    const summary =
      `Copy plan from ${sourceMonth} to ${s.selectedMonth}?\n\n` +
      `Changes (${changes.length}):\n` +
      changes.slice(0, 10).join('\n') +
      (changes.length > 10 ? `\n... and ${changes.length - 10} more` : '') +
      `\n\nOverwrite existing values: ${overwrite ? 'Yes' : 'No'}`;
    if (!confirm(summary)) return;
    copyPlan(source, pr, overwrite);
  });

  for (const button of document.querySelectorAll('[data-pot-preview]')) {
    button.onclick = () =>
      window.dispatchEvent(
        new window.CustomEvent('ember-preview', {
          detail: { cents: Number(button.dataset.potPreview), date: button.dataset.potDate },
        }),
      );
  }
  for (const button of document.querySelectorAll('[data-plan-pot]')) {
    const editor = button.closest('article').nextElementSibling;
    button.onclick = () => {
      editor.hidden = !editor.hidden;
      button.setAttribute('aria-expanded', String(!editor.hidden));
      if (editor.hidden) {
        editor.reset();
        editor.querySelector('[role=alert]').textContent = '';
        button.focus();
      } else editor.elements.deadline.focus();
    };
    editor.querySelector('[data-cancel-plan]').onclick = () => button.click();
    editor.onsubmit = (e) => {
      e.preventDefault();
      if (!editor.isConnected) return;
      const plan = planFrom(Object.fromEntries(new FormData(editor)));
      const success = change((st, pr) => {
        const goal = st.goals?.find(match(s, editor.dataset.potPlan));
        if (!goal || pr.closed) throw Error('Choose a pot in an open month.');
        setPotPlan(goal, plan);
      });
      if (success)
        $('#pot-notice').textContent = plan ? 'Paydays updated.' : 'Payday plan removed.';
      else
        editor.querySelector('[role=alert]').textContent =
          $('#save-status')?.textContent || 'Check both dates.';
    };
  }
  for (const preset of document.querySelectorAll('[data-preset]'))
    preset.onclick = () => {
      const pot = $('#new-pot');
      pot.elements.namedItem('name').value = preset.dataset.preset;
      pot.elements.namedItem('target').focus();
    };
  for (const pot of document.querySelectorAll('#new-pot,[data-pot]')) {
    const operation = 'pot-entry-' + crypto.randomUUID();
    pot.onsubmit = (e) => {
      e.preventDefault();
      if (!pot.isConnected) return;
      const d = Object.fromEntries(new FormData(pot));
      const success = change((st, pr) => {
        if (!pot.dataset.pot)
          createPot(
            st,
            pr,
            d.name,
            parseMoney(d.target, s.currency),
            parseMoney(d.opening, s.currency),
            planFrom(d),
          );
        else
          movePot(
            st,
            pr,
            pot.dataset.pot,
            parseMoney(d.amount, s.currency),
            d.direction === 'release',
            operation,
          );
      });
      const message = $('#pot-notice');
      if (message)
        message.textContent = success
          ? pot.dataset.pot
            ? 'Pot updated. See Activity for the entry.'
            : 'Savings pot created.'
          : $('#save-status')?.textContent || 'Check the amount and try again.';
    };
  }
  form('#goal', (st, pr, d) => {
    if (d.itemId.startsWith('pot-') && st.goals?.some(match(s, d.itemId)))
      throw Error('Manage this pot above.');
    const kind = kindOf(pr.groups.find((g) => g.items.some((i) => i.id === d.itemId)));
    if (st.goals?.some(match(s, d.itemId)) && !confirm('Replace this line’s tracker?')) return;
    const target = parseMoney(d.target, s.currency);
    const opening = kind === 'debt' ? 0 : parseMoney(d.opening, s.currency);
    // The fields are text since B-2, so the browser no longer enforces a minimum.
    if (!(target > 0)) throw Error('Enter a goal or starting debt above zero.');
    if (opening == null) throw Error('Enter your savings before tracking, or 0.');
    st.goals = (st.goals ?? []).filter((r) => !match(s, d.itemId)(r));
    st.goals.push({ ...d, profile: p.id, kind, target, opening });
  });

  const scheduleForm = $('#schedule');
  if (scheduleForm) {
    const refresh = () => {
      const id = scheduleForm.elements.itemId.value,
        rule = s.schedules?.find(match(s, id));
      scheduleForm.elements.startMonth.value = rule?.startMonth ?? '';
      scheduleForm.elements.endMonth.value = rule?.endMonth ?? '';
      scheduleForm.elements.reminderDays.value = rule?.reminderDays ?? '';
      scheduleForm.elements.amount.value = inputValue(rule?.amount, s.currency);
      scheduleForm.elements.accountId.value = rule?.accountId ?? '';
      scheduleForm.elements.day.value = rule?.day ?? rows(p).find((i) => i.id === id)?.dueDay ?? 1;
      for (const c of scheduleForm.querySelectorAll('[name=active]'))
        c.checked = !rule || rule.active.includes(Number(c.value));
    };
    for (const button of document.querySelectorAll('[data-edit-schedule]'))
      button.onclick = () => {
        scheduleForm.closest('details').open = true;
        scheduleForm.elements.itemId.value = button.dataset.editSchedule;
        refresh();
        scheduleForm.elements.reminderDays.focus();
        scheduleForm.scrollIntoView({ block: 'center' });
      };
    scheduleForm.elements.itemId.onchange = refresh;
    refresh();
  }
  form('#schedule', (st, pr, d, data) => {
    const active = data.getAll('active').map(Number);
    if (d.startMonth && d.endMonth && d.endMonth < d.startMonth)
      throw Error('Choose a last month on or after the first month.');
    if (!active.length) throw Error('Select at least one month.');
    const amount = parseMoney(d.amount ?? '', st.currency);
    if (amount === 0) throw Error('Enter an amount greater than zero, or leave it blank.');
    if (d.accountId && !st.accounts?.some((a) => a.id === d.accountId && a.profile === p.id))
      throw Error('Choose an account in this budget.');
    st.schedules = (st.schedules ?? []).filter((r) => !match(s, d.itemId)(r));
    st.schedules.push({
      itemId: d.itemId,
      profile: p.id,
      day: Number(d.day),
      ...(d.startMonth ? { startMonth: d.startMonth } : {}),
      ...(d.endMonth ? { endMonth: d.endMonth } : {}),
      active,
      ...(d.reminderDays !== '' ? { reminderDays: Number(d.reminderDays) } : {}),
      ...(amount != null ? { amount } : {}),
      ...(d.accountId ? { accountId: d.accountId } : {}),
    });
  });

  for (const button of document.querySelectorAll('[data-paid],[data-forget]'))
    button.onclick = () => {
      const { paid, forget } = button.dataset;
      if (!paid && !confirm('Remove this tracker?')) return;
      change((st, pr) => {
        if (paid)
          pr.paid = pr.paid?.includes(paid)
            ? pr.paid.filter((id) => id !== paid)
            : [...(pr.paid ?? []), paid];
        if (forget) st.goals = st.goals.filter((g) => !match(s, forget)(g));
      });
    };

  if (!$('#copies')) return;
  const area = $('#copies'),
    notice = $('#transfer'),
    install = $('#install'),
    offline = $('#offline');
  install.hidden = !prompt;
  install.onclick = async () => {
    await prompt.prompt();
    prompt = null;
    install.hidden = true;
  };
  offline.textContent = 'Offline copy unavailable until the app finishes caching.';
  navigator.serviceWorker?.ready.then(
    () => (offline.textContent = 'Offline copy ready on this device.'),
  );
  const task = (fn) => async () => {
    try {
      await fn();
    } catch (e) {
      if (e.name !== 'AbortError') {
        notice.textContent = e.message;
        status(e.message, true);
      }
    }
  };
  const refreshHistory = async () => {
    const list = await copies();
    if (!area.isConnected) return;
    area.innerHTML = list.length
      ? '<label>Previous save<select id="history">' +
        list
          .map(
            (c, i) =>
              `<option value="${i}">${new Date(c.time).toLocaleString()}${c.label ? ' · ' + esc(c.label) : ''} · ${i + 1}</option>`,
          )
          .join('') +
        '</select></label><button class="button secondary" id="recover">Restore previous save</button>' +
        '<span id="pinned-copy-actions" hidden><button class="button secondary" id="download-copy">Download unencrypted JSON</button> <button class="button secondary" id="delete-copy">Delete this copy</button></span>'
      : 'Your first change will create a recovery copy.';
    if (list.skipped) {
      const warning = document.createElement('p');
      warning.textContent = 'Some recovery copies could not be read. They remain on this device.';
      area.prepend(warning);
    }
    if (list.length)
      area.querySelector('button').onclick = task(() =>
        restore(list[area.querySelector('select').value].raw),
      );
    // Pinned copies (the one from before the update) get download and delete actions.
    const pinnedActions = area.querySelector('#pinned-copy-actions');
    const selectedCopy = () => list[area.querySelector('select')?.value];
    const syncPinnedActions = () => {
      if (pinnedActions) pinnedActions.hidden = !selectedCopy()?.pinned;
    };
    area.querySelector('select')?.addEventListener('change', syncPinnedActions);
    syncPinnedActions();
    area.querySelector('#download-copy')?.addEventListener('click', () => {
      if (!confirm('Save this recovery copy as unencrypted JSON? Anyone with the file can read every budget.')) return;
      const copy = selectedCopy();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([copy.raw], { type: 'application/json' }));
      a.download = 'ember-budget-before-upgrade.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    area.querySelector('#delete-copy')?.addEventListener(
      'click',
      task(async () => {
        const copy = selectedCopy();
        if (!copy?.pinned) return;
        if (!confirm("Delete the copy from before the update? This can't be undone.")) return;
        await deleteCopy(copy.key);
        await refreshHistory();
        if (!area.isConnected) return;
        notice.textContent = 'Copy from before the update deleted.';
        status(notice.textContent, false);
      }),
    );
    $('#checkpoint').onclick = task(async () => {
      const raw = budgetStore().getItem(STORAGE_KEY);
      if (!raw) throw Error('No data to checkpoint.');
      const label = $('#checkpoint-label').value.trim() || 'Manual checkpoint';
      await copies(raw, label);
      await refreshHistory();
      if (!area.isConnected) return;
      $('#checkpoint-label').value = '';
      notice.textContent = label ? `Checkpoint "${label}" saved.` : 'Checkpoint saved.';
      status(notice.textContent, false);
    });
  };
  refreshHistory().catch(
    () => (area.textContent = 'Automatic backups unavailable. Download a JSON copy.'),
  );
  const fileOptions = {
    types: [
      { description: 'Encrypted Ember budget', accept: { 'application/octet-stream': ['.ember'] } },
    ],
  };
  const save = async (update) => {
    if (blocked) throw Error('Recover your saved data first.');
    const secret = $('#secret').value;
    $('#secret').value = '';
    if (secret.trim().length < 12) throw Error('Use at least 12 characters.');
    const rawAtStart = budgetStore().getItem(STORAGE_KEY);
    readAnyVersion(rawAtStart);
    if (transferring) throw Error('Another transfer is in progress.');
    transferring = true;
    try {
      const expected = update ? previous : '';
      const dest = update
        ? handle
        : await window.showSaveFilePicker?.({
            ...fileOptions,
            suggestedName: `Budget-${s.selectedMonth.slice(0, 4)}.ember`,
          });
      const rawNow = budgetStore().getItem(STORAGE_KEY);
      if (rawNow !== rawAtStart) throw Error('Data changed while saving. Try again.');
      const encrypted = await seal(rawNow, secret);
      if (budgetStore().getItem(STORAGE_KEY) !== rawNow)
        throw Error('Data changed while saving. Try again.');
      if (dest) {
        await sendFile(dest, expected, encrypted);
        handle = dest;
        previous = encrypted;
        $('#update-file').hidden = false;
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([encrypted]));
        a.download = `Budget-${s.selectedMonth.slice(0, 4)}.ember`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      }
      backupSent(dest ? 'Encrypted file written' : 'Encrypted download requested');
      notice.textContent = dest
        ? 'Encrypted file written. Check your chosen folder.'
        : 'Encrypted download requested. Check Downloads for the .ember file.';
    } finally {
      transferring = false;
    }
  };
  const load = async (file, source) => {
    if (transferring) throw Error('Another transfer is in progress.');
    const secret = $('#secret').value;
    $('#secret').value = '';
    if (file.size > 16000000) throw Error('Encrypted file is too large.');
    const text = await file.text();
    if (await restore(await unseal(text, secret))) {
      handle = source;
      previous = text;
    }
  };
  $('#send').onclick = task(() => save(false));
  $('#update-file').hidden = !handle;
  $('#update-file').onclick = task(() => save(true));
  $('#receive').onclick = task(async () => {
    if (!window.showOpenFilePicker) return $('#encrypted').click();
    const field = $('#secret');
    try {
      const [source] = await window.showOpenFilePicker(fileOptions);
      await load(await source.getFile(), source);
    } finally {
      field.value = '';
    }
  });
  $('#encrypted').oncancel = () => { $('#secret').value = ''; };
  $('#encrypted').onchange = task(async () => {
    const input = $('#encrypted');
    const file = input.files[0];
    input.value = '';
    if (file) await load(file);
  });
}
