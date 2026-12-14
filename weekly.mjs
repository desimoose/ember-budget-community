import { esc, money } from './format.mjs';
import { scheduledDay, kindOf, parts } from './ledger.mjs';
import { normalizeDescription } from './rules.mjs';
import { demo } from './workspace.mjs';

const WEEK = 7 * 86400000;
const key = (...values) => JSON.stringify(values);
const dateLabel = (date) =>
  new Date(date + 'T12:00').toLocaleDateString('en-CA', { month: 'short', day: 'numeric' });

// Only the selected, editable month. Decisions never post entries or mark a bill paid.
export function reviewItems(s, p, { now = new Date(), remind = false, lastBackup = null } = {}) {
  const items = [];
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  if (!p.closed && s.selectedProfile === p.id) {
    const schedules = new Map(
      (s.schedules ?? []).filter((r) => r.profile === p.id).map((r) => [r.itemId, r]),
    );
    const accounts = new Map(
      (s.accounts ?? []).filter((a) => a.profile === p.id).map((a) => [a.id, a.name]),
    );
    const labels = new Map();
    const income = new Set();
    const paid = new Set(p.paid);
    for (const group of p.groups) {
      for (const line of group.items) {
        labels.set(line.id, line.name);
        if (kindOf(group) === 'income') {
          income.add(line.id);
          continue;
        }
        if (paid.has(line.id)) continue;
        const rule = schedules.get(line.id);
        const day = scheduledDay(s.selectedMonth, rule?.day ?? line.dueDay, rule?.active, rule);
        if (!day) continue;
        const date = s.selectedMonth + '-' + String(day).padStart(2, '0');
        const stamp = Date.parse(date + 'T00:00Z');
        if (stamp > today + WEEK) continue;
        const amount = line.planned ?? rule?.amount;
        items.push({
          kind: 'bill',
          key: key('bill', line.id, date, amount),
          date,
          ids: [line.id],
          title: line.name + (amount != null ? ' · ' + money(amount, s.currency) + ' planned' : ''),
          hint:
            (stamp < today ? 'Past due' : stamp === today ? 'Due today' : 'Due soon') +
            ' · ' +
            dateLabel(date) +
            '. Check for an existing payment before recording another.',
          action: 'Check bill',
        });
      }
    }
    items.sort((a, b) => a.date.localeCompare(b.date));
    const matches = new Map();
    const spending = [];
    for (const t of p.transactions ?? []) {
      const lines = parts(t);
      // A virtual savings allocation intentionally has no bank account.
      if (
        !t.accountId &&
        t.id.startsWith('pot-entry-') &&
        lines.every((line) => line.itemId.startsWith('pot-'))
      )
        continue;
      const incoming = income.has(lines[0].itemId);
      const raw = t.note?.trim() || t.payee || '';
      const description = normalizeDescription(raw) || raw;
      const name = t.payee || raw || labels.get(lines[0].itemId);
      const title = () => name + ' · ' + money(t.amount, s.currency);
      // Keep differently named accounts and opposite cash flows separate. If no
      // merchant was recorded, require matching categories too.
      const signature = key(
        t.date,
        t.accountId || null,
        t.amount,
        incoming,
        Boolean(t.refund),
        description || lines.map((line) => line.itemId),
      );
      if (!matches.has(signature))
        matches.set(signature, {
          title,
          date: t.date,
          account: accounts.get(t.accountId),
          ids: [],
        });
      matches.get(signature).ids.push(t.id);
      if (incoming) continue;
      const needs = [];
      if (
        lines.some((line) =>
          /^(uncategori[sz]ed|unassigned)$/i.test(labels.get(line.itemId)?.trim()),
        )
      )
        needs.push('category');
      if (accounts.size && !t.accountId) needs.push('account');
      if (needs.length)
        spending.push({
          kind: 'spending',
          key: key('spending', t.id, needs, t.amount, t.date),
          ids: [t.id],
          title: title(),
          date: t.date,
          hint:
            dateLabel(t.date) +
            ' · Check the ' +
            needs.join(' and ') +
            ' for this ' +
            (t.splits ? 'split entry.' : t.refund ? 'refund.' : 'purchase.'),
          action: 'Review entry',
        });
    }
    for (const { title, date, account, ids } of matches.values()) {
      if (ids.length < 2) continue;
      items.push({
        kind: 'duplicate',
        key: key('duplicate', ids),
        date,
        title: title(),
        ids,
        hint:
          'Possible duplicate · ' +
          ids.length +
          ' matching entries on ' +
          dateLabel(date) +
          (account ? ' in ' + account : '') +
          '. Compare them before removing anything.',
        action: 'Compare entries',
      });
    }
    items.push(...spending);
  }
  if (remind && (!Number.isFinite(lastBackup) || now.getTime() - lastBackup >= WEEK)) {
    items.push({
      kind: 'backup',
      key: key('backup', lastBackup),
      title: 'Back up your budget',
      hint: 'No recent backup recorded here. Save an encrypted copy and check the file is in a safe place.',
      action: 'Open backup settings',
    });
  }
  return items;
}

