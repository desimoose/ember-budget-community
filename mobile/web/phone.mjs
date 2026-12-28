// Screens and behaviour that exist only inside the phone app. scripts/build-mobile.mjs adds this
// file to the phone build. The website and the Windows app never load it.
import {
  callNative,
  copyFailed,
  lastSaveChecked,
  saveFile,
  saveSeq,
  setSaveSeq,
  writeCopy,
} from './platform.mjs';
import { decideCopy, parseVault, current, sessionKey } from './secure-store.mjs';
import { identity } from './lockbox.mjs';
import { lock } from './lock-ui.mjs';
import { STORAGE_KEY } from './state.mjs';
import { seal, unseal } from './vault.mjs';
import { budgetStore, backupSent, demo } from './workspace.mjs';
import { esc } from './format.mjs';

const $ = (q, root = document) => root.querySelector(q);
const LIMIT = 16000000;
const day = (time) =>
  new Date(time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const encode = (bytes) => btoa(String.fromCharCode(...bytes));
const decode = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

document.documentElement.classList.add('native');

/* Safety copy ------------------------------------------------------------------------------- */

function choose(title, text, first, second) {
  return new Promise((resolve) => {
    const el = document.createElement('dialog');
    el.className = 'ledger-lock phone-choice';
    el.setAttribute('aria-labelledby', 'choice-title');
    el.innerHTML = `<form><h2 id="choice-title">${title}</h2><p>${text}</p><button class="button primary" type="button">${first}</button><button class="button secondary" type="button">${second}</button></form>`;
    el.oncancel = (event) => event.preventDefault();
    const [a, b] = el.querySelectorAll('button');
    const answer = (value) => () => {
      el.remove();
      resolve(value);
    };
    a.onclick = answer(true);
    b.onclick = answer(false);
    document.body.append(el);
    el.showModal();
  });
}
const clearHistory = () =>
  new Promise((resolve) => {
    const request = indexedDB.deleteDatabase('ember-recovery');
    request.onsuccess = request.onerror = request.onblocked = () => resolve();
  });

export async function checkCopy() {
  for (;;) {
    let copy;
    try {
      copy = await callNative('readCopy');
    } catch {
      copy = { unreadable: true };
    }
    const raw = current();
    const action = decideCopy(raw, saveSeq(), copy);
    if (action === 'none') return;
    if (action === 'refresh') return void (await writeCopy(saveSeq(), raw));
    if (action === 'renumber') return setSaveSeq(copy.seq);
    if (action === 'catchup') {
      // Still set aside as well: Ember was closed halfway through opening it. Finish that now, or
      // history sealed with the other budget's key would block a later passphrase change.
      const { items = [] } = await callNative('listArchives').catch(() => ({}));
      const half = items.find((entry) => entry.raw === copy.raw);
      if (half) {
        await clearHistory();
        await forgetBiometric();
      }
      adopt(copy);
      if (half) await callNative('removeArchive', { id: half.id }).catch(() => {});
      return;
    }
    if (action === 'unreadable') {
      const again = await choose(
        'Ember can’t open your saved budget',
        'It may be busy or damaged. Nothing has been changed. Restarting the phone can help.',
        'Try again',
        'Start fresh',
      );
      if (again) continue;
      // The unopened file is kept, never written over.
      if (raw) await callNative('archive', { raw, damaged: true });
      await callNative('removeCopy', { keep: true });
      await clearHistory();
      localStorage.removeItem(STORAGE_KEY);
      return;
    }
    const when = day(copy.savedAt);
    const differs = action === 'differs';
    const useCopy = differs
      ? await choose(
          'Two versions of your budget',
          `This phone’s main save and its safety copy from ${when} don’t match. The one you don’t choose is set aside in Settings.`,
          'Use the safety copy',
          'Keep the main save',
        )
      : await choose(
          'Ember found your saved budget',
          `This phone’s main save is ${action}. Ember kept an encrypted copy from ${when}. You’ll need its passphrase.`,
          'Restore my budget',
          'Start fresh',
        );
    if (useCopy) {
      if (differs) await callNative('archive', { raw });
      else if (raw) await callNative('archive', { raw, damaged: true });
      const before = parseVault(raw);
      if (before && identity(before) !== identity(parseVault(copy.raw))) await clearHistory();
      return adopt(copy);
    }
    await callNative('archive', { raw: copy.raw });
    if (differs) {
      setSaveSeq(copy.seq + 1);
      return void (await writeCopy(copy.seq + 1, raw));
    }
    if (raw) await callNative('archive', { raw, damaged: true });
    await forgetLedger(copy.seq);
    return;
  }
}
function adopt(copy) {
  localStorage.setItem(STORAGE_KEY, copy.raw);
  setSaveSeq(copy.seq);
}
// Call only after the ledger has been archived. History sealed with its key would stop a new
// passphrase from being set up, so it goes too.
async function forgetLedger(seq = saveSeq()) {
  await clearHistory();
  localStorage.removeItem(STORAGE_KEY);
  setSaveSeq(seq);
  await callNative('removeCopy');
  await forgetBiometric();
}
// Budgets set aside on this phone, newest first, without repeats or the one in use.
async function archived() {
  const { items = [] } = await callNative('listArchives').catch(() => ({}));
  const seen = new Set([current()]);
  return items.filter(({ raw }) => parseVault(raw)?.data && !seen.has(raw) && seen.add(raw));
}
async function swapArchive(entry) {
  if (
    !(await choose(
      'Open the budget you set aside?',
      `It was set aside on ${day(entry.time)} and needs the passphrase it had then. The budget you have now takes its place. Earlier recovery copies on this phone are cleared.`,
      'Open it',
      'Cancel',
    ))
  )
    return;
  const raw = current();
  const seq = saveSeq() + 1;
  const failed = () =>
    alert('Not opened. Free some storage on this phone and try again. Both budgets are safe.');
  try {
    if (raw) await callNative('archive', { raw });
  } catch {
    return failed();
  }
  // The set-aside copy is removed only after its new safety copy has been read back.
  if (!(await writeCopy(seq, entry.raw))) {
    // The number moves first, so no later save can end up behind this one.
    setSaveSeq(seq + 1);
    if (raw) await writeCopy(seq + 1, raw);
    return failed();
  }
  setSaveSeq(seq);
  localStorage.setItem(STORAGE_KEY, entry.raw);
  await clearHistory();
  await forgetBiometric();
  await callNative('removeArchive', { id: entry.id });
  location.reload();
}

/* A way out of a budget that cannot be opened. It is set aside, never deleted. */
export function addWayOut(el) {
  if (!el.isConnected || $('#phone-over', el)) return;
  const button = document.createElement('button');
  button.id = 'phone-over';
  button.type = 'button';
  button.className = 'text-button';
  button.textContent = 'Start over or restore a backup';
  button.onclick = async () => {
    if (
      !(await choose(
        'Set this budget aside?',
        'Ember will start empty so you can restore a backup file. This budget stays encrypted on the phone, and Settings can open it again with its passphrase or safety pass.',
        'Set it aside',
        'Cancel',
      ))
    )
      return;
    try {
      await callNative('archive', { raw: current() });
    } catch {
      alert('Nothing was changed. Free some storage on this phone and try again.');
      return;
    }
    await forgetLedger();
    location.reload();
  };
  $('form', el)?.append(button);
}

/* First screen ------------------------------------------------------------------------------ */

const BRING = 'ember-bring-backup';
export function welcome(protect) {
  $('#app').innerHTML = `<main class="phone-welcome">
 <span class="ember-mark" aria-hidden="true"></span>
 <h1>Your budget stays on this phone</h1>
 <p>Ember has no account and sends nothing out. Everything you enter is encrypted with a passphrase only you know.</p>
 <button class="button primary" id="phone-protect">Choose a passphrase</button>
 <a class="button secondary" href="?demo=1">Try a sample month</a>
 <button class="text-button" id="phone-bring">Restore a backup</button>
 <p class="phone-note">You’ll choose a passphrase for this phone first.</p></main>`;
  const begin = (bring) => () => {
    // Kept through the lock that follows setup, so restoring opens by itself afterwards.
    sessionStorage.setItem(BRING, bring ? 'yes' : 'no');
    protect();
  };
  $('#phone-protect').onclick = begin(false);
  $('#phone-bring').onclick = begin(true);
}

/* Fingerprint and face unlock ---------------------------------------------------------------- */

const biometric = () => callNative('biometricStatus').catch(() => ({ available: false }));
export const forgetBiometric = () => callNative('biometricRemove').catch(() => {});

export async function dressUnlock(el, record, enter) {
  addWayOut(el);
  const [older] = await archived();
  if (older && el.isConnected && !$('#phone-other', el)) {
    const other = document.createElement('button');
    other.id = 'phone-other';
    other.type = 'button';
    other.className = 'text-button';
    other.textContent = 'Open the budget you set aside';
    other.onclick = () => swapArchive(older);
    $('form', el)?.append(other);
  }
  const state = await biometric();
  if (!state.available || !state.enrolled || !el.isConnected || !record) return;
  if (state.identity !== identity(record)) return forgetBiometric();
  const panel = $('form', el);
  const message = $('[role=alert]', el);
  if (!panel || $('#phone-biometric', el)) return;
  const button = document.createElement('button');
  button.id = 'phone-biometric';
  button.type = 'button';
  button.className = 'button primary';
  button.textContent = state.label;
  $('[type=submit]', panel).classList.replace('primary', 'secondary');
  panel.querySelector('h2').after(button);
  const open = async () => {
    if (button.disabled) return;
    button.disabled = true;
    message.textContent = '';
    try {
      const { secret } = await callNative('biometricUnlock', { title: 'Unlock Ember' });
      await enter(decode(secret));
    } catch (error) {
      if (error?.code === 'changed') {
        button.remove();
        message.textContent =
          'The fingerprints or face on this phone changed. Use your passphrase, then turn this on again in Settings.';
      } else if (error?.code !== 'cancelled')
        message.textContent = error?.message || 'Use your passphrase.';
    } finally {
      button.disabled = false;
    }
  };
  button.onclick = open;
  $('input', panel)?.blur();
  if (document.visibilityState === 'visible') open();
}
async function biometricRow(bar) {
  const state = await biometric();
  $('#phone-bio-wait')?.remove();
  if (!state.available || !bar.isConnected || $('#phone-bio-toggle')) return;
  const session = sessionKey();
  session?.key.fill(0);
  const on = state.enrolled && state.identity === session?.id;
  const button = document.createElement('button');
  button.id = 'phone-bio-toggle';
  button.className = 'button secondary';
  button.textContent = on ? 'Turn off ' + state.name + ' unlock' : 'Unlock with ' + state.name;
  button.onclick = async () => {
    button.disabled = true;
    try {
      if (on) await callNative('biometricRemove');
      else {
        const { id, key } = sessionKey();
        try {
          await callNative('biometricEnroll', {
            secret: encode(key),
            identity: id,
            title: 'Turn on ' + state.name + ' unlock',
          });
        } finally {
          key.fill(0);
        }
      }
      button.remove();
      await biometricRow(bar);
    } catch (error) {
      if (error?.code !== 'cancelled')
        bar.querySelector('span').textContent =
          error?.message || 'Could not change this. Your passphrase still works.';
    } finally {
      button.disabled = false;
    }
  };
  bar.querySelector('#lock-now')?.after(button);
}

/* Backup and restore ------------------------------------------------------------------------- */

function backupPanel(ctx, root) {
  const panel = document.createElement('section');
  panel.className = 'panel phone-backup';
  let last = null;
  try {
    last = JSON.parse(localStorage.getItem('ember-exported'));
  } catch {
    /* No record. */
  }
  panel.innerHTML = `<h2>Encrypted backup</h2>
 <details><summary><b>Save a backup</b><small>Last backup: ${last?.time ? esc(day(last.time)) : 'never'}</small></summary>
 <form id="phone-save" novalidate>
 <p>One file with every budget and month. Save it to Google Drive, iCloud Drive or any folder your phone can reach. It opens in Ember on Windows, the web and other phones.</p>
 <label>Backup passphrase<input type="password" name="secret" autocomplete="new-password" autocapitalize="none" spellcheck="false" placeholder="12 or more characters"></label>
 <label>Type it again<input type="password" name="again" autocomplete="new-password" autocapitalize="none" spellcheck="false"></label>
 <button class="button primary" type="submit">Save backup file</button><p role="status"></p></form></details>
 <form id="phone-restore" novalidate><h3>Restore from a backup</h3>
 <label class="file-label"><span>Choose a backup file</span><input type="file" id="phone-file"></label>
 <label id="phone-open" hidden>Passphrase for this file<input type="password" name="secret" autocomplete="off" autocapitalize="none" spellcheck="false"></label>
 <button class="button secondary" type="submit" hidden>Open backup</button><p role="status"></p></form>`;
  root.querySelector('.security-bar')?.after(panel) ??
    root.querySelector('.page-heading').after(panel);
  const pending = (button, label) => {
    const before = button.textContent;
    button.disabled = true;
    button.textContent = label;
    return () => {
      button.disabled = false;
      button.textContent = before;
    };
  };
  const tell = (form, text, error = false) => {
    const line = $('[role=status]', form);
    line.textContent = text;
    line.classList.toggle('error-text', error);
  };
  const save = $('#phone-save', panel);
  save.onsubmit = async (event) => {
    event.preventDefault();
    const { secret, again } = save.elements;
    if (secret.value.trim().length < 12) return tell(save, 'Use at least 12 characters.', true);
    if (secret.value !== again.value) return tell(save, 'The two passphrases don’t match.', true);
    const done = pending($('[type=submit]', save), 'Encrypting…');
    try {
      const raw = budgetStore().getItem(STORAGE_KEY);
      const text = await seal(raw, secret.value);
      if ((await unseal(text, secret.value)) !== raw)
        throw Error('The backup did not pass its check. Try again.');
      const now = new Date();
      const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
        .map((n) => String(n).padStart(2, '0'))
        .join('-');
      if (await saveFile(`Ember-${date}.ember`, text)) {
        save.reset();
        backupSent('Backup file saved');
        $('small', panel).textContent = 'Last backup: ' + day(Date.now());
        tell(
          save,
          (lastSaveChecked
            ? 'Backup saved and checked.'
            : 'Backup saved. Open that folder once to see it’s there.') +
            ' Keep its passphrase: Ember can’t reset it.',
        );
      } else tell(save, 'Backup not saved.', true);
    } catch (error) {
      tell(save, 'Backup not saved. ' + (error?.message || ''), true);
    } finally {
      done();
    }
  };
  const restore = $('#phone-restore', panel);
  const button = $('[type=submit]', restore);
  let file = null;
  $('#phone-file', panel).onchange = (event) => {
    file = event.target.files?.[0] ?? null;
    if (!file) return;
    $('.file-label span', restore).textContent = file.name;
    $('#phone-open', restore).hidden = button.hidden = false;
    tell(restore, '');
    restore.elements.secret.focus();
  };
  restore.onsubmit = async (event) => {
    event.preventDefault();
    if (!file) return;
    const field = restore.elements.secret;
    if (!field.value) return tell(restore, 'Enter the passphrase for this file.', true);
    if (file.size > LIMIT)
      return tell(restore, 'That file is too large to be an Ember backup.', true);
    const done = pending(button, 'Opening…');
    try {
      const raw = await unseal(await file.text(), field.value);
      field.value = '';
      await ctx.restore(raw);
    } catch (error) {
      tell(
        restore,
        (error?.message || 'Could not open that file.') + ' Your current budget is unchanged.',
        true,
      );
    } finally {
      done();
    }
  };
}
async function archiveRow(root) {
  const entries = await archived();
  if (!entries.length || !root.isConnected) return;
  const panel = document.createElement('section');
  panel.className = 'panel phone-archive';
  panel.innerHTML =
    '<h2>Set aside on this phone</h2><p>Encrypted budgets you replaced. Each needs the passphrase it had then.</p>';
  for (const entry of entries) {
    const button = document.createElement('button');
    button.className = 'button secondary';
    button.textContent = 'Open the one from ' + day(entry.time);
    button.onclick = () => swapArchive(entry);
    panel.append(button);
  }
  $('.phone-backup', root)?.after(panel);
}
// The browser's own file control, replaced by a button that takes the chosen file's name.
function fileButtons(root) {
  for (const input of root.querySelectorAll('input[type=file]:not(#phone-file)')) {
    if (input.closest('.phone-pick')) continue;
    const box = document.createElement('span');
    const label = document.createElement('span');
    box.className = 'phone-pick';
    label.textContent =
      input.id === 'restore-file'
        ? 'Choose a JSON file'
        : input.multiple
          ? 'Choose CSV or ZIP files'
          : 'Choose a CSV file';
    input.before(box);
    box.append(label, input);
    input.addEventListener(
      'change',
      () => {
        const names = [...input.files].map((file) => file.name).join(', ');
        if (names) label.textContent = names;
      },
      true,
    );
  }
}
// Reconcile lists dates the way a spreadsheet does. Activity already says "Dec 2".
function shortDates(root) {
  if (root.dataset.screen !== 'close') return;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const node = walk.currentNode;
    if (/\d{4}-\d\d-\d\d/.test(node.data))
      node.data = node.data
        .replace(/\d{4}-\d\d-\d\d/g, (d) =>
          new Date(d + 'T12:00').toLocaleDateString('en', { month: 'short', day: 'numeric' }),
        )
        .replace(/-(?=[A-Z]*[$€£]|[A-Z]{2,3}\$)/g, '\u2212');
  }
}
// Shared screens carry a few words that only make sense in a browser or a spreadsheet.
function plainWords(root) {
  const banner = $('.demo10:not(.backup-line10) span', root);
  if (banner) banner.textContent = 'Sample month. Changes aren’t kept.';
  const worth = $('.accounts-screen .muted', root);
  if (worth) worth.textContent = 'What you own minus what you owe.';
  const heading = $('#import-heading', root);
  const month = heading?.textContent.match(/\d{4}-\d\d/)?.[0];
  if (month)
    heading.textContent =
      'Import for ' +
      new Date(month + '-15T12:00').toLocaleDateString('en', { month: 'long', year: 'numeric' });
}
// A missing safety copy is said where every screen shows it, not only in Settings.
function copyWarning() {
  const status = $('#save-status');
  if (!copyFailed || !status) return;
  status.textContent =
    'Saved, but the extra safety copy was not. Free some storage and save a backup.';
  status.classList.add('error-text');
}
window.addEventListener('ember-copy', copyWarning);

