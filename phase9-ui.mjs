import { canRecord } from './ledger.mjs';
import {
  reopenStatement,
  releaseMatch,
  addTransfer,
  editTransfer,
  undoTransfer,
  statementBasis,
  saveReconciliation,
} from './accounting.mjs';
import { reviewStatement, applyStatement, projectedActual } from './statements.mjs';
import { parseCSV } from './imports.mjs';
import { esc, money, inputValue } from './format.mjs';
import { parseMoney } from './core.mjs';
import { parseAmount } from './parse.mjs';

const options = (pairs, selected) =>
  pairs
    .map(
      ([value, label]) =>
        `<option value="${esc(value)}" ${value === selected ? 'selected' : ''}>${esc(label)}</option>`,
    )
    .join('');
const ownAccounts = (s, p) => (s.accounts ?? []).filter((a) => a.profile === p.id);
const accountChoices = (accounts) => accounts.map((a) => [a.id, a.name]);
const actions = [
  ['new', 'Add purchase or income'],
  ['link', 'Link existing entry'],
  ['both', 'Keep both'],
  ['manual-total', 'Use existing manual total'],
  ['skip', 'Skip this row'],
];
const submit = (label) => `<button class="button primary" type="submit">${label}</button>`;
export function transferPanel(s, p) {
  const accounts = ownAccounts(s, p),
    choices = accountChoices(accounts);
  return `<section class="panel phase-nine"><h2>Transfers between accounts</h2>
  ${
    accounts.length < 2
      ? '<p>Add two accounts in this budget to record a transfer.</p>'
      : `<form data-action="create-transfer"><fieldset ${p.closed ? 'disabled' : ''}>
  <label>From account<select name="fromAccountId">${options(choices, accounts[0].id)}</select></label>
  <label>To account<select name="toAccountId">${options(choices, accounts[1].id)}</select></label>
  <label>Transfer amount<input name="amount" type="text" inputmode="decimal" autocomplete="off" required></label>
  <label>Date<input type="date" name="date" value="${esc(s.selectedMonth)}-01" required></label>
  <label>Note<input name="note" maxlength="120"></label>${submit('Save transfer')}</fieldset></form>`
  }
  ${(p.transfers ?? [])
    .map(
      (
        t,
      ) => `<p>${esc(t.date)} · ${esc(accounts.find((a) => a.id === t.fromAccountId)?.name)} → ${esc(accounts.find((a) => a.id === t.toAccountId)?.name)} · ${money(t.amount, s.currency)} · ${esc(t.note)}
  <button class="text-button" data-transfer-edit="${esc(t.id)}" ${p.closed ? 'disabled' : ''}>Edit</button>
  <button class="text-button" data-transfer-undo="${esc(t.id)}" ${p.closed ? 'disabled' : ''}>Undo transfer</button></p>`,
    )
    .join('')}</section>`;
}
export function reconciliationPanel(s, p) {
  const accounts = ownAccounts(s, p);
  return `<section class="panel phase-nine" id="account-statements"><h2>Account statements</h2>
  ${accounts.length ? '' : '<p>Add an account in Accounts to compare it with a bank statement.</p>'}
  ${accounts
    .map((a) => {
      const { opening, entries } = statementBasis(s, p, a.id, s.selectedMonth);
      const rec = p.reconciliations?.find((r) => r.accountId === a.id);
      const selected = new Set(
        rec?.clearedIds ??
          (p.statementRows ?? []).filter((r) => r.accountId === a.id).map((r) => r.entryId),
      );
      return `<form data-reconcile="${esc(a.id)}" data-opening="${opening}"><h3>${esc(a.name)}</h3><p>Opening balance <b>${money(opening, s.currency)}</b></p>
    <fieldset ${p.closed ? 'disabled' : ''}>
    ${entries.map((e) => `<label class="clear-entry"><input type="checkbox" name="clearedIds" value="${esc(e.id)}" data-amount="${e.amount}" ${selected.has(e.id) ? 'checked' : ''}> ${esc(e.date)} · ${esc(e.payee || e.note || 'Entry')} · ${money(e.amount, s.currency)}</label>`).join('')}
    <label>Statement ending balance<input type="text" inputmode="decimal" autocomplete="off" name="ending" value="${rec ? inputValue(rec.ending, s.currency) : ''}" required></label>
    <p class="statement-difference" aria-live="polite"></p>${submit('Save account statement')}
    ${rec ? `<p class="saved-statement">Reconciled to ${money(rec.ending, s.currency)} · ${rec.clearedIds.length} cleared · ${entries.length - rec.clearedIds.length} carried forward</p><button type="button" data-reopen-statement class="text-button">Reopen account statement</button>` : ''}</fieldset></form>`;
    })
    .join('')}</section>`;
}

