import { esc, money, inputValue } from './format.mjs';
import { parseMoney } from './core.mjs';
import { entryRow, bindEntryRow } from './entry-row.mjs';

import {
  signed,
  markCoveredBill,
  parts,
  partSigned,
  touches,
  signedOn,
  direction,
  canRecord,
  kindOf,
  splitProblem,
  splitEntry,
  unsplitEntry,
} from './ledger.mjs';
let undoActivity;
export function transactions(s, p) {
  const month = s.selectedMonth;
  const [year, mon] = month.split('-').map(Number);
  const daysInMonth = new Date(year, mon, 0).getDate();
  const minDate = `${month}-01`;
  const maxDate = `${month}-${String(daysInMonth).padStart(2, '0')}`;
  const accounts = (s.accounts ?? []).filter((a) => a.profile === p.id);
  const accountsHtml = accounts.length
    ? `<label for="account-select">Account</label>
       <select name="accountId" id="account-select" form="purchase">
         <option value="">No account</option>
         ${accounts.map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}
       </select>`
    : '';
  const itemOptions = p.groups
    .flatMap((g) => g.items)
    .filter(canRecord)
    .map((i) => `<option value="${esc(i.id)}">${esc(i.name)}</option>`)
    .join('');
  const filteredTransactions = (p.transactions || []).filter(
    (t) => t.date && t.date.startsWith(month + '-'),
  );
  const subtotal = filteredTransactions.reduce(
    (sum, t) => sum + (t.refund ? -t.amount : t.amount),
    0,
  );
  const transactionRows = [...filteredTransactions]
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((t) => {
      const itemName = entryName(p, t);
      const account = accounts.find((a) => a.id === t.accountId);
      const accountName = account ? account.name : '';
      const refundClass = t.refund ? ' class="refund"' : '';
      // E-3: a payee set by a rule is the entry's name; the bank text stays under it.
      const label = t.payee || t.note || '';
      const description = t.payee
        ? `<span class="entry-label"><span class="entry-payee">${esc(t.payee)}</span>${t.note ? `<small class="entry-note">${esc(t.note)}</small>` : ''}</span>`
        : `<span>${esc(t.note || '')}</span>`;
      return `<div class="transaction-row" data-txn-id="${esc(t.id)}">
        <span><time datetime="${esc(t.date)}">${esc(new Date(t.date + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' }))}</time></span>
        <span>${esc(itemName)}</span>
        <span${refundClass}>${money(t.amount, s.currency)}${t.refund ? ' (Refund)' : ''}</span>
        ${description}
        <span>${esc(accountName)}</span>
        <button type="button" data-edit="${esc(t.id)}" aria-label="Edit transaction">Edit</button>
        <button type="button" data-split="${esc(t.id)}" aria-label="${t.splits ? 'Edit split of' : 'Split'} ${esc(label || itemName)}">${t.splits ? 'Edit split' : 'Split'}</button>
        <button type="button" data-remove="${esc(t.id)}" aria-label="Remove transaction">Remove</button>
      </div>`;
    })
    .join('');
  const formHtml = `
    <form id="purchase" method="post" action="#">
      <label for="itemId">Category</label>
      <select name="itemId" id="itemId" required>
        <option value="">Select category</option>
        ${itemOptions}
      </select>
      <label for="amount">Amount</label>
      <input type="text" inputmode="decimal" autocomplete="off" name="amount" id="amount" required>
      <label for="date">Date</label>
      <input type="date" name="date" id="date" min="${minDate}" max="${maxDate}" value="${month}-01" required>
      <label for="note">Note</label>
      <input type="text" name="note" id="note" maxlength="120" placeholder="Merchant or note">
      <label class="refund-label">
        <input type="checkbox" name="refund" value="true"> Refund
      </label>
      <button type="submit">Add transaction</button>
    </form>
    ${accountsHtml}
  `;
  return `
    <section class="activity"><h1>Activity</h1>
      ${entryRow(s, p)}${formHtml}
      <div class="transactions-summary">Total this month ${money(subtotal, s.currency)}</div>
      ${filterControls(s, p)}<div class="transactions-list">
        ${transactionRows}
      </div>

    </section>
  `;
}

