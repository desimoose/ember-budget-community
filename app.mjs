import { mountDevices, requireRestoreReview } from './devices.mjs';
import { simplify } from './ledger-view.mjs';
import { mountFocus } from './focus-ui.mjs';
import { mountCalendar } from './calendar.mjs';
import { mountSheet } from './sheet.mjs';
import { mountSaving } from './saving.mjs';
import { unlock, watchLock, lockControls, lock, protect } from './lock-ui.mjs';
import { sameSession, encrypted as protectedLedger } from './secure-store.mjs';
import { demoState, monthToday } from './plan.mjs';
import { demo, budgetStore } from './workspace.mjs';
import { getProfile, calculate, validateBackup } from './core.mjs';
import { inputValue, esc } from './format.mjs';
import { sheetAmount } from './sheet.mjs';
import { STORAGE_KEY, loadState, readFreshState, upgradeStored } from './state.mjs';
import { assertClosedUnchanged, financialChange, restorePreview } from './close.mjs';
import { signedOn, reconcileAutoPaid } from './ledger.mjs';
import { readAnyVersion } from './schema.mjs';
import { migrateLegacyProfiles } from './import-profiles.mjs';

import { bindFeatures, reminderPanel } from './features.mjs';
import { copies, pinCopy, pinUpgradeCopy } from './vault.mjs';
import { native, phone } from './platform.mjs';
// The phone app already holds its files, and an offline cache could serve old ones after an update.
if (!native && 'serviceWorker' in navigator) navigator.serviceWorker.register('./worker.mjs').catch(() => {});
const $ = (q, root = document) => root.querySelector(q);
let seed,
  state,
  lastCell = null,
  view = 'overview',
  filterGroup = 'all',
  searchTerm = '',
  showBlanks = false,
  saveStatus = 'Saved on this device',
  saveError = false,
  persistenceBlocked = false,
  upgradeNote = false,
  upgradeError = null,
  newerVersion = false;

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
function edit(mutator, onSaved) {
  const month = state.selectedMonth;
  const profileId = state.selectedProfile;
  try {
    const saved = commitState((latest) =>
      mutator(getProfile(latest, seed, month, profileId), latest),
    );
    if (saved) onSaved?.();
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
import { screen } from './render.mjs';
import { bindStructure } from './structure-ui.mjs';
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
    upgradeNote,
    upgradeError,
    newerVersion,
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
      detail: {
        state,
        seed,
        view,
        commit: commitState,
        render,
        getComputed,
        restore: replaceAll,
        blocked: persistenceBlocked,
      },
    }),
  );
  if (!newerVersion && !upgradeError) {
    const root = $('.content'),
      ctx = {
        state,
        s: state,
        p: currentProfile(),
        profile: currentProfile(),
        view,
        commit: commitState,
        render,
        getComputed,
        edit,
        navigate,
        demo,
        seed,
      };
    if (view === 'budget') mountSheet(root, ctx);
    if (view === 'bills') mountCalendar(root, ctx);
    if (view === 'goals' || view === 'close') mountSaving(root, ctx);
    mountFocus(root, {
      ...ctx,
      lastCell,
      clearUndo: () => {
        lastCell = null;
      },
    });
  }
  if (!demo) lockControls(view, persistenceBlocked);
  if (!persistenceBlocked && !newerVersion && !upgradeError) {
    simplify(view);
    if (!demo)
      mountDevices(view, navigate, (next) => {
        state = next;
        lastCell = null;
        savedRevision++;
        setStatus('Saved on this device');
        render();
      });
  }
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
      if (
        !['Tab', 'Enter', 'ArrowDown', 'ArrowUp'].includes(event.key) ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey
      )
        return;
      const fields = [
        ...document.querySelectorAll('input[data-item]:not([readonly]):not(:disabled)'),
      ];
      const visible = fields.filter(
        (el) =>
          el.getClientRects().length &&
          (!event.key.startsWith('Arrow') || el.dataset.field === input.dataset.field),
      );
      const next =
        visible[visible.indexOf(input) + (event.key === 'ArrowUp' || event.shiftKey ? -1 : 1)];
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
    trigger?.focus();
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
      const buttons = moreSheet.querySelectorAll('button:enabled,input:enabled');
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
        cents = sheetAmount(e.target.value, e.target.validity.badInput, state.currency);
      } catch (error) {
        e.target.value = inputValue(savedItem?.[field] ?? null, state.currency);
        e.target.setCustomValidity(error.message);
        e.target.reportValidity();
        return;
      }
      e.target.setCustomValidity('');
      const revision = savedRevision;
      const inputId = e.target.id;
      let receipt;
      edit(
        (profile) => {
          const item = profile.groups.flatMap((g) => g.items).find((x) => x.id === id);
          if (!item) return;
          const before = item[field];
          if (field === 'actual') {
            const total = (profile.transactions ?? []).reduce((n, t) => n + signedOn(t, id), 0);
            if (cents == null) {
              item.actual = null;
            } else {
              const manual = cents - total;
              if (manual < 0) {
                throw new Error(
                  'This total is less than the payments already recorded. Check the entries in Activity first.',
                );
              }
              item.actual = manual;
            }
          } else {
            item[field] = cents;
          }
          if (item[field] !== before)
            receipt = {
              profile: state.selectedProfile,
              month: state.selectedMonth,
              id,
              field,
              before,
              after: item[field],
              name: item.name,
            };
        },
        () => {
          if (receipt) lastCell = receipt;
        },
      );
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
  // Budget switcher, Settings › Budgets, section and line structure, Add category (structure-ui.mjs).
  bindStructure({
    getState: () => state,
    seed,
    view,
    commit: commitState,
    render,
    currentProfile,
  });
  $('#currency-select')?.addEventListener('change', (e) => {
    commitState((latest) => {
      latest.currency = e.target.value;
    });
    render();
  });
  $('#backup-json')?.addEventListener('click', () => {
    if (!protectedLedger() || confirm('Download unencrypted JSON? Anyone with this file can read all budgets.')) downloadJSON(seed);
  });
  $('#upgrade-download')?.addEventListener('click', () => {
    if (!protectedLedger() || confirm('Download unencrypted JSON? Anyone with this file can read all budgets.')) downloadJSON(seed);
  });
  $('#dismiss-upgrade-note')?.addEventListener('click', () => {
    upgradeNote = false;
    render();
  });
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
async function replaceAll(raw) {
  const clean = readAnyVersion(raw).state;
  const before = budgetStore().getItem(STORAGE_KEY);
  const current = loadState(budgetStore(), seed).state;
  const warning = protectedLedger() ? '' : '\n\nThis device has no master passphrase. Continue saving all restored budgets here unencrypted? Cancel to set up protection first.';
  const proceed = confirm(restorePreview(current, clean) + warning);
  if (!proceed) return false;
  if (budgetStore().getItem(STORAGE_KEY) !== before)
    throw Error('Budget changed during confirmation. Review a fresh preview.');
  let storedIsCurrent = false;
  try {
    storedIsCurrent = before !== null && readAnyVersion(before).from >= 2;
  } catch {
    storedIsCurrent = false;
  }
  if (before && !storedIsCurrent) {
    // The stored text is version 1 not yet upgraded, newer, or unreadable: it may be the only
    // copy of that data, so it must be kept as a pinned copy before anything replaces it.
    let pinned = false;
    try {
      pinned = await pinCopy(before, 'Before restore');
    } catch {
      pinned = false;
    }
    if (!pinned)
      throw Error(
        "Ember couldn't keep a copy of your saved data, so nothing was restored. Download your data first.",
      );
  } else if (before) {
    try {
      await copies(before, 'Before restore');
    } catch (error) {
      if (!confirm('Warning: Could not create a backup before restore. Continue anyway?'))
        return false;
    }
  }
  if (budgetStore().getItem(STORAGE_KEY) !== before)
    throw new Error('Budget changed during restore. Try again.');
  if (!demo) requireRestoreReview();
  budgetStore().setItem(STORAGE_KEY, JSON.stringify(clean), before);
  lastCell = null;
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
    if (native) await phone();
    if (!demo) {
      watchLock();
      // Before anything is saved: a blank first save must never replace a good safety copy.
      if (native) await (await phone()).checkCopy();
      await unlock();
    }
    const response = await fetch(demo ? './data/example.json' : './data/seed.json');
    if (!response.ok) throw new Error(`Seed data could not be loaded (${response.status}).`);
    seed = await response.json();
    if (demo) budgetStore().setItem(STORAGE_KEY, JSON.stringify(demoState(seed)));
    const loaded = loadState(budgetStore(), seed);
    state = loaded.state;
    persistenceBlocked = loaded.persistenceBlocked;
    newerVersion = !!loaded.newer;
    if (loaded.upgradeFailed) {
      persistenceBlocked = true;
      upgradeError = loaded.error;
    }
    if (loaded.needsUpgrade) {
      // The only save of the upgrade. Nothing else saves until it succeeds.
      try {
        const result = await upgradeStored(budgetStore(), pinUpgradeCopy);
        state = result.state;
        persistenceBlocked = false;
        upgradeNote = result.upgraded;
      } catch (error) {
        persistenceBlocked = true;
        upgradeError = error;
      }
    }
    if (loaded.error && !loaded.newer && !loaded.upgradeFailed)
      setStatus(
        `Saved data is invalid: ${loaded.error.message}. Existing storage was left untouched.`,
        true,
      );
    if (loaded.raw === null) saveState();
    // B-6: bank import settings from before 2.0.0 move into the ledger once, then leave
    // plaintext localStorage. Skipped while saving is blocked, so they wait for a good save.
    if (!demo && !persistenceBlocked)
      migrateLegacyProfiles(
        localStorage,
        commitState,
        () => JSON.parse(budgetStore().getItem(STORAGE_KEY)),
        (message) => setStatus(message, true),
      );
    if (native && !demo && !persistenceBlocked && !protectedLedger()) {
      // On a phone nothing is entered before it can be encrypted.
      (await phone()).welcome(protect);
      return;
    }
    if (helpHashes.includes(location.hash)) openChapter();
    else {
      if (!demo && !persistenceBlocked && !upgradeNote && Object.keys(state.months).length) {
        try {
          const prior = sessionStorage.getItem('ember-route');
          if (
            sessionStorage.getItem('ember-resume') === 'yes' &&
            [
              'budget',
              'transactions',
              'goals',
              'bills',
              'year',
              'accounts',
              'insights',
              'settings',
              'import',
              'close',
            ].includes(prior)
          ) {
            view = prior;
            history.replaceState({ emberView: view }, '', location.href);
          }
        } catch {
          /* Optional preference. */
        }
      }
      render();
    }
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
  lastCell = null;
  state = loaded.state;
  persistenceBlocked = loaded.persistenceBlocked;
  newerVersion = !!loaded.newer;
  if (loaded.needsUpgrade) {
    persistenceBlocked = true;
    setStatus('Reload Ember to finish updating your budgets.', true);
  } else if (loaded.error && !loaded.newer)
    setStatus(
      `Saved data is invalid: ${loaded.error.message}. Existing storage was left untouched.`,
      true,
    );
  else if (!loaded.newer) setStatus('Saved on this device');
  render();
});
start();
