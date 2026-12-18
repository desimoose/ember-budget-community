import { calculate } from './core.mjs';
import { CARRY, scheduledDay, kindOf, parts } from './ledger.mjs';
import { esc, money } from './format.mjs';
import { parseAmount } from './parse.mjs';

const MAX_CENTS = 1_000_000_000_000;

const parseSignedCents = (value, currency) => {
  if (typeof value !== 'string') throw new Error('Amount must be text.');
  const cents = parseAmount(value, { currency, allowSign: true });
  if (cents === null) throw new Error('Enter an amount.');
  return cents;
};

const getItemName = (calc, itemId) => {
  for (const group of calc.groups) {
    const item = group.items.find((i) => i.id === itemId);
    if (item) return item.name;
  }
  return itemId;
};
// A split entry names its first line and how many more it covers.
const entryName = (calc, t) => {
  const [first, ...rest] = parts(t);
  const name = getItemName(calc, first?.itemId);
  return rest.length ? `${name} and ${rest.length} more` : name;
};

export function reviewMonth(s, p) {
  const calc = calculate(p);
  const groups = calc.groups;
  const allItems = [];
  for (const group of groups) {
    if (group.items && Array.isArray(group.items)) {
      allItems.push(
        ...group.items.map((item) => ({
          ...item,
          isIncome: kindOf(group) === 'income',
          paid: p.paid?.includes(item.id),
        })),
      );
    }
  }

  const missing = [];
  const overspent = [];
  const mismatches = [];
  let plannedPositiveCount = 0;
  let actualNotNullCount = 0;
  let outstandingSum = 0;

  for (const item of allItems) {
    // Carry-in was already recorded in a prior month. Its Actual should stay blank.
    if (item.isIncome && item.id === CARRY) continue;
    const planned = item.planned ?? 0;
    const actual = item.actual ?? null;

    if (planned > 0 && actual === null) {
      missing.push(item);
    }

    if (
      !item.isIncome &&
      item.planned != null &&
      actual !== null &&
      actual !== undefined &&
      actual > planned
    ) {
      overspent.push(item);
    }

    if (item.paid === true && actual === null) {
      mismatches.push(item);
    }

    if (planned > 0) {
      plannedPositiveCount++;
      if (actual !== null && actual !== undefined) {
        actualNotNullCount++;
      }
    }

    if (!item.isIncome && !item.paid) {
      const rule = (s.schedules ?? []).find((r) => r.profile === p.id && r.itemId === item.id);
      const scheduled = scheduledDay(s.selectedMonth, rule?.day ?? item.dueDay, rule?.active, rule);
      if (scheduled !== null && scheduled !== undefined) {
        outstandingSum += Math.max(0, planned - (item.actual ?? 0));
      }
    }
  }

  const coverage =
    plannedPositiveCount === 0 ? 0 : Math.floor((actualNotNullCount / plannedPositiveCount) * 100);

  return {
    missing,
    overspent,
    mismatches,
    coverage,
    outstanding: outstandingSum,
    net: calc.actualRemaining,
  };
}
export function closeMonth(s, p, opening, ending) {
  if (!Number.isSafeInteger(opening) || Math.abs(opening) > MAX_CENTS)
    throw new Error('Invalid opening balance.');
  if (!Number.isSafeInteger(ending) || Math.abs(ending) > MAX_CENTS)
    throw new Error('Invalid ending balance.');
  const calc = calculate(p);
  if (calc.actualIncome == null) throw new Error('Cannot close a month with no actual income.');
  if (opening + calc.actualIncome - calc.actualAllocated !== ending)
    throw new Error('Opening and ending balances do not reconcile.');
  p.closed = { opening, ending };
}

export function reopenMonth(p) {
  delete p.closed;
}

export function financialChange(a, b) {
  function normalize(obj) {
    if (!obj || typeof obj !== 'object') return obj;
    const clone = { ...obj };
    delete clone.selectedMonth;
    delete clone.selectedProfile;
    return clone;
  }
  return JSON.stringify(normalize(a)) !== JSON.stringify(normalize(b));
}

