import { makeVault, openVault, safetyPass, readLedger } from './lockbox.mjs';
import { activate, encrypted, forget, parseVault, current, sameSession } from './secure-store.mjs';
import { finishMigration } from './vault.mjs';
import { STORAGE_KEY } from './state.mjs';
import { validateBackup } from './core.mjs';

let busy = false,
  closing = false,
  lastActivity = Date.now();
let sensitive = false;
const idle = 5 * 60 * 1000;
const signal = 'ember-lock-now';
export function lock(all = false) {
  if (closing) return;
  closing = true;
  forget();
  document.body.replaceChildren();
  document.body.textContent = 'Ledger locked.';
  if (all) {
    try {
      localStorage.setItem(signal, crypto.randomUUID());
    } catch {
      /* This tab is already locked. */
    }
  }
  location.reload();
}
function timedOut() {
  return (encrypted() || sensitive) && Date.now() - lastActivity >= idle;
}
export function watchLock() {
  for (const type of ['keydown', 'pointerdown', 'touchstart', 'wheel', 'input']) {
    document.addEventListener(
      type,
      (e) => {
        if (timedOut()) {
          e.stopImmediatePropagation();
          lock();
          return;
        }
        if (e.isTrusted) lastActivity = Date.now();
      },
      { capture: true, passive: true },
    );
  }
  window.setInterval(() => {
    if (timedOut()) lock();
  }, 5000);
  document.addEventListener('visibilitychange', () => {
    if (timedOut()) {
      lock();
      return;
    }
    document.documentElement.classList.toggle(
      'ledger-hidden',
      document.hidden && (encrypted() || sensitive),
    );
  });
  window.addEventListener('pagehide', () => {
    if (encrypted() || sensitive) {
      forget();
      document.body.replaceChildren();
      closing = true;
    }
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted && closing) location.reload();
  });
  window.addEventListener('storage', (e) => {
    if (e.key === signal && encrypted()) lock();
    if (
      (e.key === STORAGE_KEY || e.key === null) &&
      !sameSession() &&
      (encrypted() || document.querySelector('.content'))
    )
      lock();
  });
}

const field = (name, label, auto = 'off') =>
  `<label>${label}<input type="password" name="${name}" autocomplete="${auto}" required spellcheck="false" autocapitalize="none"></label>`;
const buttons = (submit, cancel) =>
  `<p role="alert"></p><button class="button primary" type="submit">${submit}</button><button class="button secondary" type="button" data-other>${cancel}</button>`;

function dialog() {
  const el = document.createElement('dialog');
  el.className = 'ledger-lock';
  el.setAttribute('aria-labelledby', 'lock-title');
  el.oncancel = (e) => e.preventDefault();
  document.body.append(el);
  el.showModal();
  return el;
}
function form(el, title, html, submit, other) {
  el.innerHTML = `<form><h2 id="lock-title">${title}</h2>${html}</form>`;
  const panel = el.querySelector('form');
  const message = panel.querySelector('[role=alert]');
  panel.querySelector('[data-other]').onclick = () => {
    if (!busy) other();
  };
  panel.onsubmit = async (e) => {
    e.preventDefault();
    if (busy || closing) return;
    busy = true;
    message.textContent = 'Working on this device…';
    for (const b of panel.querySelectorAll('button')) b.disabled = true;
    try {
      await submit(Object.fromEntries(new FormData(panel)));
    } catch (error) {
      message.textContent = error.message || 'Unable to open the ledger.';
    } finally {
      busy = false;
      for (const b of panel.querySelectorAll('button')) b.disabled = false;
    }
  };
  panel.querySelector('input')?.focus();
}
async function authenticate(expected, secret, safety) {
  let opened;
  try {
    opened = await openVault(parseVault(expected), secret, safety);
    validateBackup(JSON.parse(opened.raw));
  } catch {
    throw Error(
      'Could not unlock. Check your ' +
        (safety ? 'safety pass' : 'master passphrase') +
        ' and try again. A damaged ledger cannot be opened.',
    );
  }
  if (current() !== expected) {
    opened.key.fill(0);
    throw Error('Another tab changed this ledger. Reload and try again.');
  }
  return opened;
}
async function complete(expected, opened) {
  let record = parseVault(expected);
  if (record.pending) {
    try {
      record = await finishMigration(expected, opened.key, opened.previous);
    } catch {
      opened.key.fill(0);
      throw Error(
        'Encryption is incomplete. Keep site data intact. Free storage, close other tabs and unlock again to finish protecting local history.',
      );
    } finally {
      opened.previous?.fill(0);
    }
  }
  return record;
}
function setup(el, previous = null, expected = current()) {
  sensitive = true;
  lastActivity = Date.now();
  const pass = safetyPass();
  const cancel = () => {
    sensitive = false;
    previous?.fill(0);
    el.remove();
    if (!encrypted() && parseVault(current())) location.reload();
  };
  form(
    el,
    previous ? 'Reset master passphrase' : 'Encrypt this ledger',
    `
 <p>Use a unique phrase of 15 or more characters. This protects every budget and local checkpoint at this address.</p>
 ${field('master', 'New master passphrase', 'new-password')}${field('repeat', 'Repeat master passphrase', 'new-password')}
 <p><b>Save this safety pass separately.</b> Anyone with it and your ledger can reset access. Losing both keys means losing access. It cannot replace a backup.</p>
 <output id="safety-code">${pass}</output>
 ${field('confirm', 'Re-enter the saved safety pass')}
 <p>${previous ? 'Your old passphrase and safety pass will stop working here.' : 'Back up first and close other Ember tabs.'} Exported files stay unchanged. Ember will lock after setup.</p>
 ${buttons('Encrypt and lock', 'Cancel')}`,
    async (data) => {
      if (data.master !== data.repeat) throw Error('Master passphrases do not match.');
      if (data.confirm.replace(/[\s-]/g, '').toUpperCase() !== pass.replaceAll('-', ''))
        throw Error('Re-enter the new safety pass exactly.');
      if (data.master.replace(/[\s-]/g, '').toUpperCase() === pass.replaceAll('-', ''))
        throw Error('Choose a different master passphrase.');
      if (!expected || expected !== current())
        throw Error('Ledger changed. Close this window and start again.');
      if (!previous && parseVault(expected)) throw Error('Ledger changed. Reload Ember.');
      const raw = previous ? readLedger(previous, parseVault(expected)) : expected;
      validateBackup(JSON.parse(raw));
      const { record, key } = await makeVault(raw, data.master, pass, previous);
      try {
        const next = JSON.stringify(record);
        if (expected !== current() || closing) throw Error('Ledger changed. Start again.');
        try {
          localStorage.setItem(STORAGE_KEY, next);
        } catch {
          throw Error(
            'Unable to store the encrypted ledger. Your previous record is unchanged. Free space and try again.',
          );
        }
        try {
          await complete(next, { key, previous });
        } finally {
          lock(true);
        }
      } finally {
        key.fill(0);
      }
    },
    cancel,
  );
}