// Same 24 unit outline set as the bottom navigation, in place of text symbols.
const ICONS = {
  year: 'M4 5h16v15H4zM4 10h16M9.5 10v10M14.5 10v10M8 3v4M16 3v4',
  accounts: 'M3 7h18v12H3zM3 11h18M16 15h2',
  insights: 'M4 4v16h16M8 15l4-5 3 3 5-7',
  import: 'M12 4v11M7.5 10.5L12 15l4.5-4.5M4 20h16',
  close: 'M4 12.5l5 5L20 6.5',
  settings: 'M4 7h9M17 7h3M15 5v4M4 17h3M11 17h9M9 15v4',
  help: 'M9 9a3 3 0 1 1 4.2 2.7c-.8.4-1.2 1-1.2 1.8v.5M12 17.5v.01M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18z',
};
window.addEventListener('ember-ready', ({ detail: ctx }) => {
  const root = $('.content');
  if (!root) return;
  if (ctx.view === 'settings' && !demo) {
    backupPanel(ctx, root);
    archiveRow(root);
    $('.prefs10 details', root)?.remove();
    const privacy = document.createElement('section');
    privacy.className = 'panel phone-privacy';
    privacy.innerHTML = `<h2>Privacy</h2><p>Ember collects nothing. It has no account, ads or analytics, and it makes no internet connections.</p><p>Your budgets are encrypted on this phone with your passphrase. They leave it only when you save or share a file yourself. An encrypted backup stays private wherever you put it. JSON and CSV files can be read by anyone who has them.</p><p>To remove everything, uninstall Ember and delete any files you saved.</p>`;
    $('.version10', root)?.before(privacy);
  }
  for (const [view, path] of Object.entries(ICONS)) {
    const spot = $(`.more-destinations [data-view=${view}] span`);
    if (spot)
      spot.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
  }
  const again = $('#resume14')?.nextSibling;
  if (again) again.textContent = ' Return to my last screen after unlocking';
  const more = $('.tools14 .mobile-more-trigger');
  if (more && !demo) {
    const button = document.createElement('button');
    button.type = 'button';
    button.id = 'phone-lock';
    button.textContent = 'Lock';
    button.onclick = () => lock(true);
    more.before(button);
  }
  // The lock controls are added right after this event.
  queueMicrotask(() => {
    plainWords(root);
    fileButtons(root);
    shortDates(root);
    if (ctx.view === 'overview' && !demo && sessionStorage.getItem(BRING) === 'yes') {
      sessionStorage.removeItem(BRING);
      window.emberNavigate('settings');
      $('#phone-restore')?.scrollIntoView({ block: 'center' });
      return;
    }
    const bar = $('.security-bar', root);
    if (bar)
      bar.querySelector('span').textContent =
        'Encrypted on this phone. Locks after 5 minutes unused and whenever Ember closes.';
    if (bar && ctx.view === 'settings') biometricRow(bar);
    copyWarning();
  });
});