// CSV rows: a header, then one row per part. A split entry's parts share its ID and say
// which part they are; "Entry total" is the whole entry, signed (a refund is negative).
export function exportRows(txns, itemMap) {
  const rows = [
    ['ID', 'Date', 'Note', 'Category', 'Amount', 'Refund', 'Account ID', 'Part', 'Entry total'],
  ];
  const dollars = (cents) => Number((cents / 100).toFixed(2));
  for (const t of txns) {
    const list = parts(t);
    list.forEach((part, index) => {
      rows.push([
        t.id,
        t.date || '',
        [t.note || '', part.note || ''].filter(Boolean).join(' · '),
        itemMap[part.itemId]?.name || part.itemId,
        dollars(partSigned(t, part)),
        t.refund ? 'Yes' : 'No',
        t.accountId || '',
        t.splits ? `${index + 1} of ${list.length}` : '',
        dollars(signed(t)),
      ]);
    });
  }
  return rows;
}

// A split entry names its first line and how many more it covers.
export function entryName(p, t) {
  const lines = p.groups.flatMap((g) => g.items);
  const [first, ...rest] = parts(t);
  const name = lines.find((i) => i.id === first?.itemId)?.name ?? first?.itemId ?? '';
  return rest.length ? `${name} and ${rest.length} more` : name;
}

export function billActions(s, p, i) {
  const itemId = i.id;
  const currency = s.currency;
  const month = s.selectedMonth;
  const isPaid = (p.paid ?? []).includes(itemId);
  const manual = p.groups.flatMap((g) => g.items).find((x) => x.id === itemId)?.actual ?? 0;
  const txns = (p.transactions ?? []).filter(
    (t) => touches(t, itemId) && t.date && t.date.slice(0, 7) === month,
  );
  const linkedNet = txns.reduce((sum, t) => sum + signedOn(t, itemId), 0);
  const totalActual = manual + linkedNet;
  const planned = i.planned;
  const outstanding = planned != null ? Math.max(0, planned - totalActual) : null;
  const accounts = (s.accounts ?? []).filter((a) => a.profile === p.id);
  const paidBtn = `<button type="button" data-paid="${esc(itemId)}" aria-pressed="${isPaid}" class="pay" aria-label="${isPaid ? 'Undo paid status for' : 'Mark paid only for'} ${esc(i.name)}">${isPaid ? 'Paid · Undo' : 'Mark paid only'}</button>`;
  const note = `<small>Status-only doesn't change actual.</small>`;
  const linkedDisplay = `<span class="linked-summary">Linked: ${money(linkedNet, currency)} (refunds ${money(
    txns.filter((t) => t.refund).reduce((n, t) => n - signedOn(t, itemId), 0),
    currency,
  )})</span>`;
  const outstandingDisplay = `<span class="linked-summary">Outstanding: ${outstanding === null ? 'Unknown' : money(outstanding, currency)}</span>`;
  let detailsHtml = '<details><summary>Record or link payment</summary>';
  detailsHtml += `<form data-payment="${esc(itemId)}" class="flow">
    <label>Amount <input type="text" inputmode="decimal" autocomplete="off" name="amount" required></label>
    <label>Date <input type="date" name="date" value="${month}-01" min="${month}-01" max="${month}-${new Date(Number(month.slice(0, 4)), Number(month.slice(-2)), 0).getDate()}" required></label>
    <label>Account <select name="account"><option value="">None</option>${accounts.map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}</select></label>
    <button type="submit" class="button primary">Record payment</button>
  </form>`;
  const candidates = (p.transactions ?? []).filter(
    (t) =>
      !t.refund &&
      !t.splits &&
      direction(t, p) < 0 &&
      !touches(t, itemId) &&
      t.date &&
      t.date.slice(0, 7) === month,
  );
  if (candidates.length) {
    detailsHtml += `<form data-link="${esc(itemId)}" class="flow">
      <label>Link transaction <select name="txnId">${candidates.map((t) => `<option value="${esc(t.id)}">${esc(t.note || '')} · ${esc(t.date)} · ${money(t.amount, currency)}</option>`).join('')}</select></label>
      <button type="submit" class="button secondary">Move to this category</button>
    </form>`;
  }
  detailsHtml += '</details>';
  return paidBtn + note + linkedDisplay + outstandingDisplay + detailsHtml;
}

