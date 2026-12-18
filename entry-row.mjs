// F5 · Spreadsheet-speed entry (PRD F5, TRD F5, APP_FLOW "Activity").
// An always-ready row above the ledger on screens wider than 900 px (activity.css hides it
// below that; phones keep the quick-entry sheet). Plain labelled inputs, not an ARIA grid.
// The category field follows the ARIA 1.2 combobox pattern.
//
// Keys: Tab moves along, Enter saves and starts a new row, Esc clears the row (or closes the
// category list first). In Date, `t` is today when today is in the selected month, and `+`/`-`
// move one day, stopping at the month's first and last days.
//
// No control here has an id: render() refocuses the element whose id was focused, and after a
// save the focus belongs on the new row's date.
import { esc } from './format.mjs';
import { parseMoney } from './core.mjs';
import { canRecord, kindOf, entryProblem, addEntry, duplicateOf } from './ledger.mjs';

// Carried across re-renders: the date and account of the last saved row, and what to focus.
const keep = { month: null, date: null, accountId: '', focus: false, flash: null };

const pad = (n) => String(n).padStart(2, '0');
const lastDay = (month) =>
  new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
export function todayIn(month, now = new Date()) {
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return today.slice(0, 7) === month ? today : null;
}
// One day forward or back, never leaving the month (entries must sit in their month).
export function stepDay(date, month, by) {
  const day =
    /^\d{4}-\d{2}-(\d{2})$/.test(date) && date.startsWith(month + '-') ? Number(date.slice(8)) : 1;
  return `${month}-${pad(Math.min(lastDay(month), Math.max(1, day + by)))}`;
}
// Lines whose name (or section name) contains the text. Order: exact name, name starts with
// it, a later word starts with it, anything else. Within one rank spending lines come before
// income lines (most entries are spending, and a wrong pick would flip the money's direction),
// then budget order.
export function filterLines(lines, text) {
  const q = text.trim().toLowerCase();
  if (!q) return lines;
  const hit = lines.filter(
    (l) => l.name.toLowerCase().includes(q) || l.section.toLowerCase().includes(q),
  );
  const rank = (l) => {
    const name = l.name.toLowerCase();
    if (name === q) return 0;
    if (name.startsWith(q)) return 1;
    if (name.split(/[^\p{L}\p{N}]+/u).some((word) => word.startsWith(q))) return 2;
    return 3;
  };
  return hit.sort((a, b) => rank(a) - rank(b) || Number(!!a.income) - Number(!!b.income));
}

const linesOf = (p) =>
  p.groups.flatMap((g) =>
    g.items.filter(canRecord).map((i) => ({
      id: i.id,
      name: i.name,
      section: g.name,
      income: kindOf(g) === 'income',
    })),
  );