/* Quick entry -------------------------------------------------------------------------------- */

const ENTRY = {
  expense: 'M5 12h14',
  income: 'M12 5v14M5 12h14',
  transfer: 'M4 9h15l-4-4M20 15H5l4 4',
  bill: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  saving: 'M4 17l6-6 4 4 6-8M15 7h5v5',
};
const drawing = (path) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
new MutationObserver(() => {
  const sheet = $('.quick-sheet');
  if (!sheet || $('.quick-type svg', sheet)) return;
  for (const [mode, path] of Object.entries(ENTRY)) {
    const spot = $(`[data-mode=${mode}] span`, sheet);
    if (spot) spot.innerHTML = drawing(path);
  }
  const repeat = $('.quick-repeat', sheet)?.firstChild;
  if (repeat?.nodeType === 3) repeat.remove();
}).observe(document.body, { childList: true, subtree: true });

// A typo in a passphrase can lock someone out, so every passphrase can be looked at.
function showButtons() {
  for (const input of document.querySelectorAll('input[type=password]:not([data-show])')) {
    const label = input.closest('label');
    if (!label) continue;
    input.dataset.show = 'yes';
    label.classList.add('phone-secret');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'phone-show';
    button.textContent = 'Show';
    const set = (visible) => {
      input.type = visible ? 'text' : 'password';
      button.textContent = visible ? 'Hide' : 'Show';
      button.setAttribute(
        'aria-label',
        (visible ? 'Hide ' : 'Show ') + label.firstChild.textContent.trim().toLowerCase(),
      );
    };
    set(false);
    // Keeps the keyboard and the cursor where they are.
    button.addEventListener('pointerdown', (event) => event.preventDefault());
    button.addEventListener('click', (event) => {
      event.preventDefault();
      set(input.type === 'password');
    });
    input.form?.addEventListener('submit', () => set(false));
    label.append(button);
  }
}
new MutationObserver(showButtons).observe(document.body, { childList: true, subtree: true });