export function bindBills({ s, p, change, status }) {
  const month = s.selectedMonth;
  document.querySelectorAll('form[data-payment]').forEach((form) => {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const itemId = form.dataset.payment;
      const amountInput = form.querySelector('[name=amount]');
      const dateInput = form.querySelector('[name=date]');
      const accountSelect = form.querySelector('[name=account]');
      let amountCents;
      try {
        amountCents = parseMoney(amountInput.value, s.currency);
      } catch (error) {
        status(error.message, true);
        return;
      }
      if (!amountCents || amountCents <= 0) {
        status('Enter an amount greater than zero.', true);
        return;
      }
      const dateValue = dateInput.value || month + '-01';
      const accountId = accountSelect.value || undefined;
      const newTxn = {
        id: crypto.randomUUID(),
        itemId,
        amount: amountCents,
        date: dateValue,
        note: '',
        refund: false,
        accountId,
      };
      change((st, pr) => {
        if (
          pr.transactions?.some(
            (t) =>
              !t.splits &&
              touches(t, itemId) &&
              t.date === dateValue &&
              t.amount === amountCents &&
              !t.refund,
          ) &&
          !confirm('This payment may already exist. Record again?')
        )
          return;
        pr.transactions = [...(pr.transactions ?? []), newTxn];
        markCoveredBill(pr, itemId);
      });
      form.reset();
    });
  });
  document.querySelectorAll('form[data-link]').forEach((form) => {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const itemId = form.dataset.link;
      const select = form.querySelector('[name=txnId]');
      const txnId = select.value;
      if (!txnId) return;
      if (!confirm('Move this transaction to this category?')) return;
      change((st, pr) => {
        const txn = (pr.transactions ?? []).find((t) => t.id === txnId);
        if (txn && !txn.splits) {
          txn.itemId = itemId;
          markCoveredBill(pr, itemId);
        }
      });
    });
  });
}

export function filterControls(s, p) {
  const categories = (p.groups || []).flatMap((g) => g.items || []).filter(canRecord);
  let options = '<option value="">All categories</option>';
  for (const item of categories) {
    options += `<option value="${esc(item.id)}">${esc(item.name)}</option>`;
  }
  return `
    <div class="filter-controls filters">
      <input type="search" id="filter-search" aria-label="Search transactions" placeholder="Search payee, note or category">
      <input type="date" id="filter-date-start" aria-label="From date">
      <input type="date" id="filter-date-end" aria-label="Through date">
      <select id="filter-category" aria-label="Filter category">${options}</select>
      <button id="undo-activity">Undo</button>
      <button id="cancel-edit">Cancel Edit</button>
      <button data-export-csv>Export CSV</button>
      <span id="display-count"></span>
      </div><details><summary>Manual and linked amounts</summary><p>Manual totals plus the filtered transactions.</p><div id="category-breakdown"></div></details><div>
    </div>
  `;
}

