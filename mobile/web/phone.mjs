// Screens and behaviour that exist only inside the phone app. scripts/build-mobile.mjs adds this
// file to the phone build. The website and the Windows app never load it.
import { callNative, copyFailed, lastSaveChecked, saveFile, saveSeq, setSaveSeq, writeCopy } from './platform.mjs';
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
  let copy;
  try {
    copy = await callNative('readCopy');
  } catch {
    return; // No readable copy. The stored ledger stays in charge.
  }
  const raw = current();
  const action = decideCopy(raw, saveSeq(), copy);
  if (action === 'none') return;
  if (action === 'refresh') return void (await writeCopy(saveSeq(), raw));
  if (action === 'renumber') return void setSaveSeq(copy.seq);
  if (action === 'catchup') {
    localStorage.setItem(STORAGE_KEY, copy.raw);
    setSaveSeq(copy.seq);
    return;
  }
  const when = day(copy.savedAt);
  const useCopy =
    action === 'differs'
      ? await choose(
          'Two versions of your budget',
          `This phone’s main save and its safety copy from ${when} don’t match. Nothing is deleted either way.`,
          'Use the safety copy',
          'Keep the main save',
        )
      : await choose(
          'Ember found your saved budget',
          `This phone’s main save is ${action === 'missing' ? 'missing' : 'damaged'}. Ember kept an encrypted copy from ${when}. You’ll need its passphrase.`,
          'Restore my budget',
          'Start fresh',
        );
  if (useCopy) {
    if (raw) await callNative('archive', { raw });
    const before = parseVault(raw);
    if (before && identity(before) !== identity(parseVault(copy.raw))) await clearHistory();
    localStorage.setItem(STORAGE_KEY, copy.raw);
    setSaveSeq(copy.seq);
    return;
  }
  await callNative('archive', { raw: copy.raw });
  if (action === 'differs') return void (await writeCopy(copy.seq + 1, raw), setSaveSeq(copy.seq + 1));
  if (raw) await callNative('archive', { raw });
  // History sealed with the lost key would stop a new passphrase from being set up.
  await clearHistory();
  localStorage.removeItem(STORAGE_KEY);
  setSaveSeq(copy.seq);
  await callNative('removeCopy');
}
// Swaps the budget in use with the one that was set aside. Neither is ever deleted.
async function swapArchive(entry) {
  if (
    !(await choose(
      'Open the other saved budget?',
      `It was set aside on ${day(entry.time)} and needs the passphrase it had then. The budget you have now is set aside in its place. Earlier recovery copies on this phone are cleared.`,
      'Open it',
      'Cancel',
    ))
  )
    return;
  const raw = current();
  if (raw) await callNative('archive', { raw });
  await clearHistory();
  localStorage.setItem(STORAGE_KEY, entry.raw);
  setSaveSeq(saveSeq() + 1);
  await writeCopy(saveSeq(), entry.raw);
  await callNative('removeArchive', { id: entry.id });
  location.reload();
}
const archived = () => callNative('readArchive').then((r) => (parseVault(r.raw) ? r : null)).catch(() => null);

/* First screen ------------------------------------------------------------------------------ */

export function welcome(protect) {
  $('#app').innerHTML = `<main class="phone-welcome">
 <span class="ember-mark" aria-hidden="true"></span>
 <h1>Your budget stays on this phone</h1>
 <p>Ember has no account and sends nothing out. Everything you enter is encrypted with a passphrase only you know.</p>
 <button class="button primary" id="phone-protect">Choose a passphrase</button>
 <a class="button secondary" href="?demo=1">Try a sample month</a>
 <p class="phone-note">Coming from Ember on another device? Choose a passphrase here first, then restore your backup file.</p></main>`;
  $('#phone-protect').onclick = protect;
}

/* Fingerprint and face unlock ---------------------------------------------------------------- */

const biometric = () => callNative('biometricStatus').catch(() => ({ available: false }));
export const forgetBiometric = () => callNative('biometricRemove').catch(() => {});

