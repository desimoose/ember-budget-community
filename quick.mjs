import { esc } from './format.mjs';
import { parseMoney, getProfile } from './core.mjs';
import { addTransfer, undoTransfer } from './accounting.mjs';

const types = [
  ['expense', 'Expense', '−'],
  ['income', 'Income', '+'],
  ['transfer', 'Transfer', '↔'],
  ['bill', 'Bill', '▣'],
  ['saving', 'Saving', '↗'],
];
let ctx = null;
let overlay = null;
let mode = 'expense';
let undoTarget = null;

let saving = false;
let opener = null;

const currentProfile = () => ctx?.getComputed?.().profile;
const categoryGroup = (itemId, p) => p?.groups.find((g) => g.items.some((i) => i.id === itemId));
const transactionList = (p) => p?.transactions ?? [];
const todayFor = (month) => {
  const now = new Date();
  const localDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return localDate.slice(0, 7) === month ? localDate : `${month}-01`;
};
const ownAccounts = () =>
  (ctx?.state?.accounts ?? []).filter((a) => a.profile === ctx?.state?.selectedProfile);

function choicesFor(p, kind) {
  let groups = p.groups;
  if (kind === 'income') groups = groups.filter((g) => g.id === 'income');
  else if (kind === 'bill') groups = groups.filter((g) => g.id === 'bills');
  else if (kind === 'saving') groups = groups.filter((g) => g.id === 'savings');
  else groups = groups.filter((g) => ['living', 'bills', 'business'].includes(g.id));
  return groups.flatMap((g) => g.items.map((i) => ({ ...i, groupId: g.id, groupName: g.name })));
}