// The browser's own error bubble looks foreign here. The reason goes under the field instead.
document.addEventListener(
  'invalid',
  (event) => {
    event.preventDefault();
    const field = event.target;
    const form = field.form;
    if (!form || $('.phone-invalid', form)) return;
    const note = document.createElement('p');
    note.className = 'phone-invalid';
    note.setAttribute('role', 'alert');
    const name = field.closest('label')?.firstChild?.textContent?.trim() || 'Amount';
    const lower = name[0].toLowerCase() + name.slice(1);
    note.textContent = !field.validity.valueMissing
      ? field.validationMessage
      : /^type /.test(lower)
        ? name + '.'
        : (field.matches('select') ? 'Choose the ' : 'Enter the ') + lower + '.';
    (field.closest('.quick-amount, label') ?? field).after(note);
    field.setAttribute('aria-invalid', 'true');
    field.focus();
    const clear = () => {
      note.remove();
      field.removeAttribute('aria-invalid');
    };
    field.addEventListener('input', clear, { once: true });
    form.addEventListener('submit', clear, { once: true });
  },
  true,
);

/* Fitting the phone ---------------------------------------------------------------------------- */

const bridge = globalThis.Capacitor;
// Status bar icons follow Ember's own appearance setting, which can differ from the phone's.
const dark = matchMedia('(prefers-color-scheme: dark)');
function bars() {
  const theme = document.documentElement.dataset.theme;
  const isDark = theme === 'dark' || (theme !== 'light' && dark.matches);
  bridge
    .nativePromise('SystemBars', 'setStyle', { style: isDark ? 'DARK' : 'LIGHT' })
    .catch(() => {});
}
new MutationObserver(bars).observe(document.documentElement, { attributeFilter: ['data-theme'] });
dark.addEventListener('change', bars);
bars();