export async function unlock() {
  if (!parseVault(current())) return;
  document.querySelector('#app').textContent = '';
  await new Promise((resolve) => {
    const el = dialog();
    function show(safety = false) {
      form(
        el,
        safety ? 'Reset access' : 'Unlock Ember',
        `
 <p>${safety ? 'Use the safety pass you saved for this ledger. You’ll choose a new master passphrase and receive a new safety pass.' : 'This ledger is encrypted on this device.'}</p>
 ${field('secret', safety ? 'Safety pass' : 'Master passphrase', safety ? 'off' : 'current-password')}
 ${buttons(safety ? 'Verify safety pass' : 'Unlock', safety ? 'Back to unlock' : 'Use safety pass')}
 <p>${parseVault(current())?.pending ? 'Protection of backup history is incomplete. Unlock to finish. ' : ''}If you lose both, restore a separate backup in a fresh browser profile. Never clear this one first.</p>`,
        async (data) => {
          const expected = current();
          const opened = await authenticate(expected, data.secret, safety);
          const record = await complete(expected, opened);
          if (safety) {
            setup(el, opened.key, current());
            return;
          }
          activate(record, opened.key);
          lastActivity = Date.now();
          el.remove();
          resolve();
        },
        () => show(!safety),
      );
    }
    show();
  });
}

export function lockControls(view, blocked) {
  if (!['overview', 'settings'].includes(view) || blocked) return;
  const root = document.querySelector('.content');
  const bar = document.createElement('div');
  bar.className = 'security-bar';
  bar.innerHTML = encrypted()
    ? `<span>Encrypted · Locks after 5 minutes idle</span><button class="button secondary" id="lock-now">Lock now</button>${view === 'settings' ? '<button class="button secondary" id="rotate-key">Change master passphrase</button>' : ''}`
    : `<span>Local ledger · Unencrypted</span><button class="button secondary" id="protect-ledger">Set master passphrase</button>`;
  if (view === 'settings') root.querySelector('.page-heading').after(bar);
  else root.prepend(bar);
  bar.querySelector('#protect-ledger')?.addEventListener('click', () => setup(dialog()));
  bar.querySelector('#lock-now')?.addEventListener('click', () => lock(true));
  bar.querySelector('#rotate-key')?.addEventListener('click', () => {
    const el = dialog();
    form(
      el,
      'Confirm your identity',
      field('secret', 'Current master passphrase', 'current-password') +
        buttons('Continue', 'Cancel'),
      async (data) => {
        const expected = current();
        const opened = await authenticate(expected, data.secret, false);
        setup(el, opened.key, expected);
      },
      () => el.remove(),
    );
  });
}
