import { unlock, watchLock, lockControls, lock } from './lock-ui.mjs';
import { sameSession } from './secure-store.mjs';
import { demoState, monthToday } from './plan.mjs';
import { demo, budgetStore } from './workspace.mjs';
import { getProfile, calculate, validateBackup } from './core.mjs';
import { amountInputCents, inputValue, esc } from './format.mjs';
import { STORAGE_KEY, loadState, readFreshState, setProfileName } from './state.mjs';
import { assertClosedUnchanged, financialChange, restorePreview } from './close.mjs';
import { signed, reconcileAutoPaid } from './ledger.mjs';

import { bindFeatures, reminderSelect, reminderPanel } from './features.mjs';
import { copies } from './vault.mjs';
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./worker.mjs').catch(() => {});
const $ = (q, root = document) => root.querySelector(q);
let seed,
  state,
  view = 'overview',
  filterGroup = 'all',
  searchTerm = '',
  showBlanks = false,
  saveStatus = 'Saved on this device',
  saveError = false,
  persistenceBlocked = false;

function currentProfile() {
  return getProfile(state, seed, state.selectedMonth, state.selectedProfile);
}
function saveState() {
  commitState((s) => {
    if (!seed.source && !budgetStore().getItem(STORAGE_KEY)) s.selectedMonth = monthToday();
  });
}
function commitState(change, checkpointLabel = '') {
  try {
    const store = budgetStore();
    const before = store.getItem(STORAGE_KEY);
    const latest = readFreshState({ getItem: () => before }, seed);

    const prior = structuredClone(latest);
    change(latest);
    reconcileAutoPaid(latest);
    validateBackup(latest);
    const isFinancialChange = financialChange(prior, latest);
    assertClosedUnchanged(prior, latest, view === 'close');
    const after = JSON.stringify(latest);
    if (after !== before) store.setItem(STORAGE_KEY, after, before);
    if (before && isFinancialChange && after !== before) {
      copies(before, checkpointLabel).catch(() =>
        setStatus('Saved. Automatic backup unavailable.', true),
      );
    }

    state = latest;
    savedRevision++;
    persistenceBlocked = false;
    setStatus('Saved on this device');
    return true;
  } catch (error) {
    persistenceBlocked = loadState(budgetStore(), seed).persistenceBlocked;
    setStatus(
      `Not saved. Your last saved value is still there. ${error.message || ''}`.trim(),
      true,
    );
    return false;
  }
}
function setStatus(message, error = false) {
  saveStatus = message;
  saveError = error;
  const el = $('#save-status');
  if (el) {
    el.classList.remove('just-saved');
    el.textContent = message;
    el.classList.toggle('error-text', error);
  }
}
function edit(mutator) {
  const month = state.selectedMonth;
  const profileId = state.selectedProfile;
  try {
    const saved = commitState((latest) =>
      mutator(getProfile(latest, seed, month, profileId), latest),
    );
    render();
    return saved;
  } catch (error) {
    setStatus(error.message || 'Not saved. Your last saved value is still there.', true);
  }
}
function getComputed() {
  const profile = currentProfile();
  return { profile, result: calculate(profile) };
}
function navigate(nextView, { historyEntry = true, filter = 'all', blanks = false } = {}) {
  view = nextView;
  if (view === 'budget') {
    filterGroup = filter;
    showBlanks = blanks;
    searchTerm = '';
  }
  const cleanUrl = new URL(location.href);
  cleanUrl.hash = '';
  const url =
    view === 'help'
      ? '#help'
      : helpHashes.includes(location.hash)
        ? cleanUrl.pathname + cleanUrl.search
        : location.href;
  if (historyEntry) history.pushState({ emberView: view }, '', url);
  render();
  window.scrollTo(0, 0);
}
window.emberNavigate = (nextView) => navigate(nextView);
window.addEventListener('popstate', (event) => {
  if (event.state?.emberView) {
    view = event.state.emberView;
    render();
  } else if (helpHashes.includes(location.hash)) {
    view = 'help';
    render();
  }
});
import { screen, GROUP_NAMES } from './render.mjs';
import { downloadJSON, exportCSV } from './io.mjs';
const helpHashes = [
  '#help',
  '#example',
  '#tracking',
  '#backup',
  '#trouble',
  '#tools',
  '#reconcile',
  '#statements',
];
function openChapter() {
  if (helpHashes.includes(location.hash)) {
    view = 'help';
    render();
    document.getElementById(location.hash.slice(1))?.scrollIntoView();
  } else if (view === 'help') {
    view = 'overview';
    render();
  }
}
window.addEventListener('hashchange', openChapter);
let savedRevision = 0;
let shownRevision = 0;
let lastMonth;
let previousScreen;
function animateChanges() {
  const month = state.selectedMonth;
  const changed = lastMonth && lastMonth !== month;
  const direction = lastMonth < month ? 1 : -1;
  lastMonth = month;
  const saved = shownRevision !== savedRevision && !saveError;
  shownRevision = savedRevision;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const ease = 'cubic-bezier(.2,.8,.2,1)';
  if (previousScreen && previousScreen !== view) {
    $('.nav-item.active svg')?.animate(
      [
        { transform: 'scale(.72) rotate(-10deg)' },
        { transform: 'scale(1.16)', offset: 0.55 },
        { transform: 'none' },
      ],
      { id: 'ember-navigation', duration: 320, easing: ease },
    );
    document.querySelectorAll('.breakdown-bar i').forEach((bar, i) =>
      bar.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], {
        duration: 420,
        delay: Math.min(i, 8) * 28,
        fill: 'backwards',
        easing: ease,
      }),
    );
  }
  if (changed)
    $('.content')?.animate(
      [
        { opacity: 0.68, transform: 'translateX(' + direction * 14 + 'px)' },
        { opacity: 1, transform: 'none' },
      ],
      { id: 'ember-month', duration: 285, easing: ease },
    );
  if (saved) {
    const status = $('#save-status');
    status?.classList.add('just-saved');
    status?.animate(
      [
        { opacity: 0.5, transform: 'translateY(3px)' },
        { opacity: 1, transform: 'none' },
      ],
      { id: 'ember-saved', duration: 290, easing: ease },
    );
  }
}
function animateBudget(screen, before) {
  const content = document.querySelector('.content');
  if (!content || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const arriving = previousScreen !== screen;
  const initial = previousScreen === undefined;
  previousScreen = screen;
  if (initial) return;
  if (arriving) {
    const ease = 'cubic-bezier(.2,.8,.2,1)';
    const sections =
      content.children.length === 1 && content.firstElementChild.children.length
        ? content.firstElementChild.children
        : content.children;
    [...sections].slice(0, 6).forEach((section, index) => {
      section.animate(
        [
          { opacity: 0.65, transform: 'translateY(7px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 240, delay: index * 24, easing: ease, fill: 'backwards' },
      );
    });
    content.querySelectorAll('.rail-allocated, progress').forEach((bar) =>
      bar.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], {
        duration: 420,
        easing: ease,
      }),
    );
  } else {
    content
      .querySelectorAll('.budget-total strong,.remaining-value,.metric-card strong,.big')
      .forEach((element, i) => {
        if (before[i] !== undefined && before[i] !== element.textContent)
          element.animate(
            [
              { color: '#b63f00', translate: '0 5px' },
              { color: 'inherit', translate: '0 0' },
            ],
            { duration: 450, easing: 'ease-out' },
          );
      });
  }
}

function render() {
  if (!state) return;
  document.body.classList.remove('more-open');
  const active = document.activeElement;
  const focusKey =
    active && active.matches('input,select,textarea,button') && active.id ? active.id : '';
  const selection =
    focusKey && typeof active.selectionStart === 'number'
      ? [active.selectionStart, active.selectionEnd]
      : null;
  const before = [
    ...document.querySelectorAll(
      '.content :is(.budget-total strong,.remaining-value,.metric-card strong,.big)',
    ),
  ].map((el) => el.textContent);
  $('#app').innerHTML = screen({
    seed,
    state,
    view,
    filterGroup,
    searchTerm,
    showBlanks,
    saveStatus,
    saveError,
    persistenceBlocked,
    getComputed,
  });
  animateChanges();
  animateBudget(view, before);
  bind();
  bindFeatures({
    s: state,
    p: currentProfile(),
    seed,
    commit: commitState,
    render,
    restore: replaceAll,
    status: setStatus,
    blocked: persistenceBlocked,
  });
  if (focusKey) {
    const next = document.getElementById(focusKey);
    if (next) {
      next.focus({ preventScroll: true });
      if (selection && next.setSelectionRange) next.setSelectionRange(...selection);
    }
  }
  window.dispatchEvent(
    new window.CustomEvent('ember-ready', {
      detail: { state, seed, view, commit: commitState, render, getComputed },
    }),
  );
  if (!demo) lockControls(view, persistenceBlocked);
}
function refreshReminders() {
  const panel = $('#bill-reminders');
  if (!panel) return;
  const html = reminderPanel(state);
  if (panel.dataset.date === new Date().toDateString()) return;
  panel.dataset.date = new Date().toDateString();
  panel.innerHTML = html;
  panel.onclick = (e) => {
    const entry = e.target.closest('[data-reminder-month]');
    if (!entry) return;
    if (
      !commitState((latest) => {
        if (latest.selectedProfile !== state.selectedProfile)
          throw Error('Reload your budget first.');
        latest.selectedMonth = entry.dataset.reminderMonth;
      })
    )
      return;
    navigate('bills');
    const target = [...document.querySelectorAll('[data-paid]')].find(
      (b) => b.dataset.paid === entry.dataset.bill,
    );
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'center' });
  };
}
window.setInterval(refreshReminders, 60000);
document.addEventListener('visibilitychange', refreshReminders);
function bind() {
  refreshReminders();
  document.querySelectorAll('input[data-item]').forEach((input) =>
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Tab' && event.key !== 'Enter') return;
      const fields = [
        ...document.querySelectorAll('input[data-item]:not([readonly]):not(:disabled)'),
      ];
      const next = fields[fields.indexOf(input) + (event.shiftKey ? -1 : 1)];
      if (!next) return;
      event.preventDefault();
      input.blur();
      if (!input.validity.valid) {
        input.focus();
        return;
      }
      document.getElementById(next.id)?.focus();
    }),
  );
  document.querySelectorAll('[data-view]').forEach((el) =>
    el.addEventListener('click', (event) => {
      event.preventDefault();
      closeMore();
      navigate(el.dataset.view, {
        filter: el.dataset.filter || 'all',
        blanks: el.hasAttribute('data-blanks'),
      });
    }),
  );
  const moreSheet = $('#mobile-more-sheet'),
    backdrop = $('.mobile-more-backdrop'),
    trigger = $('.mobile-more-trigger');
  function closeMore() {
    if (!moreSheet) return;
    moreSheet.hidden = true;
    backdrop.hidden = true;
    trigger?.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('more-open');
  }
  trigger?.addEventListener('click', () => {
    const open = moreSheet.hidden;
    moreSheet.hidden = !open;
    backdrop.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('more-open', open);
    if (open) moreSheet.querySelector('.more-close')?.focus();
  });
  backdrop?.addEventListener('click', closeMore);
  $('.more-close')?.addEventListener('click', closeMore);
  moreSheet?.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      const buttons = moreSheet.querySelectorAll('button');
      const first = buttons[0],
        last = buttons[buttons.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    if (e.key === 'Escape') {
      closeMore();
      trigger?.focus();
    }
  });
  $('[data-quick]')?.addEventListener('click', () =>
    window.dispatchEvent(new window.CustomEvent('ember-quick')),
  );
  $('#profile-select').addEventListener('change', (e) => {
    commitState((latest) => {
      latest.selectedProfile = e.target.value;
    });
    render();
  });
  $('#month-select').addEventListener('change', (e) => {
    commitState((latest) => {
      latest.selectedMonth = e.target.value;
    });
    render();
  });
  $('#mobile-month-select')?.addEventListener('change', (e) => {
    commitState((latest) => {
      latest.selectedMonth = e.target.value;
    });
    render();
  });
  $('#mobile-year-select')?.addEventListener('change', (e) => {
    const month = state.selectedMonth.slice(5, 7);
    commitState((latest) => {
      latest.selectedMonth = `${e.target.value}-${month}`;
    });
    render();
  });
  $('#mobile-profile-select')?.addEventListener('change', (e) => {
    commitState((latest) => {
      latest.selectedProfile = e.target.value;
    });
    render();
  });
  $('#year-select')?.addEventListener('change', (e) => {
    const year = e.target.value;
    const current = state.selectedMonth;
    const month = current.slice(5, 7);
    commitState((latest) => {
      latest.selectedMonth = `${year}-${month}`;
    });
    render();
  });
  $('#show-blanks')?.addEventListener('change', (e) => {
    showBlanks = e.target.checked;
    render();
  });
  document.querySelectorAll('[data-rename]').forEach((form) =>
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = form.querySelector('input').value;
      commitState((latest) => setProfileName(latest, form.dataset.rename, name));
      render();
    }),
  );
  $('#search')?.addEventListener('input', (e) => {
    const pos = e.target.selectionStart;
    searchTerm = e.target.value;
    render();
    const next = $('#search');
    next.focus();
    next.setSelectionRange(pos, pos);
  });
  $('#group-filter')?.addEventListener('change', (e) => {
    filterGroup = e.target.value;
    render();
  });
  document.querySelectorAll('input[data-item]').forEach((input) =>
    input.addEventListener('change', (e) => {
      const { item: id, field } = e.target.dataset;
      const savedItem = calculate(currentProfile())
        .groups.flatMap((group) => group.items)
        .find((item) => item.id === id);
      let cents;
      try {
        cents = amountInputCents(e.target.value, e.target.validity.badInput);
      } catch (error) {
        e.target.value = inputValue(savedItem?.[field] ?? null);
        e.target.setCustomValidity(error.message);
        e.target.reportValidity();
        return;
      }
      e.target.setCustomValidity('');
      const revision = savedRevision;
      const inputId = e.target.id;
      edit((profile) => {
        const item = profile.groups.flatMap((g) => g.items).find((x) => x.id === id);
        if (!item) return;
        if (field === 'actual') {
          const total = (profile.transactions ?? [])
            .filter((t) => t.itemId === id)
            .reduce((n, t) => n + signed(t), 0);
          if (cents == null) {
            item.actual = null;
          } else {
            const manual = cents - total;
            if (manual < 0) {
              throw new Error(
                'Manual portion cannot be negative. Remove an entry in Transactions first.',
              );
            }
            item.actual = manual;
          }
        } else {
          item[field] = cents;
        }
      });
      if (
        savedRevision !== revision &&
        !saveError &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ) {
        document
          .getElementById(inputId)
          ?.closest('.amount-input')
          ?.animate(
            [
              { backgroundColor: 'var(--cream)', boxShadow: 'inset 0 0 0 2px var(--ember)' },
              { backgroundColor: 'transparent', boxShadow: 'inset 0 0 0 0 transparent' },
            ],
            { id: 'ember-entry', duration: 720, easing: 'ease-out' },
          );
      }
    }),
  );
  $('#add-category')?.addEventListener('click', openAddDialog);
  document.querySelectorAll('.delete-item').forEach((btn) =>
    btn.addEventListener('click', () => {
      const profile = currentProfile(),
        item = profile.groups.flatMap((g) => g.items).find((x) => x.id === btn.dataset.item);
      if (!item || !confirm(`Delete “${item.name}” from this profile and month?`)) return;
      edit((p, latest) => {
        if (p.transactions?.some((t) => t.itemId === btn.dataset.item))
          throw Error('Remove linked transactions first.');
        if (p.paid) p.paid = p.paid.filter((id) => id !== btn.dataset.item);
        for (const g of p.groups) g.items = g.items.filter((i) => i.id !== btn.dataset.item);
        if (
          latest.schedules &&
          !Object.values(latest.months).some(
            (m) =>
              m.id === p.id && m.groups.some((g) => g.items.some((i) => i.id === btn.dataset.item)),
          )
        )
          latest.schedules = latest.schedules.filter(
            (r) => r.profile !== p.id || r.itemId !== btn.dataset.item,
          );
      });
    }),
  );
  $('#currency-select')?.addEventListener('change', (e) => {
    commitState((latest) => {
      latest.currency = e.target.value;
    });
    render();
  });
  $('#backup-json')?.addEventListener('click', () => downloadJSON(seed));
  $('#export-csv')?.addEventListener('click', () => exportCSV(state, currentProfile()));
  $('#restore-file')?.addEventListener('change', restoreJSON);

  // Disable edits if closed, add banner
  const profile = currentProfile();
  if (profile?.closed && ['budget', 'transactions', 'bills', 'import'].includes(view)) {
    document
      .querySelectorAll(
        'input[data-item], button.delete-item, #add-category, #schedule button, [data-edit-schedule], #roll button, #purchase button, [data-edit], [data-remove], [data-paid], [data-payment] button, [data-link] button, #import-confirm',
      )
      .forEach((el) => {
        el.disabled = true;
      });
    if (!$('[data-view="close"].closed-banner')) {
      const banner = document.createElement('button');
      banner.className = 'button secondary closed-banner';
      banner.dataset.view = 'close';
      banner.textContent = 'This month is closed. Tap to reopen.';
      $('.content').prepend(banner);
      banner.addEventListener('click', (event) => {
        event.preventDefault();
        view = 'close';
        render();
        window.scrollTo(0, 0);
      });
    }
  } else {
    $('[data-view="close"].closed-banner')?.remove();
  }
}
function openAddDialog() {
  const bill = view === 'bills';
  const dialog = document.createElement('dialog');
  dialog.className = 'category-dialog';
  dialog.innerHTML = /* HTML */ `<form method="dialog" id="category-form">
    <div class="dialog-heading">
      <div>
        <h2>Add ${bill ? 'bill' : 'category'}</h2>
      </div>
      <button class="icon-button close-dialog" aria-label="Close">×</button>
    </div>
    <label
      >${bill ? 'Bill' : 'Category'} name<input
        name="name"
        required
        maxlength="80"
        autocomplete="off" /></label
    ><label
      >Section<select name="group">
        ${Object.entries(GROUP_NAMES)
          .map(([id, name]) => /* HTML */ `<option value="${id}">${name}</option>`)
          .join('')}
      </select></label
    ><label
      >Due day <span class="optional">${bill ? '' : '(optional)'}</span
      ><input
        name="dueDay"
        ${bill ? 'required' : ''}
        type="number"
        min="1"
        max="31"
        placeholder="—"
    /></label>
    ${bill ? reminderSelect(3) : ''}
    <div class="dialog-actions">
      <button class="button secondary cancel-dialog">Cancel</button
      ><button class="button primary" type="submit">Add ${bill ? 'bill' : 'category'}</button>
    </div>
  </form>`;
  document.body.append(dialog);
  if (bill) dialog.querySelector('[name=group]').value = 'bills';
  dialog.showModal();
  dialog.querySelector('[name="name"]').focus();
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
  dialog.querySelector('#category-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget),
      name = String(fd.get('name')).trim(),
      groupId = String(fd.get('group')),
      dayText = String(fd.get('dueDay')).trim(),
      day = dayText ? Number(dayText) : null;
    if (!name || (day != null && (!Number.isInteger(day) || day < 1 || day > 31))) return;
    const saved = edit((profile, latest) => {
      if (profile.groups.reduce((n, g) => n + g.items.length, 0) >= 1000)
        throw new Error('This profile has reached the 1,000 category limit.');
      const g = profile.groups.find((x) => x.id === groupId);
      if (!g) return;
      let id = `custom-${Date.now().toString(36)}`;
      while (profile.groups.some((x) => x.items.some((i) => i.id === id))) id += 'x';
      g.items.push({
        id,
        name,
        planned: null,
        actual: null,
        rate: null,
        dueDay: day,
        source: null,
        formula: null,
      });
      if (bill && fd.get('reminderDays') !== '') {
        (latest.schedules ??= []).push({
          profile: profile.id,
          itemId: id,
          day,
          active: Array.from({ length: 12 }, (_, i) => i + 1),
          reminderDays: Number(fd.get('reminderDays')),
        });
      }
    });
    if (!saved) {
      let msg = dialog.querySelector('[role=alert]');
      if (!msg) {
        msg = document.createElement('p');
        msg.setAttribute('role', 'alert');
        dialog.querySelector('form').append(msg);
      }
      msg.textContent = saveStatus;
      return;
    }
    dialog.close();
    dialog.remove();
  });
  dialog.querySelector('.cancel-dialog').addEventListener('click', (e) => {
    e.preventDefault();
    dialog.close();
    dialog.remove();
  });
  dialog.querySelector('.close-dialog').addEventListener('click', (e) => {
    e.preventDefault();
    dialog.close();
    dialog.remove();
  });
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
}
async function replaceAll(raw) {
  const clean = validateBackup(JSON.parse(raw));
  const before = budgetStore().getItem(STORAGE_KEY);
  const current = loadState(budgetStore(), seed).state;
  const proceed = confirm(restorePreview(current, clean));
  if (!proceed) return false;
  if (budgetStore().getItem(STORAGE_KEY) !== before)
    throw Error('Budget changed during confirmation. Review a fresh preview.');
  if (before) {
    try {
      await copies(before, 'Before restore');
    } catch (error) {
      if (!confirm('Warning: Could not create a backup before restore. Continue anyway?'))
        return false;
    }
  }
  if (budgetStore().getItem(STORAGE_KEY) !== before)
    throw new Error('Budget changed during restore. Try again.');
  budgetStore().setItem(STORAGE_KEY, JSON.stringify(clean), before);
  state = clean;
  persistenceBlocked = false;
  view = 'overview';
  setStatus('Backup restored.');
  render();
  return true;
}
async function restoreJSON(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    if (file.size > 16 * 1024 * 1024) throw new Error('Backup file must be 16 MB or smaller.');
    await replaceAll(await file.text());
  } catch (error) {
    setStatus(`Backup not restored: ${error.message || 'invalid file'}`, true);
  }
}
async function start() {
  history.replaceState(
    { emberView: helpHashes.includes(location.hash) ? 'help' : 'overview' },
    '',
    location.href,
  );
  try {
    if (!demo) {
      watchLock();
      await unlock();
    }
    const response = await fetch(demo ? './data/example.json' : './data/seed.json');
    if (!response.ok) throw new Error(`Seed data could not be loaded (${response.status}).`);
    seed = await response.json();
    if (demo) budgetStore().setItem(STORAGE_KEY, JSON.stringify(demoState(seed)));
    const loaded = loadState(budgetStore(), seed);
    state = loaded.state;
    persistenceBlocked = loaded.persistenceBlocked;
    if (loaded.error)
      setStatus(
        `Saved data is invalid: ${loaded.error.message}. Existing storage was left untouched.`,
        true,
      );
    if (loaded.raw === null) saveState();
    if (helpHashes.includes(location.hash)) openChapter();
    else render();
  } catch (error) {
    $('#app').innerHTML = /* HTML */ `<div class="fatal-error">
      <span class="ember-mark" aria-hidden="true"></span>
      <h1>Budget unavailable</h1>
      <p>${esc("Couldn't open your budget. Your saved data hasn't been changed.")}</p>
      <button class="button secondary" id="retry-load">Try again</button>
    </div>`;
    $('#retry-load').onclick = () => location.reload();
  }
}
window.addEventListener('storage', (event) => {
  if (!state || demo || (event.key !== STORAGE_KEY && event.key !== null)) return;
  if (!sameSession()) {
    lock();
    return;
  }
  const loaded = loadState(budgetStore(), seed);
  state = loaded.state;
  persistenceBlocked = loaded.persistenceBlocked;
  if (loaded.error)
    setStatus(
      `Saved data is invalid: ${loaded.error.message}. Existing storage was left untouched.`,
      true,
    );
  else setStatus('Saved on this device');
  render();
});
start();