// The add button steps aside while reading down a page and returns on the way up.
let lastTop = 0;
window.addEventListener(
  'scroll',
  () => {
    if (Math.abs(scrollY - lastTop) < 12) return;
    document.documentElement.classList.toggle('reading', scrollY > lastTop && scrollY > 80);
    lastTop = scrollY;
  },
  { passive: true },
);

// The bottom navigation leaves while the keyboard is up, so the field being typed in stays visible.
let tallest = innerHeight;
function keyboard() {
  const height = window.visualViewport?.height ?? innerHeight;
  tallest = Math.max(tallest, height, innerHeight);
  const typing = document.activeElement?.matches?.(
    'input:not([type=checkbox]):not([type=radio]):not([type=file]),textarea',
  );
  document.documentElement.classList.toggle('typing', !!typing && height < tallest - 120);
}
window.visualViewport?.addEventListener('resize', keyboard);
window.addEventListener('orientationchange', () => {
  tallest = 0;
});

// Android Back: close what is open, then go back a screen, then leave without closing Ember.
if (bridge.getPlatform() === 'android')
  bridge.addListener('App', 'backButton', () => {
    const open = [...document.querySelectorAll('dialog[open]')].at(-1);
    if (open?.matches('.phone-choice')) return;
    if (open?.matches('.ledger-lock')) {
      const other = open.querySelector('[data-other]');
      if (other && /^(Cancel|Back to unlock)$/.test(other.textContent)) other.click();
      else bridge.nativePromise('App', 'minimizeApp');
      return;
    }
    if (open) {
      if (open.dispatchEvent(new Event('cancel', { cancelable: true }))) open.close();
      return;
    }
    const sheet = $('.mobile-more-sheet:not([hidden]) .more-close');
    if (sheet) return sheet.click();
    if ($('.quick-overlay')) {
      if ($('#quick-amount')?.value && !confirm('Close without saving this entry?')) return;
      return window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    }
    const home = !$('.main-area') || $('.mobile-bottom-nav [data-view=overview].active');
    if (home && demo) return location.replace('./');
    if (home) return bridge.nativePromise('App', 'minimizeApp');
    window.emberNavigate('overview');
  });

// Android has no file type for .ember or .ledger, so a filter would grey out every backup.
document.addEventListener(
  'click',
  (event) => {
    const input =
      event.target.closest?.('label')?.querySelector('input[type=file]') ?? event.target;
    if (input.matches?.('input[type=file]')) input.removeAttribute('accept');
  },
  true,
);