export async function offerBiometric(el, record, enter) {
  const older = await archived();
  if (older && el.isConnected && !$('#phone-other', el)) {
    const other = document.createElement('button');
    other.id = 'phone-other';
    other.type = 'button';
    other.className = 'text-button';
    other.textContent = 'Open the other saved budget';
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
        message.textContent = 'The fingerprints or face on this phone changed. Use your passphrase, then turn this on again in Settings.';
      } else if (error?.code !== 'cancelled') message.textContent = error?.message || 'Use your passphrase.';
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
          await callNative('biometricEnroll', { secret: encode(key), identity: id, title: 'Turn on ' + state.name + ' unlock' });
        } finally {
          key.fill(0);
        }
      }
      button.remove();
      await biometricRow(bar);
    } catch (error) {
      if (error?.code !== 'cancelled') bar.querySelector('span').textContent = error?.message || 'Could not change this. Your passphrase still works.';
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
  panel.innerHTML = `<h2>Encrypted backup</h2>
 <p>One file with every budget and month. Save it to Google Drive, iCloud Drive or any folder your phone can reach. It opens in Ember on Windows, the web and other phones.</p>
 <form id="phone-save" novalidate>
 <label>Backup passphrase<input type="password" name="secret" autocomplete="new-password" autocapitalize="none" spellcheck="false" placeholder="12 or more characters"></label>
 <label>Type it again<input type="password" name="again" autocomplete="new-password" autocapitalize="none" spellcheck="false"></label>
 <button class="button primary" type="submit">Save backup file</button><p role="status"></p></form>
 <form id="phone-restore" novalidate><h3>Restore from a backup</h3>
 <label class="file-label"><span>Choose a backup file</span><input type="file" id="phone-file"></label>
 <label id="phone-open" hidden>Passphrase for this file<input type="password" name="secret" autocomplete="off" autocapitalize="none" spellcheck="false"></label>
 <button class="button secondary" type="submit" hidden>Open backup</button><p role="status"></p></form>`;
  root.querySelector('.security-bar')?.after(panel) ?? root.querySelector('.page-heading').after(panel);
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
    const done = pending($('button', save), 'Encrypting…');
    try {
      const raw = budgetStore().getItem(STORAGE_KEY);
      const text = await seal(raw, secret.value);
      if ((await unseal(text, secret.value)) !== raw) throw Error('The backup did not pass its check. Try again.');
      const now = new Date();
      const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
      if (await saveFile(`Ember-${date}.ember`, text)) {
        save.reset();
        backupSent('Backup file saved');
        tell(save, (lastSaveChecked ? 'Backup saved and checked.' : 'Backup saved. Open that folder once to see it’s there.') + ' Keep its passphrase: Ember can’t reset it.');
      } else tell(save, 'Backup not saved.', true);
    } catch (error) {
      tell(save, 'Backup not saved. ' + (error?.message || ''), true);
    } finally {
      done();
    }
  };
  const restore = $('#phone-restore', panel);
  const button = $('button', restore);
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
    if (file.size > LIMIT) return tell(restore, 'That file is too large to be an Ember backup.', true);
    const done = pending(button, 'Opening…');
    try {
      const raw = await unseal(await file.text(), field.value);
      field.value = '';
      await ctx.restore(raw);
    } catch (error) {
      tell(restore, (error?.message || 'Could not open that file.') + ' Your current budget is unchanged.', true);
    } finally {
      done();
    }
  };
}
async function archiveRow(root) {
  const entry = await archived();
  if (!entry || !root.isConnected) return;
  const panel = document.createElement('section');
  panel.className = 'panel phone-archive';
  panel.innerHTML = `<h2>Other saved budget</h2><p>Set aside on ${esc(day(entry.time))}.</p><button class="button secondary">Open it instead</button>`;
  $('button', panel).onclick = () => swapArchive(entry);
  $('.phone-backup', root)?.after(panel);
}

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
  }
  for (const [view, path] of Object.entries(ICONS)) {
    const spot = $(`.more-destinations [data-view=${view}] span`);
    if (spot) spot.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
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
    const bar = $('.security-bar', root);
    if (bar) bar.querySelector('span').textContent = 'Encrypted on this phone. Locks after 5 minutes unused and whenever Ember closes.';
    if (bar && ctx.view === 'settings') biometricRow(bar);
    if (copyFailed && bar) bar.querySelector('span').textContent = 'Saved. The extra safety copy could not be written, so free some storage and save a backup.';
  });
});

/* Fitting the phone ---------------------------------------------------------------------------- */

const bridge = globalThis.Capacitor;
// Status bar icons follow Ember's own appearance setting, which can differ from the phone's.
const dark = matchMedia('(prefers-color-scheme: dark)');
function bars() {
  const theme = document.documentElement.dataset.theme;
  const isDark = theme === 'dark' || (theme !== 'light' && dark.matches);
  bridge.nativePromise('SystemBars', 'setStyle', { style: isDark ? 'DARK' : 'LIGHT' }).catch(() => {});
}
new MutationObserver(bars).observe(document.documentElement, { attributeFilter: ['data-theme'] });
dark.addEventListener('change', bars);
bars();

// The bottom navigation leaves while the keyboard is up, so the field being typed in stays visible.
let tallest = innerHeight;
function keyboard() {
  const height = window.visualViewport?.height ?? innerHeight;
  tallest = Math.max(tallest, height, innerHeight);
  const typing = document.activeElement?.matches?.('input:not([type=checkbox]):not([type=radio]):not([type=file]),textarea');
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
    const input = event.target.closest?.('label')?.querySelector('input[type=file]') ?? event.target;
    if (input.matches?.('input[type=file]')) input.removeAttribute('accept');
  },
  true,
);