// Keep decisions in this tab only. A lock/reload discards them. Rebuilding the
// queue reconciles resolved tasks before offering undo, even after navigation.
export function reviewSession() {
  const decisions = new Map();
  return {
    decide(item, choice) {
      decisions.set(item.key, choice);
    },
    remaining(items) {
      const active = new Set(items.map((item) => item.key));
      for (const id of decisions.keys()) if (!active.has(id)) decisions.delete(id);
      return items.filter((item) => !decisions.has(item.key));
    },
    undo() {
      const id = [...decisions.keys()].at(-1);
      decisions.delete(id);
      return id;
    },
    get skipped() {
      return [...decisions.values()].filter((choice) => choice === 'skip').length;
    },
  };
}

function backupStatus() {
  if (demo) return {};
  try {
    if (localStorage.getItem('ember-remind') === 'no') return {};
    return { remind: true, lastBackup: JSON.parse(localStorage.getItem('ember-exported'))?.time };
  } catch {
    return { remind: true };
  }
}

function visit(item) {
  const { kind, ids } = item;
  let target;
  if (kind === 'backup') {
    window.emberNavigate('settings');
    target = document.querySelector('#secret');
  } else if (kind === 'bill') {
    window.emberNavigate('bills');
    target = [...document.querySelectorAll('[data-paid]')].find((el) => el.dataset.paid === ids[0]);
  } else {
    window.emberNavigate('transactions');
    const selected = new Set(ids);
    for (const row of document.querySelectorAll('[data-txn-id]')) {
      if (!selected.has(row.dataset.txnId)) continue;
      row.classList.add('weekly-match');
      target ??= row.querySelector('[data-edit]');
    }
  }
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: 'center' });
}

let scope;
let session;
let expanded = false;
export function mountWeekly(root, ctx) {
  const s = ctx.state;
  const scopeKey = key(s.selectedProfile, s.selectedMonth, new Date().toDateString());
  if (scope !== scopeKey) {
    scope = scopeKey;
    session = reviewSession();
    expanded = false;
  }
  const { profile } = ctx.getComputed();
  const panel = document.createElement('details');
  panel.id = 'weekly-review';
  panel.className = 'panel';
  panel.open = expanded;
  panel.innerHTML =
    '<summary>Weekly review <span></span></summary><div class="weekly-content" aria-live="polite" aria-atomic="true"></div>';
  const body = panel.querySelector('.weekly-content');
  let items;
  const draw = (focus = false) => {
    if (!focus) items = reviewItems(s, profile, backupStatus());
    const waiting = session.remaining(items);
    const item = waiting[0];
    const done = items.length - waiting.length;
    const summary = panel.querySelector('summary span');
    summary.textContent = waiting.length
      ? waiting.length + ' to check'
      : session.skipped
        ? session.skipped + ' skipped'
        : 'Nothing pending';
    const month = new Date(s.selectedMonth + '-01T12:00').toLocaleDateString('en-CA', {
      month: 'long',
      year: 'numeric',
    });
    body.innerHTML = `
      <p>${month} · ${done - session.skipped} reviewed · ${session.skipped} skipped</p>
      ${items.length ? '<progress aria-label="Review steps completed" max="' + items.length + '" value="' + done + '"></progress>' : ''}
      <h3 tabindex="-1">${item ? esc(item.title) : session.skipped ? 'Review paused' : profile.closed ? 'This month is closed' : 'You’re caught up'}</h3>
      <p>${item ? esc(item.hint) : session.skipped ? 'Undo to revisit a skipped item.' : 'No more checks for the selected month.'}</p>
      <div class="weekly-actions">
        ${
          item
            ? `<button type="button" class="button secondary" data-weekly="open">${item.action}</button>
          <button type="button" class="text-button" data-weekly="reviewed">Reviewed</button>
          <button type="button" class="text-button" data-weekly="skip">Skip</button>`
            : ''
        }
        ${done ? '<button type="button" class="text-button" data-weekly="undo">Undo last step</button>' : ''}
      </div>
      ${items.length ? '<small>Review choices reset on reload or when you switch months or budgets. They never change your ledger.</small>' : ''}`;
    body.onclick = (event) => {
      const action = event.target.closest('[data-weekly]')?.dataset.weekly;
      if (!action) return;
      if (action === 'open') {
        expanded = true;
        return visit(item);
      }
      if (action === 'undo') session.undo();
      else session.decide(item, action);
      draw(true);
    };
    if (focus) body.querySelector('h3').focus({ preventScroll: true });
  };
  panel.ontoggle = () => {
    if (!panel.isConnected) return;
    expanded = panel.open;
    if (expanded) draw();
  };
  draw();
  const anchor = root.querySelector('.daily10');
  if (anchor) anchor.after(panel);
  else root.append(panel);
}
