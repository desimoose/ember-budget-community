import { makeVault, unwrap, decodeLedger, safetyPass, readLedger } from './lockbox.mjs';
import { activate, encrypted, forget, parseVault, current, sameSession } from './secure-store.mjs';
import { finishMigration, seal, lastHealthyCopy } from './vault.mjs';
import { STORAGE_KEY } from './state.mjs';
import { copySettled, native, phone, saveFile, storeLedger } from './platform.mjs';
import { NewerVersionError, UpgradeCheckError, readAnyVersion } from './schema.mjs';

let busy = false,
  closing = false,
  lastActivity = Date.now();
let sensitive = false;
const idle = 5 * 60 * 1000;
const signal = 'ember-lock-now';
// Keep an exclusive writer lease for the entire unlocked session, including reset.
let requestDone,
  release,
  channel,
  shared = false;
// Holds the screen while the phone app opens or locks, so it is never blank.
const opening = '<div class="load-fallback" role="status">Opening your budget…</div>';
function clearSecret() {
  const input = document.querySelector('.ledger-lock [name=secret]');
  if (input) input.value = '';
}
function remoteLock() {
  clearSecret();
  if (encrypted() || sensitive || busy) lock();
}

function relinquish() {
  release?.();
  release = null;
  shared = false;
}
async function claim(expected, plain = false) {
  if (shared && !plain) {
    relinquish();
    await requestDone;
  }
  if (!navigator.locks)
    throw Error('Open Ember in a current browser over HTTPS or localhost for safe editing.');
  if (!release)
    await new Promise((resolve, reject) => {
      requestDone = navigator.locks
        .request(
          'ember-ledger-writer',
          { ifAvailable: true, mode: plain ? 'shared' : 'exclusive' },
          (lease) => {
            if (!lease || closing) {
              reject(Error('Ledger in use. Lock or close the other Ember tab first.'));
              return;
            }
            return new Promise((done) => {
              release = done;
              shared = plain;
              resolve();
            });
          },
        )
        .catch(reject);
    });
  if (closing || (plain ? !!parseVault(current()) : current() !== expected)) {
    if (!encrypted()) relinquish();
    throw Error('Ledger changed. Unlock the latest copy.');
  }
}
function rescue(el, raw, time) {
  sensitive = true;
  lastActivity = Date.now();
  form(
    el,
    'Save a rescue copy',
    `<p>${time ? 'The main ledger could not open. The newest readable checkpoint is from ' + new Date(time).toLocaleString() + '. More recent changes may be missing.' : 'Your ledger opened, but its recovery history could not be protected.'} ${native ? 'Keep Ember installed. Save your budgets to a separate encrypted file first. Then choose Start over and restore that file.' : 'Leave site data intact. Save your budgets to a separate encrypted file, then use Load encrypted copy in a fresh browser profile.'} Checkpoints stay here.</p>
 ${field('backup', 'New backup passphrase (15+ characters)', 'new-password')}${field('verify', 'Repeat backup passphrase', 'new-password')}
 ${buttons('Save encrypted rescue file', 'Lock and retry')}`,
    async (data) => {
      if (data.backup.trim().length < 15 || data.verify !== data.backup)
        throw Error('Enter the same phrase of at least 15 characters twice.');
      const blob = new Blob([await seal(raw, data.backup)]);
      if (closing) return;
      if (blob.size > 16000000)
        throw Error('Rescue file exceeds the restore limit. Keep this browser profile intact.');
      if (!(await saveFile('Ember-rescue.ember', blob))) throw Error('File not saved.');
      el.querySelector('form').reset();
      el.querySelector('[role=alert]').textContent = native
        ? 'File saved. Check that you can find it before closing this window.'
        : 'Download requested. Check the file before closing this window.';
    },
    () => lock(),
  );
  if (native) phone().then((app) => app.addWayOut(el));
}
export function lock(all = false) {
  if (closing) return;
  closing = true;
  forget();
  relinquish();
  document.body.replaceChildren();
  if (native) document.body.innerHTML = opening;
  else document.body.textContent = 'Ledger locked.';
  if (all) {
    channel?.postMessage(signal);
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
  if (window.BroadcastChannel) {
    channel = new window.BroadcastChannel(signal);
    channel.onmessage = remoteLock;
  }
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
    clearSecret();
    if (shared) {
      relinquish();
      closing = true;
    }
    if (encrypted() || sensitive || busy) {
      forget();
      relinquish();
      document.body.replaceChildren();
      closing = true;
    }
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted && closing) location.reload();
  });
  window.addEventListener('storage', (e) => {
    if (e.key === signal) remoteLock();
    if (
      (e.key === STORAGE_KEY || e.key === null) &&
      !sameSession() &&
      (encrypted() || sensitive || document.querySelector('.content'))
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
    panel.setAttribute('aria-busy', 'true');
    message.textContent =
      panel.querySelector('[type=submit]').textContent === 'Unlock'
        ? native
          ? 'Unlocking…'
          : 'Unlocking on this device…'
        : native
          ? 'Encrypting…'
          : 'Protecting your ledger…';
    const fields = panel.querySelectorAll('input');
    for (const input of fields) input.readOnly = true;
    for (const b of panel.querySelectorAll('button')) b.disabled = true;
    try {
      const data = Object.fromEntries(new FormData(panel));
      clearSecret();
      await submit(data);
    } catch (error) {
      message.textContent = error.message || 'Unable to open the ledger.';
    } finally {
      busy = false;
      panel.removeAttribute('aria-busy');
      for (const input of fields) input.readOnly = false;
      for (const b of panel.querySelectorAll('button')) b.disabled = false;
    }
  };
  panel.querySelector('input')?.focus();
}
async function authenticate(expected, secret, safety, el) {
  let key;
  let opened;
  try {
    const record = parseVault(expected);
    key = await unwrap(record, secret, safety);
    opened = decodeLedger(record, key);
    // Version 1 is valid here. start() upgrades it after unlock. A version 1 whose upgrade check
    // fails is intact too: it unlocks, and start() shows the upgrade-failed panel. No rescue.
    try {
      readAnyVersion(opened.raw);
    } catch (error) {
      if (!(error instanceof UpgradeCheckError)) throw error;
    }
  } catch (error) {
    if (error instanceof NewerVersionError) {
      // A newer ledger is not damaged: no rescue screen and no older checkpoint.
      key?.fill(0);
      opened?.previous?.fill(0);
      throw Error(error.message);
    }
    if (key) {
      try {
        const checkpoint = el && !closing ? await lastHealthyCopy(key) : null;
        if (checkpoint && !closing && expected === current()) {
          rescue(el, checkpoint.raw, checkpoint.time);
          return null;
        }
      } finally {
        key.fill(0);
        opened?.previous?.fill(0);
      }
    }
    throw Error(
      'Could not unlock. Check your ' +
        (safety ? 'safety pass' : 'master passphrase') +
        ' and try again. A damaged ledger cannot be opened.',
    );
  }
  if (closing || current() !== expected) {
    opened.key.fill(0);
    throw Error('Another tab changed this ledger. Reload and try again.');
  }
  return opened;
}
async function complete(expected, opened) {
  let record = parseVault(expected);
  if (record.pending || record.emberVault === 1) {
    try {
      record = await finishMigration(expected, opened.key, opened.previous);
    } catch {
      opened.key.fill(0);
      throw Error(
        'Encryption is incomplete. ' + (native ? 'Free some storage on this phone' : 'Keep site data intact. Free storage, close other tabs') + ' and unlock again to finish protecting local history.',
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
    if (!encrypted() && !shared) {
      relinquish();
      location.reload();
      return;
    }
    el.remove();
    if (!encrypted() && parseVault(current())) location.reload();
  };
  form(
    el,
    previous ? 'Reset master passphrase' : native ? 'Choose a passphrase' : 'Encrypt this ledger',
    `
 <p>Use a unique phrase of 15 or more characters. ${native ? 'It protects every budget and recovery copy on this phone. Ember cannot reset it for you.' : 'This protects every budget and local checkpoint at this address.'}</p>
 ${field('master', native ? 'New passphrase' : 'New master passphrase', 'new-password')}${field('repeat', native ? 'Type it again' : 'Repeat master passphrase', 'new-password')}
 <p>${native ? '<b>Save this safety pass too.</b> It replaces a forgotten passphrase on this phone, so keep it private and away from the phone. If you lose both, nobody can open your budget.' : '<b>Save this safety pass separately.</b> Anyone with it and your ledger can reset access. Losing both keys means losing access. It cannot replace a backup.'}</p>
 <output id="safety-code">${pass}</output>
 ${native ? '<button class="button secondary" type="button" id="save-pass">Save safety pass</button>' : ''}${field('confirm', native ? 'Last 8 characters of the safety pass' : 'Re-enter the saved safety pass')}
 <p>${previous ? 'Your old passphrase and safety pass will stop working here.' : native ? '' : 'Back up first and close other Ember tabs.'} ${native && !previous ? 'Next, unlock Ember once to check your passphrase.' : 'Exported files stay unchanged. Ember will lock after setup.'}</p>
 ${buttons('Encrypt and lock', 'Cancel')}`,
    async (data) => {
      if (data.master !== data.repeat) throw Error(
          native ? 'The two passphrases don’t match.' : 'Master passphrases do not match.',
        );
      const typed = data.confirm.replace(/[\s-]/g, '').toUpperCase();
      const wanted = pass.replaceAll('-', '');
      // Typing 64 characters on a phone is not realistic. The last group shows it was kept.
      if (native ? typed !== wanted.slice(-8) && typed !== wanted : typed !== wanted)
        throw Error(native ? 'Check the last 8 characters of your safety pass.' : 'Re-enter the new safety pass exactly.');
      if (data.master.replace(/[\s-]/g, '').toUpperCase() === pass.replaceAll('-', ''))
        throw Error('Choose a different master passphrase.');
      if (!expected || expected !== current())
        throw Error('Ledger changed. Close this window and start again.');
      if (!previous && parseVault(expected)) throw Error('Ledger changed. Reload Ember.');
      const raw = previous ? readLedger(previous, parseVault(expected)) : expected;
      readAnyVersion(raw);
      const { record, key } = await makeVault(raw, data.master, pass, previous);
      try {
        try {
          await claim(expected);
        } catch (error) {
          if (!previous && !closing && !release) {
            try {
              await claim(current(), true);
            } catch {
              lock();
            }
          }
          throw error;
        }
        const next = JSON.stringify(record);
        if (expected !== current() || closing) throw Error('Ledger changed. Start again.');
        try {
          storeLedger(STORAGE_KEY, next);
        } catch {
          throw Error(
            'Unable to store the encrypted ledger. Your previous record is unchanged. Free space and try again.',
          );
        }
        // Recovery history is re-encrypted next. If the phone stopped before the new keys were safe
        // outside the web view, that history could never be opened again.
        if (native && !(await copySettled())) {
          storeLedger(STORAGE_KEY, expected);
          throw Error('Not changed. Free some storage on this phone and try again.');
        }
        try {
          await complete(next, { key, previous });
          // The old key can no longer open anything, so its fingerprint shortcut goes too.
          if (native) {
            await (await phone()).forgetBiometric();
            await copySettled();
          }
        } finally {
          lock(true);
        }
      } finally {
        key.fill(0);
      }
    },
    cancel,
  );
  if (native) {
    const button = el.querySelector('#save-pass');
    button.onclick = async () => {
      const message = el.querySelector('[role=alert]');
      try {
        const saved = await saveFile(
          'Ember-safety-pass.txt',
          `Ember safety pass\n\n${pass}\n\nIt resets the passphrase on the phone that made it. Keep it private and away from that phone. It does not open backup files.\n`,
          'text/plain',
        );
        message.textContent = saved ? 'Safety pass saved. Type its last 8 characters below.' : '';
      } catch (error) {
        message.textContent = error.message || 'Safety pass not saved. Write it down instead.';
      }
    };
  }
}
export const protect = () => setup(dialog());

export async function unlock() {
  if (!parseVault(current())) {
    if (navigator.locks) await claim(current(), true);
    return;
  }
  document.querySelector('#app').textContent = '';
  await new Promise((resolve) => {
    const el = dialog();
    function show(safety = false) {
      form(
        el,
        safety ? 'Reset access' : 'Unlock Ember',
        `
 <p>${safety ? 'Use the safety pass you saved for this ledger. You’ll choose a new master passphrase and receive a new safety pass.' : native ? 'Your budget is encrypted on this phone.' : 'This ledger is encrypted on this device.'}</p>
 ${field('secret', safety ? 'Safety pass' : native ? 'Passphrase' : 'Master passphrase', safety ? 'off' : 'current-password')}
 ${buttons(safety ? 'Verify safety pass' : 'Unlock', safety ? 'Back to unlock' : 'Use safety pass')}
 <p>${parseVault(current())?.pending ? 'Protection of backup history is incomplete. Unlock to finish. ' : ''}${native ? 'If you lose both, start over and restore a backup file.' : 'If you lose both, restore a separate backup in a fresh browser profile. Never clear this one first.'}</p>`,
        async (data) => {
          const expected = current();
          const opened = await authenticate(expected, data.secret, safety, el);
          if (opened) await enter(expected, opened, safety);
        },
        () => show(!safety),
      );
      if (native && !safety)
        phone().then((app) =>
          app.dressUnlock(el, parseVault(current()), async (key) => {
            if (busy || closing) return;
            busy = true;
            try {
              const expected = current();
              await enter(expected, decodeLedger(parseVault(expected), key), false);
            } finally {
              busy = false;
            }
          }),
        );
    }
    async function enter(expected, opened, safety) {
          try {
            await claim(expected);
          } catch (e) {
            opened.key.fill(0);
            opened.previous?.fill(0);
            throw e;
          }
          let record;
          try {
            record = await complete(expected, opened);
          } catch {
            if (!closing) rescue(el, opened.raw);
            return;
          }
          if (closing || JSON.stringify(record) !== current()) {
            opened.key.fill(0);
            lock();
            return;
          }
          if (safety) {
            setup(el, opened.key, current());
            return;
          }
          activate(record, opened.key);
          lastActivity = Date.now();
          if (native) document.querySelector('#app').innerHTML = opening;
          el.remove();
          resolve();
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
    ? `<span>Locked with a passphrase · Locks after 5 idle minutes</span><button class="button secondary" id="lock-now">Lock now</button>${view === 'settings' ? '<button class="button secondary" id="rotate-key">' + (native ? 'Change passphrase' : 'Change master passphrase') + '</button>' : ''}`
    : `<span>Saved on this device · No passphrase yet</span><button class="button secondary" id="protect-ledger">Add a passphrase</button>`;
  if (view === 'settings') root.querySelector('.page-heading').after(bar);
  else root.prepend(bar);
  bar.querySelector('#protect-ledger')?.addEventListener('click', protect);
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
        if (!closing) setup(el, opened.key, expected);
      },
      () => el.remove(),
    );
  });
}
