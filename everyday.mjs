import { mountPayday } from './payday-ui.mjs';
import { mountWeekly } from './weekly.mjs';
import { demo, budgetStore, backupSent } from './workspace.mjs';
import { kindOf, dueToday, scheduledEntry, markCoveredBill } from './ledger.mjs';
import { getProfile } from './core.mjs';
import { starterFieldset, withStarter } from './templates.mjs';
import { STORAGE_KEY } from './state.mjs';
import { startPlan, spending, monthToday } from './plan.mjs';
import { billDay } from './features.mjs';
import { accountData } from './insights.mjs';
import { esc, money } from './format.mjs';
import { unseal } from './vault.mjs';
import { VERSION } from './version.mjs';
import {
  supported,
  deriveSessionKey,
  unlockBackups,
  hasKey,
  loadFolder,
  saveFolder,
  forgetFolder,
  permission,
  backupNow,
} from './backup-folder.mjs';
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
const RESTORE_LIMIT = 16000000;
const WEEK = 604800000;
let latestCtx = null;
let latestBlocked = false;
let lastSeenState = null;
let folderTimer = 0;
let folderRun = null;
let folderToken = 0;
let folderError = '';
let folderNote = '';
let pendingHandle = null;
let persistAsked = false;
// Entries recorded from the "Due today" card in this session, newest last, for "Recorded · Undo".
let recordedDue = [];
// After Record or Undo the page is rebuilt; this puts focus and the spoken result back.
let dueAfter = null;
function setup(ctx, root) {
  const { state: s, seed, commit, render } = ctx;
  root.innerHTML = `<section class="welcome10"><h1>Plan your first month</h1><p>Enter what you expect to earn. You can change every amount later.</p>
 <form id="start-plan">
 <div class="pair10"><label>Month<input name="month" type="month" required min="2000-01" max="2099-12" value="${esc(s.selectedMonth)}"></label>
 <label>Currency<select name="currency">${['CAD', 'USD', 'GBP', 'EUR'].map((c) => '<option ' + (s.currency === c ? 'selected' : '') + '>' + c + '</option>').join('')}</select></label></div>
 ${starterFieldset()}
 <label>Monthly income<input name="income" required inputmode="decimal" placeholder="3000" autocomplete="off"></label>
 <div class="pair10"><label>Rent or mortgage<input name="housing" inputmode="decimal" placeholder="Optional"></label><label>Groceries<input name="food" inputmode="decimal" placeholder="Optional"></label></div>
 <label>Savings goal for the month<input name="save" inputmode="decimal" placeholder="Optional"></label>
 <button class="button primary">Create my budget</button><span role="alert"></span></form>
 <div class="welcome-options"><a href="?demo=1">Try a sample month</a><button class="text-button" id="recover10">Restore a backup</button></div>
 <p class="fine10">Saved in this browser. Download a backup in Settings before changing devices.</p></section>`;
  $('#start-plan').onsubmit = async (e) => {
    e.preventDefault();
    let data;
    try {
      data = await withStarter(Object.fromEntries(new FormData(e.target)));
    } catch (error) {
      $('#start-plan [role=alert]').textContent = error.message;
      return;
    }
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
// PRD F8. "Due today: Hydro · $85.00 · Chequing [Record]". Nothing is recorded without the tap.
// Record saves the entry quick entry saves for a bill, with the same checks, then offers Undo.
function dueTodayCard(ctx, root, p) {
  const s = ctx.state;
  const due = dueToday(s, p);
  // An Undo is offered only while the entry is still there unchanged in an open month.
  const done = recordedDue.filter(
    (r) =>
      r.profileId === s.selectedProfile &&
      r.month === s.selectedMonth &&
      !p.closed &&
      p.transactions?.some((t) => JSON.stringify(t) === JSON.stringify(r.record)),
  );
  if (!due.length && !done.length) return;
  const cash = (n) => money(n, s.currency);
  const account = (id) => s.accounts?.find((a) => a.id === id)?.name;
  const section = document.createElement('section');
  section.className = 'today10';
  section.setAttribute('aria-labelledby', 'due-today-title');
  section.innerHTML = `<h2 id="due-today-title">Due today</h2><ul>${due
    .map(
      ({ rule, item }) =>
        `<li><span>${esc([item.name, cash(rule.amount), account(rule.accountId)].filter(Boolean).join(' · '))}</span><button class="button secondary" data-record-due="${esc(item.id)}" aria-label="${esc('Record ' + item.name + ', ' + cash(rule.amount))}">Record</button></li>`,
    )
    .join('')}${done
    .map(
      (r) =>
        `<li><span>${esc(r.name + ' · ' + cash(r.record.amount))}</span><span class="today-done">Recorded · <button class="text-button" data-undo-due="${esc(r.record.id)}" aria-label="${esc('Undo ' + r.name + ', ' + cash(r.record.amount))}">Undo</button></span></li>`,
    )
    .join('')}</ul><p class="today-status" role="status"></p>`;
  root.querySelector('.hero-summary')?.after(section);
  const say = (text, error = true) => {
    const status = section.querySelector('.today-status');
    status.dataset.error = String(error);
    status.textContent = text;
  };
  if (dueAfter) {
    const { focus, message } = dueAfter;
    dueAfter = null;
    (section.querySelector(focus) ?? section.querySelector('button'))?.focus();
    // Set after the card is in the page, so the status region announces it.
    setTimeout(() => say(message, false), 50);
  }
  const { selectedMonth: month, selectedProfile: profileId } = s;
  for (const button of section.querySelectorAll('[data-record-due]'))
    button.onclick = () => {
      button.disabled = true;
      const itemId = button.dataset.recordDue;
      let saved = null;
      const ok = ctx.commit((latest) => {
        if (latest.selectedMonth !== month || latest.selectedProfile !== profileId)
          throw Error('Budget changed. Reload Ember and try again.');
        const profile = getProfile(latest, ctx.seed, month, profileId);
        const entry = dueToday(latest, profile).find((d) => d.item.id === itemId);
        if (!entry) throw Error('This bill is no longer due today.');
        saved = { record: scheduledEntry(entry), name: entry.item.name };
        profile.transactions = [...(profile.transactions ?? []), saved.record];
        markCoveredBill(profile, itemId);
      }, 'Record scheduled bill');
      if (!ok || !saved) {
        button.disabled = false;
        say('Not recorded. Check the save status and try again.');
        return;
      }
      recordedDue.push({ profileId, month, ...saved });
      dueAfter = {
        focus: `[data-undo-due="${CSS.escape(saved.record.id)}"]`,
        message: 'Recorded ' + saved.name + '.',
      };
      ctx.render();
    };
  for (const button of section.querySelectorAll('[data-undo-due]'))
    button.onclick = () => {
      const id = button.dataset.undoDue;
      const target = recordedDue.find((r) => r.record.id === id);
      const ok = ctx.commit((latest) => {
        const profile = latest.months[`${month}|${profileId}`];
        const current = profile?.transactions?.find((t) => t.id === id);
        if (!current || JSON.stringify(current) !== JSON.stringify(target.record))
          throw Error('Entry changed. It was left untouched.');
        profile.transactions = profile.transactions.filter((t) => t.id !== id);
      }, 'Undo scheduled bill');
      if (!ok) {
        say('Not undone. The entry changed or could not be saved.');
        return;
      }
      recordedDue = recordedDue.filter((r) => r.record.id !== id);
      dueAfter = {
        focus: `[data-record-due="${CSS.escape(target.record.itemId)}"]`,
        message: 'Undone. ' + target.name + ' was not recorded.',
      };
      ctx.render();
    };
}
function dashboard(ctx, root) {
  const { state: s, getComputed } = ctx,
    { profile: p, result: r } = getComputed();
  const cash = (n) => money(n, s.currency),
    a = spending(r);
  const rows = r.groups
    .filter((g) => ['living', 'business', 'bills'].includes(kindOf(g)))
    .flatMap((g) => g.items)
    .filter((i) => i.actual != null || i.planned != null);
  const due = r.groups
    .filter((g) => kindOf(g) !== 'income')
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
  dueTodayCard(ctx, root, p);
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

// Storage persistence: ask once per page load, after the first budget exists.
function askPersist() {
  if (persistAsked || !navigator.storage?.persist) return;
  persistAsked = true;
  navigator.storage
    .persist()
    .then((granted) => set('persisted', granted ? 'yes' : 'no'))
    .catch(() => {});
}
function storageText(granted) {
  if (granted === true)
    return "Storage: protected. The browser won't clear this budget to free space.";
  if (granted === false)
    return 'Storage: not protected. The browser may clear this budget when space runs low, so keep a backup outside this browser.';
  return "Storage: this browser doesn't say whether it protects this budget. Keep a backup outside this browser.";
}
async function drawPersist() {
  const line = $('#persist10');
  if (!line) return;
  let granted = null;
  try {
    if (navigator.storage?.persisted) granted = await navigator.storage.persisted();
  } catch {
    granted = null;
  }
  if (granted === null) {
    const stored = pref('persisted');
    granted = stored === 'yes' ? true : stored === 'no' ? false : null;
  }
  line.textContent = storageText(granted);
}

// Home: at most one backup line, always class backup-line10.
function clearHomeLines(root) {
  root.querySelectorAll('.backup-line10').forEach((node) => node.remove());
}
function homeLine(root, text) {
  clearHomeLines(root);
  const b = document.createElement('button');
  b.className = 'demo10 backup-line10';
  b.textContent = text;
  b.onclick = () => window.emberNavigate('settings');
  root.prepend(b);
}
async function homeFolderLine(root) {
  if (demo || !supported()) return;
  let record;
  let granted;
  try {
    record = await loadFolder();
    if (!record) return;
    granted = await permission(record.handle);
  } catch {
    return;
  }
  if (!root.isConnected) return;
  const never = historyLabel() ? '' : ' · Last backup: never';
  if (granted !== 'granted') homeLine(root, 'Backups paused · Allow access in Settings' + never);
  else if (!hasKey()) homeLine(root, 'Backups paused · Enter passphrase in Settings' + never);
}

// Folder backups: one run at a time, never throws out.
const lastLine = (last) =>
  last
    ? `Last backup: ${last.name} · ${new Date(last.time).toLocaleString()}`
    : 'No backup written yet.';
const setAlert = (panel, message) => {
  const alert = panel?.querySelector('.folder-alert10');
  if (alert) alert.textContent = message || '';
};
function runFolderBackup() {
  if (demo || !supported()) return Promise.resolve();
  if (folderRun) return folderRun;
  const run = (async () => {
    let raw;
    try {
      raw = budgetStore().getItem(STORAGE_KEY);
    } catch {
      return;
    }
    try {
      const result = await backupNow({ raw, blocked: latestBlocked });
      if (folderError) {
        folderError = '';
        setAlert($('#folder10'), '');
      }
      if (result?.pruneError) {
        folderError = `Backup written. Older backups were not removed: ${result.pruneError}`;
        setAlert($('#folder10'), folderError);
      }
      folderNote =
        result?.skipped === 'unchanged'
          ? 'No changes since the last backup.'
          : result?.skipped === 'blocked'
            ? 'Not backed up: the saved budget could not be read. Restore a backup first.'
            : '';
      const note = $('#folder-note');
      if (note) note.textContent = folderNote;
      if (result?.name) {
        backupSent('Folder backup ' + result.name);
        const last = $('#folder-last');
        if (last) last.textContent = lastLine(result);
      }
    } catch (error) {
      folderError = error?.message || 'Ember could not write the folder backup.';
      setAlert($('#folder10'), folderError);
    }
  })();
  folderRun = run.finally(() => {
    folderRun = null;
  });
  return folderRun;
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') runFolderBackup();
});
// A new passphrase is typed twice. A returning one must open the last backup,
// so a typo can never quietly start a run of files nobody can open.
const passphraseForm = (label, fresh) => `<form id="folder-form" class="folder-form10" novalidate>
 <label>Backup passphrase<input type="password" id="folder-pass" minlength="12" autocomplete="${fresh ? 'new-password' : 'current-password'}"></label>
 ${fresh ? '<label>Type it again<input type="password" id="folder-pass2" autocomplete="new-password"></label>' : ''}
 <p>If you lose it, these backups can't be opened.</p>
 <div class="folder-actions10"><button class="button primary" type="submit">${label}</button></div>
 </form>`;
// C-9: what the no-folder text promises follows the weekly reminder setting above it.
const remindLine = () =>
  pref('remind') !== 'no'
    ? 'Ember will remind you weekly.'
    : 'The weekly reminder is off, so download a backup yourself.';
async function drawFolder(panel) {
  const token = (folderToken += 1);
  const live = () => panel.isConnected && token === folderToken;
  const sup = supported();
  let handle = null;
  let record = null;
  let granted = 'granted';
  let failed = false;
  if (sup) {
    try {
      record = pendingHandle ? null : await loadFolder();
      handle = pendingHandle ?? record?.handle ?? null;
      if (handle && !pendingHandle) granted = await permission(handle);
    } catch {
      failed = true;
    }
    if (!live()) return;
  }
  let body;
  if (!sup)
    body = `<p>This browser can't save to a folder automatically. <span id="folder-remind-line">${remindLine()}</span></p>
 <div class="folder-actions10"><button class="button primary" id="folder-download" type="button">Download backup</button></div>`;
  else if (failed)
    body = '<p>Ember could not read the backup folder. Reload this page and try again.</p>';
  else if (!handle)
    body = `<p>Pick a folder, for example in OneDrive, Dropbox or iCloud Drive. After a session with changes, Ember writes one encrypted file a day there and keeps the newest 30.</p>
 <div class="folder-actions10"><button class="button primary" id="folder-choose" type="button">Choose folder</button></div>`;
  else if (pendingHandle) body = passphraseForm('Start backups', true);
  else if (granted !== 'granted')
    body = `<p>Ember needs your permission again to write to the backup folder.</p>
 <div class="folder-actions10"><button class="button primary" id="folder-allow" type="button">Allow backups again</button></div>`;
  else if (!hasKey())
    body = passphraseForm(record?.last ? 'Resume backups' : 'Start backups', !record?.last);
  else
    body = `<p id="folder-last" role="status">${esc(lastLine(record?.last))}</p><p id="folder-note" class="folder-note10" role="status">${esc(folderNote)}</p>
 <div class="folder-actions10"><button class="button secondary" id="folder-now" type="button">Back up now</button><button class="text-button" id="folder-stop" type="button">Stop folder backups</button></div>`;
  // Restoring needs only a file input, so it is offered in every browser.
  const restore = `<div class="folder-restore10"><h3>Restore from a folder backup</h3>
 <label class="file-label">Choose a .ledger file<input type="file" id="folder-restore" accept=".ledger"></label>
 <form id="folder-restore-form" class="folder-form10" novalidate hidden><p id="folder-restore-name"></p>
 <label>Passphrase for that backup<input type="password" id="folder-restore-pass" autocomplete="current-password"></label>
 <div class="folder-actions10"><button class="button secondary" type="submit">Open backup</button></div></form></div>`;
  panel.innerHTML = `<h2>Save encrypted backups to a folder</h2>${body}${restore}<p class="folder-alert10" role="alert"></p>`;
  setAlert(panel, folderError);

  // Every action runs once; on failure the panel redraws and shows the message.
  const run = async (fn) => {
    try {
      await fn();
    } catch (error) {
      await drawFolder(panel);
      setAlert(panel, error?.message || 'Ember could not finish that step.');
    }
  };
  panel
    .querySelector('#folder-download')
    ?.addEventListener('click', () => $('#backup-json')?.click());
  panel.querySelector('#folder-choose')?.addEventListener('click', () =>
    run(async () => {
      try {
        pendingHandle = await window.showDirectoryPicker({ id: 'ember-backup', mode: 'readwrite' });
      } catch (error) {
        if (error?.name === 'AbortError') return;
        throw error;
      }
      await drawFolder(panel);
    }),
  );
  panel.querySelector('#folder-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const input = panel.querySelector('#folder-pass');
    const again = panel.querySelector('#folder-pass2');
    const button = panel.querySelector('#folder-form button');
    setAlert(panel, '');
    button.disabled = true;
    try {
      if (input.value.length < 12) throw Error('Use at least 12 characters.');
      if (again && again.value !== input.value) throw Error("The two passphrases don't match.");
      if (!again && record?.last?.text) {
        try {
          await unseal(record.last.text, input.value);
        } catch {
          throw Error(
            "That passphrase doesn't open your last backup. Use the one you chose for this folder.",
          );
        }
      }
      unlockBackups(await deriveSessionKey(input.value));
    } catch (error) {
      button.disabled = false;
      setAlert(panel, error?.message || 'Ember could not use that passphrase.');
      return;
    }
    input.value = '';
    if (again) again.value = '';
    await run(async () => {
      if (pendingHandle) {
        await saveFolder({ handle: pendingHandle, last: null });
        pendingHandle = null;
      }
      await runFolderBackup();
      await drawFolder(panel);
    });
  });
  panel.querySelector('#folder-allow')?.addEventListener('click', () =>
    run(async () => {
      const state = await permission(handle, true);
      if (state === 'granted') await runFolderBackup();
      await drawFolder(panel);
    }),
  );
  panel.querySelector('#folder-now')?.addEventListener('click', (event) => {
    const button = event.currentTarget;
    run(async () => {
      button.disabled = true;
      button.textContent = 'Backing up…';
      await runFolderBackup();
      await drawFolder(panel);
    });
  });
  panel.querySelector('#folder-stop')?.addEventListener('click', () =>
    run(async () => {
      if (
        !window.confirm(
          'Stop folder backups on this device? Files already in the folder stay there.',
        )
      )
        return;
      await forgetFolder();
      await drawFolder(panel);
    }),
  );
  // Restore: choose the file, then its passphrase, then the normal restore preview.
  let restoreFile = null;
  const restoreForm = panel.querySelector('#folder-restore-form');
  panel.querySelector('#folder-restore')?.addEventListener('change', (event) => {
    const input = event.target;
    const file = input.files?.[0];
    input.value = '';
    setAlert(panel, '');
    if (!file) return;
    if (file.size > RESTORE_LIMIT) {
      setAlert(panel, 'That file is too large to be a budget backup.');
      return;
    }
    restoreFile = file;
    restoreForm.hidden = false;
    panel.querySelector('#folder-restore-name').textContent = file.name;
    panel.querySelector('#folder-restore-pass').focus();
  });
  restoreForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const field = panel.querySelector('#folder-restore-pass');
    const button = restoreForm.querySelector('button');
    setAlert(panel, '');
    if (!restoreFile) return;
    if (!field.value) {
      setAlert(panel, 'Enter the passphrase for that backup.');
      return;
    }
    button.disabled = true;
    button.textContent = 'Opening…';
    try {
      const raw = await unseal(await restoreFile.text(), field.value);
      field.value = '';
      await latestCtx.restore(raw);
    } catch (error) {
      if (!panel.isConnected) return;
      setAlert(panel, error?.message || 'Ember could not open that backup.');
    } finally {
      button.disabled = false;
      button.textContent = 'Open backup';
    }
  });
}
function settings(root) {
  const panel = document.createElement('section');
  panel.className = 'panel prefs10';
  panel.innerHTML = `<label>Appearance <select id="theme10"><option value="system">Device setting</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
 <label><input type="checkbox" id="remind10"> Remind me weekly to back up when I open Ember</label>
 <p id="export-date" role="status"></p>
 <p id="persist10" role="status"></p>
 <details><summary>Move to another device or web address</summary><ol><li>On the old device, download a full JSON backup or save an encrypted copy below. Check that the file exists.</li><li>Open the new app. Back up anything already there first.</li><li>Choose Restore from JSON or Load encrypted copy. Review the totals before replacing all budgets.</li><li>Compare the month and balances on both devices before deleting anything. Later changes stay separate.</li></ol><p>Ember keeps one device's budget. Folder backups and restore are how you move it to a new device.</p></details>`;
  root.querySelector('.page-heading').after(panel);
  const folder = document.createElement('section');
  folder.className = 'panel folder10';
  folder.id = 'folder10';
  panel.after(folder);
  $('#theme10').value = pref('theme') || 'system';
  $('#theme10').onchange = (e) => {
    set('theme', e.target.value);
    theme();
  };
  $('#remind10').checked = pref('remind') !== 'no';
  $('#remind10').onchange = (e) => {
    set('remind', e.target.checked ? 'yes' : 'no');
    const line = $('#folder-remind-line');
    if (line) line.textContent = remindLine();
  };
  updateBackup();
  drawPersist();
  drawFolder(folder);
  root.insertAdjacentHTML('beforeend', `<p class="fine10 version10">Ember ${esc(VERSION)}</p>`);
}
window.addEventListener('ember-ready', ({ detail: ctx }) => {
  latestCtx = ctx;
  latestBlocked = Boolean(ctx.blocked);
  if (ctx.state !== lastSeenState) {
    lastSeenState = ctx.state;
    window.clearTimeout(folderTimer);
    folderTimer = window.setTimeout(runFolderBackup, 15000);
  }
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
    // Recovery and incompatible-version panels also emit an overview event.
    if (!root.querySelector('.hero-summary')) return;
    dashboard(ctx, root);
    mountWeekly(root, ctx);
    mountPayday(root, ctx);
    if (!demo) {
      askPersist();
      clearHomeLines(root);
      const stamp = historyLabel();
      if (!stamp) homeLine(root, 'Last backup: never · Open Settings');
      else if (pref('remind') !== 'no' && Date.now() - stamp.time >= WEEK)
        homeLine(root, 'Time for a backup · Open Settings');
      homeFolderLine(root);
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