function render() {
  if (!overlay || !ctx) return;
  const p = currentProfile();
  if (!p) return;
  const { state } = ctx;
  const cats = mode === 'transfer' ? [] : choicesFor(p, mode);
  const counts = new Map();
  for (const t of transactionList(p)) counts.set(t.itemId, (counts.get(t.itemId) ?? 0) + 1);
  const recentIds = [
    ...new Set(
      transactionList(p)
        .slice()
        .reverse()
        .map((t) => t.itemId),
    ),
  ];
  const frequent = [...cats]
    .sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0))
    .filter((i) => counts.has(i.id))
    .slice(0, 4);
  const recent = recentIds
    .map((id) => cats.find((i) => i.id === id))
    .filter(Boolean)
    .slice(0, 4);
  const last =
    mode === 'transfer'
      ? [...(p.transfers ?? [])].reverse()[0]
      : [...transactionList(p)]
          .reverse()
          .find((t) => !t.refund && cats.some((i) => i.id === t.itemId));
  const accounts = ownAccounts();
  const recentAccount = [...transactionList(p)].reverse().find((t) => t.accountId)?.accountId;
  const date = todayFor(state.selectedMonth);
  const groupOptions = cats
    .map((i) => `<option value="${esc(i.id)}">${esc(i.name)} · ${esc(i.groupName)}</option>`)
    .join('');
  const accountOptions = accounts
    .map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`)
    .join('');
  const chips = (list, label) =>
    list.length
      ? `<div class="quick-chip-row" aria-label="${label}">${list.map((i) => `<button type="button" class="quick-chip" data-category="${esc(i.id)}">${esc(i.name)}</button>`).join('')}</div>`
      : '';
  overlay.innerHTML = `<div class="quick-backdrop" data-dismiss></div><section class="quick-sheet" role="dialog" aria-modal="true" aria-labelledby="quick-title" aria-describedby="quick-hint">
    <div class="quick-grabber" aria-hidden="true"></div><header class="quick-head"><div><p class="quick-kicker">${esc(p.name || 'Your budget')}</p><h2 id="quick-title">Quick entry</h2></div><button type="button" class="quick-close" aria-label="Close quick entry" data-dismiss>×</button></header>
    <div class="quick-types" role="tablist" aria-label="Entry type">${types.map(([id, name, icon]) => `<button type="button" role="tab" aria-selected="${mode === id}" class="quick-type ${mode === id ? 'active' : ''}" data-mode="${id}"><span aria-hidden="true">${icon}</span>${name}</button>`).join('')}</div>
    <form class="quick-form"><label class="quick-amount-label" for="quick-amount">Amount</label><div class="quick-amount"><span aria-hidden="true">${esc(state.currency || 'CAD')}</span><input id="quick-amount" name="amount" type="number" inputmode="decimal" min="0.01" step="0.01" placeholder="0.00" required autocomplete="off" aria-describedby="quick-hint"><button type="button" class="quick-repeat" ${last ? '' : 'disabled'} title="Repeat the previous ${mode}">↺<span>Repeat</span></button></div><p id="quick-hint" class="quick-hint">Enter the amount first, then choose where it belongs.</p>
    ${chips(frequent, 'Frequent categories')}${chips(
      recent.filter((i) => !frequent.some((f) => f.id === i.id)),
      'Recent categories',
    )}
    ${mode !== 'transfer' ? `<label class="quick-field">${mode === 'income' ? 'Income category' : mode === 'bill' ? 'Bill category' : mode === 'saving' ? 'Savings category' : 'Category'}<select name="itemId" required>${groupOptions}</select></label>` : ''}
    ${mode === 'transfer' ? `<div class="quick-two"><label class="quick-field">From account<select name="fromAccountId" required>${accountOptions}</select></label><label class="quick-field">To account<select name="toAccountId" required>${accountOptions}</select></label></div>` : `<label class="quick-field">Account (optional)<select name="accountId"><option value="">No account</option>${accountOptions}</select></label>`}
    <div class="quick-two"><label class="quick-field">Date<input name="date" type="date" value="${date}" required></label><label class="quick-field">Note<input name="note" maxlength="120" placeholder="What was it for?"></label></div>
    <p class="quick-status" role="status" aria-live="polite"></p><div class="quick-actions"><button type="button" class="quick-undo" ${undoTarget && undoTarget.profileId === state.selectedProfile && undoTarget.month === state.selectedMonth ? '' : 'disabled'}>Undo last entry</button><button type="submit" class="quick-save" ${saving ? 'disabled' : ''}>Save ${mode}</button></div></form></section>`;
  const form = overlay.querySelector('form');
  if (mode === 'expense' && cats.length) {
    const grocery = cats.find((i) => i.name.trim().toLowerCase() === 'grocery');
    if (grocery) form.elements.itemId.value = grocery.id;
  }
  overlay.querySelectorAll('[data-mode]').forEach((b) =>
    b.addEventListener('click', () => {
      mode = b.dataset.mode;
      render();
      overlay.querySelector('#quick-amount').focus();
    }),
  );
  overlay.querySelectorAll('[data-category]').forEach((b) =>
    b.addEventListener('click', () => {
      form.elements.itemId.value = b.dataset.category;
      form.elements.itemId.focus();
    }),
  );
  overlay.querySelectorAll('[data-dismiss]').forEach((b) => b.addEventListener('click', close));
  const acct = form.elements.accountId;
  if (acct && recentAccount && accounts.some((a) => a.id === recentAccount))
    acct.value = recentAccount;
  if (mode === 'transfer' && accounts.length > 1) {
    form.elements.fromAccountId.value =
      recentAccount && accounts.some((a) => a.id === recentAccount)
        ? recentAccount
        : accounts[0].id;
    form.elements.toAccountId.value =
      accounts.find((a) => a.id !== form.elements.fromAccountId.value)?.id ?? accounts[1].id;
  }
  form.querySelector('.quick-repeat').addEventListener('click', () => {
    if (!last) return;
    form.elements.amount.value = (last.amount / 100).toFixed(2);
    if (form.elements.itemId && last.itemId) form.elements.itemId.value = last.itemId;
    if (form.elements.accountId) form.elements.accountId.value = last.accountId ?? '';
    if (form.elements.fromAccountId)
      form.elements.fromAccountId.value = last.fromAccountId ?? form.elements.fromAccountId.value;
    if (form.elements.toAccountId)
      form.elements.toAccountId.value = last.toAccountId ?? form.elements.toAccountId.value;
    form.elements.note.value = last.note ?? '';
    form.elements.amount.focus();
  });
  form.querySelector('.quick-undo').addEventListener('click', undo);
  form.addEventListener('submit', submit);
}

function close() {
  overlay?.remove();
  overlay = null;
  document.body.classList.remove('quick-open');
  document.getElementById('app').inert = false;
  const returnTo =
    opener?.isConnected && opener !== document.body
      ? opener
      : document.querySelector(
          window.matchMedia('(max-width:900px)').matches ? '[data-quick]' : '.add-desk',
        );
  returnTo?.focus();
  opener = null;
}
function open() {
  if (!ctx) return;
  if (!overlay) {
    opener = document.activeElement;
    document.getElementById('app').inert = true;
    overlay = document.createElement('div');
    overlay.className = 'quick-overlay';
    document.body.append(overlay);
    document.body.classList.add('quick-open');
  }
  render();
  requestAnimationFrame(() => overlay?.querySelector('#quick-amount')?.focus());
}
function notify(text, error = false) {
  const status = overlay?.querySelector('.quick-status');
  if (status) {
    status.textContent = text;
    status.dataset.error = error ? 'true' : 'false';
  }
}
function submit(event) {
  event.preventDefault();
  if (saving) return;
  saving = true;
  const form = event.currentTarget;
  try {
    const amount = parseMoney(form.elements.amount.value);
    if (!amount) throw Error('Enter an amount greater than zero.');
    const date = form.elements.date.value;
    const month = ctx.state.selectedMonth;
    const profileId = ctx.state.selectedProfile;
    if (!date || date.slice(0, 7) !== month) throw Error(`Choose a date in ${month}.`);
    const note = form.elements.note.value.trim();

    let record;
    if (mode === 'transfer') {
      if (ownAccounts().length < 2) throw Error('Add two accounts before recording a transfer.');
      record = {
        id: crypto.randomUUID(),
        date,
        amount,
        fromAccountId: form.elements.fromAccountId.value,
        toAccountId: form.elements.toAccountId.value,
        note,
      };
      if (
        !ctx.commit((latest) => {
          if (latest.selectedMonth !== month || latest.selectedProfile !== profileId)
            throw Error('Budget changed. Reopen quick entry and try again.');
          addTransfer(getProfile(latest, ctx.seed, month, profileId), latest.accounts, record);
        }, 'Quick transfer')
      )
        throw Error('Transfer was not saved. Check the budget status and try again.');
      undoTarget = { type: 'transfer', profileId, month, record: structuredClone(record) };
    } else {
      record = {
        id: crypto.randomUUID(),
        itemId: form.elements.itemId.value,
        amount,
        date,
        note,
        refund: false,
      };
      if (form.elements.accountId.value) record.accountId = form.elements.accountId.value;
      if (
        mode === 'bill' &&
        transactionList(currentProfile()).some(
          (t) => !t.refund && t.itemId === record.itemId && t.amount === amount && t.date === date,
        ) &&
        !confirm(
          'This bill already has a payment for the same amount and date. Record another payment?',
        )
      )
        return;
      let addedPaid = false;
      if (!record.itemId) throw Error('Choose a category.');
      if (
        !ctx.commit((latest) => {
          if (latest.selectedMonth !== month || latest.selectedProfile !== profileId)
            throw Error('Budget changed. Reopen quick entry and try again.');
          const profile = getProfile(latest, ctx.seed, month, profileId);
          const group = categoryGroup(record.itemId, profile);
          const requiredGroup =
            mode === 'income'
              ? 'income'
              : mode === 'bill'
                ? 'bills'
                : mode === 'saving'
                  ? 'savings'
                  : null;
          if (
            !group ||
            (requiredGroup && group.id !== requiredGroup) ||
            (!requiredGroup && group.id === 'income')
          )
            throw Error('Choose a valid category for this entry.');
          if (
            record.accountId &&
            !latest.accounts?.some((a) => a.id === record.accountId && a.profile === profileId)
          )
            throw Error('Choose an account in this budget.');
          profile.transactions = [...(profile.transactions ?? []), record];
          if (mode === 'bill') {
            const item = group.items.find((i) => i.id === record.itemId);
            const total =
              (item.actual ?? 0) +
              profile.transactions
                .filter((t) => t.itemId === item.id && t.date.startsWith(month + '-'))
                .reduce((n, t) => n + (t.refund ? -t.amount : t.amount), 0);
            if (
              item.planned != null &&
              total >= item.planned &&
              !(profile.paid ?? []).includes(item.id)
            ) {
              profile.paid = [...(profile.paid ?? []), item.id];
              addedPaid = true;
            }
          }
        }, `Quick ${mode}`)
      )
        throw Error('Entry was not saved. Check the budget status and try again.');
      undoTarget = {
        type: 'transaction',
        profileId,
        month,
        record: structuredClone(record),
        addedPaid,
      };
    }
    saving = false;
    ctx.render();
    notify('Saved.');
  } catch (error) {
    notify(error.message || 'Could not save this entry.', true);
  } finally {
    saving = false;
  }
}
function undo() {
  const target = undoTarget;
  if (!target) return;
  if (target.profileId !== ctx.state.selectedProfile || target.month !== ctx.state.selectedMonth) {
    notify('Switch back to the original month and budget to undo this entry.', true);
    return;
  }
  try {
    if (
      !ctx.commit((latest) => {
        if (latest.selectedProfile !== target.profileId || latest.selectedMonth !== target.month)
          throw Error('Budget changed. Undo was stopped safely.');
        const p = getProfile(latest, ctx.seed, target.month, target.profileId);
        if (target.type === 'transaction') {
          const current = (p.transactions ?? []).find((t) => t.id === target.record.id);
          if (!current || JSON.stringify(current) !== JSON.stringify(target.record))
            throw Error('Entry changed. It was left untouched.');
          p.transactions = p.transactions.filter((t) => t.id !== target.record.id);
          if (target.addedPaid) {
            const item = p.groups
              .flatMap((g) => g.items)
              .find((i) => i.id === target.record.itemId);
            const remaining =
              (item?.actual ?? 0) +
              p.transactions
                .filter(
                  (t) => t.itemId === target.record.itemId && t.date.startsWith(target.month + '-'),
                )
                .reduce((n, t) => n + (t.refund ? -t.amount : t.amount), 0);
            if (item?.planned != null && remaining < item.planned)
              p.paid = (p.paid ?? []).filter((id) => id !== item.id);
          }
        } else {
          const current = (p.transfers ?? []).find((t) => t.id === target.record.id);
          if (!current || JSON.stringify(current) !== JSON.stringify(target.record))
            throw Error('Transfer changed. It was left untouched.');
          undoTransfer(p, target.record.id);
        }
      }, 'Undo quick entry')
    )
      throw Error('Undo was not saved. Check the budget status and try again.');
    undoTarget = null;
    ctx.render();

    notify('Entry undone safely.');
  } catch (error) {
    notify(error.message || 'Could not undo this entry.', true);
  }
}

window.addEventListener('ember-ready', (event) => {
  ctx = event.detail;
  if (overlay) {
    render();
    overlay.querySelector('#quick-amount')?.focus({ preventScroll: true });
  }
});
window.addEventListener('popstate', () => {
  if (overlay) close();
});
window.addEventListener('ember-quick', () => open());
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && overlay) close();
});