export function bindFilters(s, p) {
  const searchEl = document.getElementById('filter-search');
  const startEl = document.getElementById('filter-date-start');
  const endEl = document.getElementById('filter-date-end');
  const catEl = document.getElementById('filter-category');
  const countEl = document.getElementById('display-count');
  const breakdownEl = document.getElementById('category-breakdown');
  const exportBtn = document.querySelector('[data-export-csv]');
  const transactions = p.transactions || [];
  const itemMap = Object.create(null);
  for (const group of p.groups || []) {
    for (const item of group.items || []) {
      itemMap[item.id] = item;
    }
  }

  function applyFilters() {
    const searchTerm = searchEl.value.trim().toLowerCase();
    const startDate = startEl.value;
    const endDate = endEl.value;
    const catValue = catEl.value;
    let visibleCount = 0;
    const visibleTxns = [];
    const rows = document.querySelectorAll('.transaction-row');
    for (const row of rows) {
      const txnId = row.getAttribute('data-txn-id');
      const txn = transactions.find((t) => t.id === txnId);
      let show = true;
      if (!txn) {
        show = false;
      } else {
        if (catValue && !touches(txn, catValue)) show = false;
        if (show && startDate && txn.date < startDate) show = false;
        if (show && endDate && txn.date > endDate) show = false;
        if (show && searchTerm) {
          const categoryName = parts(txn)
            .map((part) => itemMap[part.itemId]?.name || '')
            .join(' ')
            .toLowerCase();
          // The payee, the bank text and every split part's note are searched.
          const words = [txn.payee, txn.note, ...parts(txn).map((part) => part.note)]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!words.includes(searchTerm) && !categoryName.includes(searchTerm)) {
            show = false;
          }
        }
      }
      row.hidden = !show;
      if (show) {
        visibleCount++;
        if (txn) visibleTxns.push(txn);
      }
    }
    countEl.textContent = `${visibleCount} transaction${visibleCount !== 1 ? 's' : ''}`;
    updateBreakdown(visibleTxns);
  }

  function updateBreakdown(visibleTxns) {
    const items = (p.groups || []).flatMap((g) => g.items || []).filter(canRecord);
    const breakdownHtml = [];
    for (const item of items) {
      const manual = item.actual;
      const linkedSum = visibleTxns.reduce((sum, t) => sum + signedOn(t, item.id), 0);
      if (
        (manual !== null && manual !== undefined) ||
        linkedSum !== 0 ||
        visibleTxns.some((t) => touches(t, item.id))
      ) {
        const combined = (manual || 0) + linkedSum;
        breakdownHtml.push(
          `<div class="breakdown-item"><span class="cat-name">${esc(item.name)}</span> <span class="manual">Manual ${esc(money(manual, s.currency))}</span> <span class="linked">Linked ${esc(money(linkedSum, s.currency))}</span> <span class="combined">Total ${esc(money(combined, s.currency))}</span></div>`,
        );
      }
    }
    breakdownEl.innerHTML = breakdownHtml.join('');
  }

  [searchEl, startEl, endEl, catEl].forEach((el) => el.addEventListener('input', applyFilters));
  catEl.addEventListener('change', applyFilters);
  exportBtn.addEventListener('click', () => {
    const rows = document.querySelectorAll('.transaction-row:not([hidden])');
    const visibleTxnIds = Array.from(rows).map((r) => r.getAttribute('data-txn-id'));
    const visibleTxns = transactions.filter((t) => visibleTxnIds.includes(t.id));
    exportCSV(visibleTxns, s, itemMap);
  });

  function exportCSV(txns, s, itemMap) {
    const [headers, ...rows] = exportRows(txns, itemMap);
    const lines = [headers.join(',')];
    for (const fields of rows) {
      const escapedFields = fields.map((f) => {
        let str = String(f);
        if ((typeof f !== 'number' && /^[=+\-@\t\r ]/.test(str)) || /[\n\r]/.test(str)) {
          str = "'" + str;
        }
        return '"' + str.replace(/"/g, '""') + '"';
      });
      lines.push(escapedFields.join(','));
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'transactions.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  applyFilters();
}

export function bindActivity({ s, p, change, render, status }) {
  if (typeof bindBills === 'function') {
    bindBills({ s, p, change, status });
  }

  const form = document.querySelector('#purchase');
  if (!form) return;
  const submitBtn = form.querySelector('button[type="submit"]');
  const originalSubmitLabel = submitBtn ? submitBtn.textContent : 'Add';
  const cancelBtn = document.querySelector('#cancel-edit');
  if (cancelBtn) cancelBtn.style.display = 'none';

  if (typeof bindFilters === 'function') {
    bindFilters(s, p);
  }

  // Saves this month's entries the way every Activity change does, and remembers the list
  // before it for the Undo button. `next` is the whole new list, or a change made to the
  // latest saved month (st, pr) => void.
  function saveList(next, label) {
    const previous = [...(p.transactions || [])];
    let after = next;
    const success = change((st, pr) => {
      if (JSON.stringify(pr.transactions ?? []) !== JSON.stringify(previous))
        throw Error('Transactions changed. Reload and try again.');
      if (typeof next === 'function') next(st, pr);
      else pr.transactions = next;
      after = structuredClone(pr.transactions ?? []);
      return true;
    }, label);
    if (success)
      undoActivity = {
        previous,
        autoPaid: [...(p.autoPaid ?? [])],
        profile: s.selectedProfile,
        month: s.selectedMonth,
        after,
      };
    return success;
  }

  bindEntryRow({ s, p, saveList, status });
  // F4 split editor: a dialog on desktop, a full sheet on phones (activity.css).
  function openSplitEditor(id) {
    const txn = (p.transactions || []).find((t) => t.id === id);
    if (!txn) return;
    const income = direction(txn, p) > 0;
    const groups = p.groups.filter((g) => (kindOf(g) === 'income') === income);
    const lineOptions = (selected) =>
      `<option value="">Choose a line</option>` +
      groups
        .map(
          (g) =>
            `<optgroup label="${esc(g.name)}">${g.items
              .filter(canRecord)
              .map(
                (i) =>
                  `<option value="${esc(i.id)}" ${i.id === selected ? 'selected' : ''}>${esc(i.name)}</option>`,
              )
              .join('')}</optgroup>`,
        )
        .join('');
    // A single entry starts as its own line for the whole amount plus one empty part.
    const start = txn.splits ? txn.splits : [...parts(txn), { itemId: '', amount: null }];
    const partRow = (part, index) => `<div class="split-part">
        <label>Line<select name="line">${lineOptions(part.itemId)}</select></label>
        <label>Amount<input name="part-amount" type="text" inputmode="decimal" autocomplete="off" value="${esc(inputValue(part.amount, s.currency))}"></label>
        <label>Note<input name="part-note" maxlength="120" value="${esc(part.note ?? '')}"></label>
        <button type="button" class="text-button" data-remove-part aria-label="Remove part ${index + 1}">Remove</button>
      </div>`;
    const dialog = document.createElement('dialog');
    dialog.className = 'split-editor';
    dialog.setAttribute('aria-labelledby', 'split-title');
    dialog.innerHTML = `<form method="dialog" class="split-form" novalidate>
      <h2 id="split-title">${txn.splits ? 'Edit split' : 'Split entry'}</h2>
      <p class="split-entry">${esc([txn.date, txn.payee, txn.note].filter(Boolean).join(' · '))}${txn.refund ? ' · refund' : ''}</p>
      <label class="split-total">Total<input name="total" type="text" inputmode="decimal" autocomplete="off" value="${esc(inputValue(txn.amount, s.currency))}"></label>
      <p class="split-scope">${income ? 'Income lines only, because this entry is income.' : 'Spending lines only, because this entry is spending.'}</p>
      <div class="split-parts">${start.map(partRow).join('')}</div>
      <button type="button" class="text-button" data-add-part>Add part</button>
      <p class="split-left" aria-live="polite"></p>
      <p class="split-error" role="alert"></p>
      <div class="split-actions">
        ${txn.splits ? '<button type="button" class="button secondary" data-unsplit>Unsplit</button>' : ''}
        <button type="button" class="button secondary" data-cancel>Cancel</button>
        <button type="submit" class="button primary">Save split</button>
      </div></form>`;
    document.body.append(dialog);
    const formEl = dialog.querySelector('form');
    const list = dialog.querySelector('.split-parts');
    const left = dialog.querySelector('.split-left');
    const error = dialog.querySelector('.split-error');
    const read = (text) => parseMoney(text, s.currency);
    const tryRead = (text) => {
      try {
        return read(text) ?? 0;
      } catch {
        return null;
      }
    };
    const rows = () => [...list.querySelectorAll('.split-part')];
    function refresh() {
      const total = tryRead(formEl.elements.total.value);
      const amounts = rows().map((r) => tryRead(r.querySelector('[name=part-amount]').value));
      rows().forEach((r, i) => {
        const button = r.querySelector('[data-remove-part]');
        button.disabled = rows().length <= 2;
        button.setAttribute('aria-label', `Remove part ${i + 1}`);
      });
      dialog.querySelector('[data-add-part]').disabled = rows().length >= 20;
      if (total == null || amounts.includes(null)) {
        left.textContent = 'Left to split: check the amounts above.';
        left.dataset.state = '';
        return;
      }
      const gap = total - amounts.reduce((a, b) => a + b, 0);
      left.textContent =
        gap === 0
          ? `Left to split: ${money(0, s.currency)}. Every cent is split.`
          : gap > 0
            ? `Left to split: ${money(gap, s.currency)}`
            : `Split ${money(-gap, s.currency)} more than the total`;
      left.dataset.state = gap === 0 ? 'done' : '';
    }
    function close() {
      dialog.close();
      dialog.remove();
      document.querySelector(`[data-split="${CSS.escape(id)}"]`)?.focus();
    }
    formEl.addEventListener('input', refresh);
    formEl.addEventListener('change', refresh);
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      close();
    });
    dialog.addEventListener('click', (e) => {
      if (e.target.closest('[data-cancel]')) return close();
      const remove = e.target.closest('[data-remove-part]');
      if (remove && rows().length > 2) {
        const row = remove.closest('.split-part');
        const next = row.nextElementSibling ?? row.previousElementSibling;
        row.remove();
        next?.querySelector('select')?.focus();
        refresh();
        return;
      }
      if (e.target.closest('[data-add-part]') && rows().length < 20) {
        list.insertAdjacentHTML('beforeend', partRow({ itemId: '', amount: null }, rows().length));
        rows().at(-1).querySelector('select').focus();
        refresh();
        return;
      }
      if (e.target.closest('[data-unsplit]')) {
        const draft = { groups: p.groups, transactions: structuredClone(p.transactions) };
        unsplitEntry(draft, id);
        if (saveList(draft.transactions, 'Unsplit entry')) close();
      }
    });
    formEl.addEventListener('submit', (e) => {
      e.preventDefault();
      error.textContent = '';
      let total;
      const partsList = [];
      try {
        total = read(formEl.elements.total.value);
        if (!total) throw Error('Enter a total greater than zero.');
      } catch (err) {
        error.textContent = 'Total: ' + err.message;
        formEl.elements.total.focus();
        return;
      }
      for (const [index, row] of rows().entries()) {
        const amountEl = row.querySelector('[name=part-amount]');
        try {
          partsList.push({
            itemId: row.querySelector('[name=line]').value,
            amount: read(amountEl.value) ?? 0,
            note: row.querySelector('[name=part-note]').value,
          });
        } catch (err) {
          error.textContent = `Part ${index + 1}: ${err.message}`;
          amountEl.focus();
          return;
        }
      }
      const sum = partsList.reduce((a, b) => a + b.amount, 0);
      if (sum !== total) {
        const gap = Math.abs(total - sum);
        error.textContent = `Parts add up to ${money(sum, s.currency)}, ${money(gap, s.currency)} ${sum < total ? 'short' : 'over'}.`;
        return;
      }
      const problem = splitProblem(p, total, partsList);
      if (problem) {
        error.textContent = problem;
        return;
      }
      const draft = { groups: p.groups, transactions: structuredClone(p.transactions) };
      splitEntry(draft, id, partsList, total);
      if (saveList(draft.transactions, txn.splits ? 'Edit split' : 'Split entry')) close();
      else error.textContent = 'Not saved. Your last saved entry is still there.';
    });
    refresh();
    dialog.showModal();
    (rows()[1]?.querySelector('select') ?? formEl.elements.total).focus();
  }

  function setEditMode(id) {
    const txn = (p.transactions || []).find((t) => t.id === id);
    if (!txn) return;
    form.dataset.editId = id;
    const category = form.elements.itemId;
    // Undo what editing an earlier split entry set up, so it never carries over.
    form.querySelector?.('[data-split-option]')?.remove();
    category.disabled = false;
    form.elements.amount.readOnly = false;
    // A split entry keeps its parts: its lines and total change in the split editor.
    if (!txn.splits) category.value = txn.itemId;
    else if (category.ownerDocument) {
      const option = category.ownerDocument.createElement('option');
      option.value = '';
      option.dataset.splitOption = '';
      option.textContent = `Split across ${txn.splits.length} lines`;
      category.prepend(option);
      category.value = '';
      category.disabled = true;
    }
    form.elements.amount.value = inputValue(txn.amount, s.currency);
    form.elements.amount.readOnly = Boolean(txn.splits);
    form.scrollIntoView({ block: 'center' });
    form.elements.date.value = txn.date;
    form.elements.note.value = txn.note || '';
    form.elements.refund.checked = !!txn.refund;
    if (form.elements.accountId) form.elements.accountId.value = txn.accountId ?? '';
    if (submitBtn) submitBtn.textContent = 'Update';
    if (cancelBtn) cancelBtn.style.display = '';
  }

  function clearEditMode() {
    form.reset();
    form.querySelector?.('[data-split-option]')?.remove();
    if (form.elements.itemId) form.elements.itemId.disabled = false;
    if (form.elements.amount) form.elements.amount.readOnly = false;
    delete form.dataset.editId;
    if (submitBtn) submitBtn.textContent = originalSubmitLabel;
    if (cancelBtn) cancelBtn.style.display = 'none';
  }

  function handleSubmit(e) {
    e.preventDefault();
    const fd = new FormData(form);
    const itemId = fd.get('itemId');
    const amountRaw = fd.get('amount');
    let amount;
    try {
      amount = parseMoney(amountRaw, s.currency);
    } catch (error) {
      status(error.message, true);
      return;
    }
    const date = fd.get('date');
    const note = fd.get('note') || '';
    const refund = fd.get('refund') ? true : false;
    const accountId = fd.get('accountId') || '';

    if (!amount || amount <= 0) {
      status('Amount must be positive.', true);
      return;
    }
    if (!date || date.slice(0, 7) !== s.selectedMonth) {
      status('Date must be within selected month.', true);
      return;
    }

    const editingId = form.dataset.editId;
    const transactions = p.transactions || [];
    const editingSplit = transactions.find((t) => t.id === editingId && t.splits);
    if (editingSplit && amount !== editingSplit.amount) {
      status(
        'This entry is split. Change its total in the split editor, or unsplit it first.',
        true,
      );
      return;
    }
    const isDuplicate = transactions.some((t) => {
      if (editingId && t.id === editingId) return false;
      return (
        Math.abs(t.amount - amount) < 0.001 &&
        t.date === date &&
        // A split entry is one entry: same total, date and direction is a likely duplicate.
        (!t.splits ? t.itemId === itemId : true) &&
        !!t.refund === refund
      );
    });
    if (isDuplicate) {
      if (!confirm('Duplicate transaction exists. Add anyway?')) return;
    }

    let newTransactions;
    if (editingId) {
      newTransactions = transactions.map((t) => {
        if (t.id === editingId) {
          return {
            id: editingId,
            itemId: t.splits ? null : itemId,
            amount,
            date,
            note,
            refund,
            ...(accountId ? { accountId } : {}),
            ...(t.payee ? { payee: t.payee } : {}),
            ...(t.splits ? { splits: t.splits } : {}),
          };
        }
        return t;
      });
    } else {
      const newTxn = {
        id: crypto.randomUUID(),
        itemId,
        amount,
        date,
        note,
        refund,
        ...(accountId ? { accountId } : {}),
      };
      newTransactions = [...transactions, newTxn];
    }

    const previousTransactions = [...transactions];
    const success = change((st, pr) => {
      if (JSON.stringify(pr.transactions ?? []) !== JSON.stringify(transactions))
        throw Error('Transactions changed. Reload and try again.');
      pr.transactions = newTransactions;
      return true;
    });
    if (success) {
      undoActivity = {
        previous: previousTransactions,
        autoPaid: [...(p.autoPaid ?? [])],
        profile: s.selectedProfile,
        month: s.selectedMonth,
        after: newTransactions,
      };
      clearEditMode();
    }
  }

  form.addEventListener('submit', handleSubmit);

  form.closest('.activity').addEventListener('click', (e) => {
    const splitBtn = e.target.closest('[data-split]');
    if (splitBtn) {
      openSplitEditor(splitBtn.dataset.split);
      return;
    }
    const editBtn = e.target.closest('[data-edit]');
    if (editBtn) {
      const id = editBtn.dataset.edit;
      if (id) setEditMode(id);
      return;
    }

    const removeBtn = e.target.closest('[data-remove]');
    if (removeBtn) {
      const id = removeBtn.dataset.remove;
      if (!id) return;
      if (!confirm('Delete this transaction?')) return;
      const previousTransactions = [...(p.transactions || [])];
      const success = change((st, pr) => {
        if (JSON.stringify(pr.transactions ?? []) !== JSON.stringify(previousTransactions))
          throw Error('Transactions changed. Reload first.');
        pr.transactions = (pr.transactions || []).filter((t) => t.id !== id);
        return true;
      });
      if (success) {
        undoActivity = {
          previous: previousTransactions,
          autoPaid: [...(p.autoPaid ?? [])],
          profile: s.selectedProfile,
          month: s.selectedMonth,
          after: (p.transactions || []).filter((t) => t.id !== id),
        };
      }
      return;
    }

    if (e.target.closest('#cancel-edit')) {
      clearEditMode();
      return;
    }

    if (e.target.closest('#undo-activity')) {
      if (
        undoActivity &&
        undoActivity.profile === s.selectedProfile &&
        undoActivity.month === s.selectedMonth
      ) {
        change((st, pr) => {
          if (JSON.stringify(pr.transactions ?? []) !== JSON.stringify(undoActivity.after))
            throw Error('Transactions changed. Cannot undo.');
          pr.transactions = undoActivity.previous;
          for (const id of undoActivity.autoPaid) markCoveredBill(pr, id);
          return true;
        });
        undoActivity = null;
      } else {
        status('Nothing to undo or target mismatch.', true);
      }
      return;
    }
  });
}