export function statementPanel(s, p) {
  const choices = accountChoices(ownAccounts(s, p));
  return `<section class="panel phase-nine" id="statement-review"><h2>Review an account statement</h2>${
    choices.length
      ? `<fieldset ${p.closed ? 'disabled' : ''}>
    <label>Statement account<select id="statement-account">${options(choices)}</select></label>
    <label>Statement period<input id="statement-period" type="month" value="${esc(s.selectedMonth)}" readonly></label>
    <label>Statement CSV<input id="statement-csv-file" type="file" accept=".csv,text/csv"></label>
    <label>Or paste statement rows<textarea id="statement-csv-text" rows="4" placeholder="Date,Description,Amount"></textarea></label>
    <details><summary>CSV column names and signs</summary><div class="mapping-fields">
    ${[
      ['date', 'Date'],
      ['description', 'Description'],
      ['amount', 'Amount'],
      ['debit', ''],
      ['credit', ''],
      ['account', ''],
      ['category', ''],
    ]
      .map(([k, v]) => `<label>${k} column<input data-map="${k}" value="${v}"></label>`)
      .join('')}
    <label>Dates<select id="statement-date-format"><option value="">Detect</option><option value="MM/DD/YYYY">Month first (MM/DD/YYYY)</option><option value="DD/MM/YYYY">Day first (DD/MM/YYYY)</option></select></label>
    <label>Signed amounts<select id="statement-sign"><option value="bank">Debits are negative</option><option value="reverse">Debits are positive</option></select></label></div></details>
    <button id="statement-parse" class="button" type="button">Review rows</button><div id="statement-preview"></div>
    <button id="statement-confirm" class="button primary" type="button" hidden>Confirm statement decisions</button></fieldset>`
      : '<p>Add the account in Accounts first. You can also import directly into budget categories below.</p>'
  }</section>`;
}

function bindStatement({ s, p, change, status }) {
  const panel = document.querySelector('#statement-review'),
    parse = panel?.querySelector('#statement-parse');
  if (!parse) return;
  const el = (id) => panel.querySelector('#statement-' + id);
  let rows = [],
    omitted = 0;
  const period = s.selectedMonth;
  const reset = () => {
    rows = [];
    el('preview').replaceChildren();
    el('confirm').hidden = true;
  };
  panel.addEventListener('click', (e) => {
    const button = e.target.closest('[data-release-index]');
    if (!button) return;
    const row = rows[Number(button.dataset.releaseIndex)];
    if (row && confirm('Release this decision? The transaction stays in your budget.'))
      change(
        (st, pr) => releaseMatch(pr, row.accountId, row.fingerprint),
        'Release statement decision',
      );
  });
  const categories = p.groups.flatMap((g) => g.items.filter(canRecord).map((i) => [i.id, g.name + ' · ' + i.name]));
  const preview = () => {
    el('preview').innerHTML =
      `<h3>Review decisions</h3><p>${rows.length} in scope · ${omitted} outside this account or period</p>
    ${rows
      .map(
        (
          r,
          i,
        ) => `<article class="statement-row" data-index="${i}"><h4>${esc(r.description)} · ${money(r.flow === 'debit' ? -r.amountCents : r.amountCents, s.currency)}</h4><small>${esc(r.date)}</small>${r.payee && ['new', 'both', 'manual-total'].includes(r.decision) ? `<small class="statement-payee">Shown as ${esc(r.payee)}</small>` : ''}
    ${
      r.saved
        ? `<p>Already reviewed · ${esc(actions.find(([value]) => value === r.decision)?.[1])}</p><button type="button" data-release-index="${i}" class="text-button">Release decision</button>`
        : `<label>Decision<select class="statement-decision" data-field="decision">${options(actions, r.decision)}</select></label>
    ${r.decision === 'link' ? `<label>Matching entry<select class="statement-target" data-field="targetId">${options([['', 'Choose a matching entry'], ...r.matches.map((e) => [e.id, (e.payee || e.note || 'Entry') + ' · ' + e.date + ' · ' + money(e.amount, s.currency)])], r.targetId)}</select></label>` : r.decision === 'skip' ? '' : `<label>Budget category<select class="statement-category" data-field="itemId">${options([['', 'Choose a category'], ...categories], r.itemId)}</select></label>`}`
    }
    ${r.itemId && !r.saved && ['new', 'both', 'manual-total'].includes(r.decision) ? `<p>Projected category actual <b>${money(projectedActual(p, rows, r.itemId), s.currency)}</b></p>` : ''}</article>`,
      )
      .join('')}`;
    el('confirm').hidden = !rows.length;
  };
  panel.addEventListener('input', (e) => {
    if (!e.target.closest('#statement-preview')) reset();
  });
  panel.addEventListener('change', (e) => {
    const field = e.target.dataset.field;
    if (field) {
      const row = rows[Number(e.target.closest('.statement-row').dataset.index)];
      row[field] = e.target.value;
      // A category chosen by hand drops the rule's payee, as import review does.
      if (field === 'itemId') delete row.payee;
      preview();
    } else reset();
  });
  el('csv-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      el('csv-text').value = await file.text();
      reset();
    } catch {
      status('Could not read the file. Paste the statement rows instead.', true);
    }
  });
  parse.onclick = () => {
    try {
      reset();
      const map = Object.fromEntries(
        [...panel.querySelectorAll('[data-map]')]
          .filter((e) => e.value.trim())
          .map((e) => [e.dataset.map, e.value.trim()]),
      );
      if (map.debit && map.credit) delete map.amount;
      map.signConvention = el('sign').value;
      if (el('date-format').value) map.dateFormat = el('date-format').value;
      const parsed = parseCSV(el('csv-text').value, map);
      rows = reviewStatement(parsed, s, p, el('account').value, period);
      omitted = parsed.length - rows.length;
      preview();
    } catch (e) {
      if (e.code === 'AMBIGUOUS_DATES') {
        // The dates read both ways: open the column settings at the date-order choice.
        el('date-format').closest('details').open = true;
        el('date-format').focus();
        status(
          'These dates fit both day-first and month-first. Choose Dates, then Review rows.',
          true,
        );
        return;
      }
      status(e.message, true);
    }
  };
  el('confirm').onclick = () => {
    const id = el('account').value;
    if (change((st, pr) => applyStatement(st, pr, id, period, rows), 'Review account statement'))
      status('Statement decisions saved.');
  };
}