export function entryRow(s, p) {
  if (keep.month !== s.selectedMonth) Object.assign(keep, { month: s.selectedMonth, date: null });
  const date = keep.date ?? todayIn(s.selectedMonth) ?? `${s.selectedMonth}-01`;
  const accounts = (s.accounts ?? []).filter((a) => a.profile === p.id);
  return `<form class="entry-row" data-entry-row novalidate aria-labelledby="entry-row-title" aria-describedby="entry-row-keys">
    <div class="entry-row-head"><h2 id="entry-row-title">New entry</h2><p id="entry-row-keys" class="sr-only">Tab moves along · Enter saves · Esc clears · in Date, t is today and + or − move a day</p></div>
    <div class="entry-row-fields">
      <label>Date<input name="entry-date" value="${esc(date)}" autocomplete="off" spellcheck="false" inputmode="numeric"></label>
      <label>Payee<input name="entry-payee" maxlength="60" autocomplete="off"></label>
      <div class="entry-combo"><label>Category<input name="entry-category" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="entry-row-lines" autocomplete="off" spellcheck="false"></label>
        <ul id="entry-row-lines" role="listbox" aria-label="Categories" hidden></ul></div>
      <label class="entry-amount">Amount<input name="entry-amount" inputmode="decimal" autocomplete="off"></label>
      <label>Account<select name="entry-account"><option value="">No account</option>${accounts.map((a) => `<option value="${esc(a.id)}" ${a.id === keep.accountId ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
      <label>Note<input name="entry-note" maxlength="120" autocomplete="off"></label>
      <button type="submit" class="button primary">Save</button>
    </div>
    <p class="entry-row-status" role="status" aria-live="polite"></p>
  </form>`;
}

export function bindEntryRow({ s, p, saveList, status }) {
  const form = globalThis.document?.querySelector?.('[data-entry-row]');
  if (!form) return;
  // Field names carry an entry- prefix so they never collide with the Activity form below.
  const el = form.elements;
  const f = {
    date: el['entry-date'],
    payee: el['entry-payee'],
    category: el['entry-category'],
    amount: el['entry-amount'],
    accountId: el['entry-account'],
    note: el['entry-note'],
  };
  const combo = f.category;
  const listbox = form.querySelector('[role=listbox]');
  const note = form.querySelector('.entry-row-status');
  const lines = linesOf(p);
  let shown = [];
  let active = -1;
  let chosen = null;

  const say = (text, error = false) => {
    note.textContent = text;
    note.dataset.error = error ? 'true' : 'false';
  };
  function paint() {
    listbox.innerHTML = shown
      .map(
        (l, i) =>
          `<li role="option" id="entry-line-${i}" data-line="${esc(l.id)}" aria-selected="${i === active}">${esc(l.name)}<span> · ${esc(l.section)}${l.income ? ' · money in' : ''}</span></li>`,
      )
      .join('');
    const open = shown.length > 0;
    listbox.hidden = !open;
    combo.setAttribute('aria-expanded', String(open));
    if (open && active >= 0) {
      combo.setAttribute('aria-activedescendant', `entry-line-${active}`);
      listbox.children[active]?.scrollIntoView?.({ block: 'nearest' });
    } else combo.removeAttribute('aria-activedescendant');
  }
  const closeList = () => {
    shown = [];
    active = -1;
    paint();
  };
  const isOpen = () => shown.length > 0;
  function choose(line) {
    chosen = line;
    combo.value = line ? line.name : '';
    closeList();
  }
  function clear() {
    for (const name of ['payee', 'category', 'amount', 'note']) f[name].value = '';
    f.date.value = keep.date ?? todayIn(s.selectedMonth) ?? `${s.selectedMonth}-01`;
    f.accountId.value = keep.accountId;
    chosen = null;
    closeList();
    say('');
    f.date.focus();
  }

  combo.addEventListener('input', () => {
    chosen = null;
    shown = filterLines(lines, combo.value).slice(0, 8);
    active = shown.length ? 0 : -1;
    paint();
  });
  combo.addEventListener('focus', () => combo.select?.());
  // A click opens the whole list (filtered by what is typed, unless a line is already chosen).
  combo.addEventListener('click', () => {
    if (isOpen()) return;
    shown = filterLines(lines, chosen ? '' : combo.value);
    active = shown.length ? 0 : -1;
    paint();
  });
  combo.addEventListener('blur', () => {
    // Leaving the field with a typed name that matches a line exactly picks that line.
    if (!chosen && combo.value.trim()) {
      const exact = lines.find((l) => l.name.toLowerCase() === combo.value.trim().toLowerCase());
      if (exact) choose(exact);
    }
    closeList();
  });
  listbox.addEventListener('mousedown', (e) => {
    const li = e.target.closest('[data-line]');
    if (!li) return;
    e.preventDefault();
    choose(lines.find((l) => l.id === li.dataset.line));
  });
  combo.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen()) {
        shown = filterLines(lines, chosen ? '' : combo.value).slice(0, 8);
        active = 0;
      } else active = (active + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
      paint();
    } else if (e.key === 'Tab' && isOpen() && active >= 0) {
      choose(shown[active]);
    } else if (e.key === 'Enter' && isOpen() && active >= 0) {
      e.preventDefault();
      e.stopPropagation();
      choose(shown[active]);
    } else if (e.key === 'Escape' && isOpen()) {
      e.preventDefault();
      e.stopPropagation();
      closeList();
    }
  });

  f.date.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 't' || e.key === 'T') {
      e.preventDefault();
      const today = todayIn(s.selectedMonth);
      if (today) f.date.value = today;
      else say(`Today isn't in ${s.selectedMonth}, so the date stays.`);
    } else if (
      ['+', '=', '-', '−'].includes(e.key) &&
      // While a date is half typed, a dash is part of it (2027-01-…). Once the field holds a
      // whole date, + and - step the day.
      /^\d{4}-\d{2}-\d{2}$/.test(f.date.value.trim())
    ) {
      e.preventDefault();
      f.date.value = stepDay(
        f.date.value,
        s.selectedMonth,
        e.key === '+' || e.key === '=' ? 1 : -1,
      );
    }
  });

  form.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      clear();
    } else if (e.key === 'Enter' && e.target.matches('input, select')) {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!chosen && combo.value.trim()) {
      const exact = lines.find((l) => l.name.toLowerCase() === combo.value.trim().toLowerCase());
      if (exact) chosen = exact;
    }
    let amount;
    try {
      amount = parseMoney(f.amount.value, s.currency);
    } catch (error) {
      say(error.message, true);
      f.amount.focus();
      return;
    }
    const payee = f.payee.value.trim();
    const record = {
      id: crypto.randomUUID(),
      date: f.date.value.trim(),
      amount: amount ?? 0,
      itemId: chosen?.id ?? '',
      note: f.note.value.trim(),
      refund: false,
      ...(f.accountId.value ? { accountId: f.accountId.value } : {}),
      ...(payee ? { payee } : {}),
    };
    const problem = entryProblem(p, s.accounts, record, { month: s.selectedMonth });
    if (problem) {
      say(problem, true);
      const field = /amount/i.test(problem)
        ? f.amount
        : /date/i.test(problem)
          ? f.date
          : /categor/i.test(problem)
            ? combo
            : /account/i.test(problem)
              ? f.accountId
              : /payee/i.test(problem)
                ? f.payee
                : f.note;
      field.focus();
      return;
    }
    if (
      duplicateOf(p, record) &&
      !confirm(
        'You already have an entry with the same amount and date on this line. Save it again?',
      )
    ) {
      f.amount.focus();
      return;
    }
    Object.assign(keep, { date: record.date, accountId: record.accountId ?? '', focus: true });
    keep.flash = record.id;
    // Quick entry's save path: checked again against the latest saved month, and a bill the
    // entry covers is marked paid.
    const save = (st, pr) =>
      addEntry(pr, st.accounts, record, {
        month: s.selectedMonth,
        markBill:
          kindOf(p.groups.find((g) => g.items.some((i) => i.id === record.itemId))) === 'bills',
      });
    if (!saveList(save, 'Entry row')) {
      keep.focus = false;
      keep.flash = null;
      say('Not saved. Your last saved entries are still there.', true);
      status?.('Not saved.', true);
    }
  });

  if (keep.focus) {
    keep.focus = false;
    f.date.focus();
    say('Saved. Undo is in the toolbar below.');
    const row = form.ownerDocument.querySelector(
      `.transaction-row[data-txn-id="${CSS.escape(keep.flash ?? '')}"]`,
    );
    keep.flash = null;
    if (row && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
      row.animate?.(
        [
          { opacity: 0.4, transform: 'translateY(-4px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 220, easing: 'ease-out' },
      );
  }
}