function summary(state) {
  const profiles = Object.values(state.months);
  const currency = state.currency;
  let totalCount = 0;
  let totalAllocated = 0;
  let totalIncome = 0;
  const uniqueNames = new Set();
  let lines = [];
  for (const p of profiles) {
    const count = Array.isArray(p.transactions) ? p.transactions.length : 0;
    const { actualAllocated, actualIncome } = calculate(p);
    totalCount += count;
    totalAllocated += actualAllocated;
    totalIncome += actualIncome;
    uniqueNames.add(p.name);
  }
  lines.push(
    `${profiles.length} saved months · ${totalCount} transactions, Allocated ${money(totalAllocated, currency)}, Income ${money(totalIncome, currency)}`,
  );
  lines.push(`Unique names: ${[...uniqueNames].join(', ')}`);
  return lines.join('\n');
}

export function restorePreview(current, next) {
  return `Replace all budgets?\nCurrent:\n${summary(current)}\nIncoming:\n${summary(next)}`;
}
export function dashboard(s, p) {
  const r = reviewMonth(s, p);
  const calc = calculate(p);
  const transactions = p.transactions || [];
  const recent = transactions
    .slice()
    .sort((a, b) => (a.date > b.date ? -1 : 1))
    .slice(0, 3);
  const recentItems = recent
    .map(
      (t) => `
    <li class="activity-item ${t.refund ? 'refund' : ''}">
      <span class="activity-date">${esc(t.date)}</span>
      <span class="activity-name">${esc(entryName(calc, t))}</span>
      <span class="activity-amount">${money(t.refund ? -t.amount : t.amount, s.currency)}</span>
    </li>
  `,
    )
    .join('');
  const overspentList = r.overspent.length
    ? `<ul class="overspent-list">${r.overspent.map((n) => `<li>${esc(n.name)}</li>`).join('')}</ul>`
    : '<p class="no-overspent">No overspent items</p>';
  return `
    <div class="panel records">
      <div class="records-grid">
        <section class="records-feature">
          <h2 id="actuals-heading">Spending recorded</h2>
          <progress max="100" value="${r.coverage}" aria-labelledby="actuals-heading"></progress>
          <p>${Math.round(r.coverage)}% recorded · ${r.missing.length} missing</p>
        </section>
        <section class="records-feature">
          <h2>Bills still to pay</h2>
          <p>${money(r.outstanding, s.currency)}</p>
        </section>
      </div>
      <div class="records-review">
        <a href="#" data-view="close" class="review-link">Check mismatches</a>
        <span class="review-counts">${r.overspent.length} overspent · ${r.mismatches.length} mismatches</span>
      </div>
      <section class="records-activity">
        <h2>Recent activity</h2>
        ${recentItems ? `<ul class="activity-list">${recentItems}</ul>` : '<p class="no-activity">No recent payments or refunds</p>'}
      </section>
      <section class="records-overspent">
        <h2>Overspent</h2>
        ${overspentList}
      </section>
    </div>
  `;
}
export function closing(s, p) {
  const { actualIncome, actualAllocated } = calculate(p);
  const review = reviewMonth(s, p);
  const hasIssues = review.missing.length || review.mismatches.length || review.overspent.length;
  const netChange = actualIncome === null ? null : actualIncome - actualAllocated;
  const currency = esc(s.currency);

  const renderGroup = (title, items) => {
    if (!items.length) return '';
    return `
      <article class="panel records">
        <h3>${esc(title)}</h3>
        <ul>
          ${items
            .map(
              (item) => `
            <li>
              <span>${esc(item.name)}</span>
              <span>planned: ${item.planned === null ? '—' : money(item.planned, s.currency)}</span>
              <span>actual: ${item.actual === null ? '—' : money(item.actual, s.currency)}</span>
            </li>
          `,
            )
            .join('')}
        </ul>
      </article>
    `;
  };

  return `
    <div class="compact-heading">
      <h1>Reconcile month</h1>
      <p class="intro">Compare opening balance + actual income − recorded spending and savings to your statement. Use balances for the entire budget.</p>
    </div>

    <div class="metrics-grid">
      <article class="panel setting-card">
        <h2 class="small">Recorded income</h2>
        <strong>${actualIncome === null ? 'Needs income' : money(actualIncome, s.currency)}</strong>
      </article>
      <article class="panel setting-card">
        <h2 class="small">Recorded spending and savings</h2>
        <strong>${money(actualAllocated, s.currency)}</strong>
      </article>
      <article class="panel setting-card">
        <h2 class="small">Net change</h2>
        <strong>${netChange === null ? '—' : money(netChange, s.currency)}</strong>
      </article>
    </div>

    <section class="review">
      ${
        hasIssues
          ? `
            ${renderGroup('Missing actuals', review.missing)}
            ${renderGroup('Mismatches', review.mismatches)}
            ${renderGroup('Overspent', review.overspent)}
          `
          : `
            <article class="panel records">
              <p>No flagged entries. Compare your totals with your statement before closing.</p>
            </article>
          `
      }
    </section>

    ${
      p.closed
        ? `
          <div class="panel flow">
            <h2>Month closed</h2>
            <p>Opening balance: ${money(p.closed.opening, s.currency)}</p>
            <p>Ending balance: ${money(p.closed.ending, s.currency)}</p>
            <button id="reopen" type="button" class="button secondary">Reopen month</button>
          </div>
        `
        : `
          <form id="close-form" class="panel flow">
            <label for="opening">Opening balance (${currency})</label>
            <input type="text" inputmode="decimal" autocomplete="off" id="opening" name="opening" required>
            <label for="ending">Ending balance (${currency})</label>
            <input type="text" inputmode="decimal" autocomplete="off" id="ending" name="ending" required>
            <button type="submit" class="button primary">Close month</button>
          </form>
        `
    }
  `;
}
export function bindClose({ s, p, change, render, status }) {
  const form = document.querySelector('#close-form');
  const reopen = document.querySelector('#reopen');
  const onSubmit = (e) => {
    e.preventDefault();
    const openingInput = form.elements['opening'];
    const endingInput = form.elements['ending'];
    let opening, ending;
    try {
      opening = parseSignedCents(openingInput.value, s.currency);
      ending = parseSignedCents(endingInput.value, s.currency);
    } catch (err) {
      status(err.message, true);
      return;
    }
    const review = reviewMonth(s, p);
    const hasDiscrepancies =
      review.missing.length > 0 || review.mismatches.length > 0 || review.overspent.length > 0;
    if (!hasDiscrepancies && !confirm('Close this month and lock its entries?')) return;
    if (hasDiscrepancies) {
      const msg = `There are ${review.missing.length} missing, ${review.mismatches.length} paid without actual, and ${review.overspent.length} overspent items. Close anyway?`;
      if (!window.confirm(msg)) return;
    }
    try {
      change((st, pr) => closeMonth(st, pr, opening, ending), 'Month close');
    } catch (err) {
      status(err.message, true);
    }
  };
  const onReopen = (e) => {
    e.preventDefault();
    if (confirm('Reopen this month for editing?'))
      change((st, pr) => reopenMonth(pr), 'Before reopening');
  };
  if (form) form.addEventListener('submit', onSubmit);
  if (reopen) reopen.addEventListener('click', onReopen);
  return () => {
    if (form) form.removeEventListener('submit', onSubmit);
    if (reopen) reopen.removeEventListener('click', onReopen);
  };
}

export function assertClosedUnchanged(prior, latest, allowReopen) {
  const selectedKey = prior.selectedMonth + '|' + prior.selectedProfile;
  const deepEqual = (a, b) => {
    if (a === b) return true;
    if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    return keysA.every((k) => keysB.includes(k) && deepEqual(a[k], b[k]));
  };
  for (const [key, p] of Object.entries(prior.months)) {
    if (!p.closed) continue;
    const l = latest.months && latest.months[key];
    if (!l) throw new Error('Reopen this month before editing.');
    const pCopy = { ...p };
    const lCopy = { ...l };
    delete pCopy.name;
    delete lCopy.name;
    if (allowReopen && key === selectedKey && 'closed' in pCopy && !('closed' in lCopy)) {
      delete pCopy.closed;
    }
    if (!deepEqual(pCopy, lCopy)) {
      throw new Error('Reopen this month before editing.');
    }
  }
}