export function bindPhase9(ctx) {
  const { s, p, change, status } = ctx;
  const form = document.querySelector('[data-action="create-transfer"]');
  if (form) {
    let editing = null;
    form.onsubmit = (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(form));
      try {
        const record = { ...d, amount: parseMoney(d.amount, s.currency) };
        if (!d.date.startsWith(s.selectedMonth + '-'))
          throw Error('Choose a date in this budget month.');
        change(
          (st, pr) =>
            editing
              ? editTransfer(pr, st.accounts, editing, record)
              : addTransfer(pr, st.accounts, { ...record, id: crypto.randomUUID() }),
          'Save transfer',
        );
      } catch (error) {
        status(error.message, true);
      }
    };
    for (const button of document.querySelectorAll('[data-transfer-edit]'))
      button.onclick = () => {
        const t = p.transfers.find((t) => t.id === button.dataset.transferEdit);
        editing = t.id;
        for (const k of ['fromAccountId', 'toAccountId', 'note', 'date', 'amount'])
          form.elements[k].value = k === 'amount' ? inputValue(t.amount, s.currency) : t[k];
        form.querySelector('[type=submit]').textContent = 'Update transfer';
        form.elements.amount.focus();
      };
    for (const button of document.querySelectorAll('[data-transfer-undo]'))
      button.onclick = () => {
        if (confirm('Undo both sides of this transfer?'))
          change((st, pr) => undoTransfer(pr, button.dataset.transferUndo), 'Undo transfer');
      };
  }
  for (const f of document.querySelectorAll('[data-reconcile]')) {
    const reopen = f.querySelector('[data-reopen-statement]');
    if (reopen)
      reopen.onclick = () => {
        if (confirm('Reopen this account statement? Saved transactions stay in your budget.'))
          change(
            (st, pr) => reopenStatement(st, pr, f.dataset.reconcile, s.selectedMonth),
            'Reopen account statement',
          );
      };
    const checked = () => [...f.querySelectorAll('[name=clearedIds]:checked')];
    const endingCents = () =>
      parseAmount(f.elements.ending.value, { currency: s.currency, allowSign: true });
    // Live display only: an unreadable balance shows the difference as unknown instead of throwing.
    const ending = () => {
      try {
        return endingCents();
      } catch {
        return null;
      }
    };
    const update = () => {
      const cleared = checked().reduce(
        (n, c) => n + Number(c.dataset.amount),
        Number(f.dataset.opening),
      );
      f.querySelector('.statement-difference').textContent =
        'Cleared balance ' +
        money(cleared, s.currency) +
        ' · Difference ' +
        money(ending() == null ? null : ending() - cleared, s.currency);
    };
    f.oninput = update;
    update();
    f.onsubmit = (e) => {
      e.preventDefault();
      const selected = checked().map((c) => c.value);
      let target;
      try {
        target = endingCents();
      } catch (error) {
        status(error.message, true);
        return;
      }
      const pending = f.querySelectorAll('[name=clearedIds]').length - selected.length;
      if (pending && !confirm('Save with ' + pending + ' uncleared entries carried forward?'))
        return;
      change(
        (st, pr) =>
          saveReconciliation(st, pr, f.dataset.reconcile, s.selectedMonth, {
            ending: target,
            clearedIds: selected,
          }),
        'Reconcile account',
      );
    };
  }
  bindStatement(ctx);
}
