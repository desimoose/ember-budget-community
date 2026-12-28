import { encrypted, syncCredentials, ledgerStore, sameSession } from './secure-store.mjs';
import { readAnyVersion } from './schema.mjs';
import { copies } from './vault.mjs';
import { STORAGE_KEY } from './state.mjs';
import {
  makeSecret,
  channel,
  invite,
  pairCode,
  redeem,
  fingerprint,
  stamp,
  decide,
  compareCopies,
} from './sync.mjs';
import { native } from './platform.mjs';
const link = 'ember-linked-v1';
const q = (s) => document.querySelector(s);
const endpoint = '/sync';
const read = () => ledgerStore.getItem(STORAGE_KEY);
const config = () => localStorage.getItem(link);
const active = () => encrypted() && sameSession() && !!q('.content') && !document.hidden;
let dirty = false;
let view,
  apply,
  busy = false,
  status = '',
  timer,
  started = false,
  code = '',
  expiry,
  conflict = false,
  lastRaw,
  needsReview = false;
// This write must succeed before a backup can replace a linked budget.
export function requireRestoreReview() {
  const saved = config();
  if (!saved) return;
  localStorage.setItem(link, syncCredentials({ ...syncCredentials(saved), review: true }));
  needsReview = true;
}
class Notice extends Error {}
class Declined extends Notice {}
async function send(body) {
  if (!active() || !window.isSecureContext) throw new Notice('Unlock Ember over HTTPS to sync.');
  if (body.box?.length > 1800000)
    throw new Notice('This budget is too large to sync. Save an encrypted backup.');
  const response = await fetch(endpoint, {
    method: 'POST',
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (body.op === 'create' && [400,403,413,429].includes(response.status))
    throw new Declined('Sync signup unavailable. Your budget is still local. Try later.');
  if (response.status === 409)
    throw new Notice(
      body.op === 'join'
        ? 'Code expired or used. Get a new code.'
        : ['read', 'head'].includes(body.op)
          ? 'Copy unavailable. Check the other device or unlink here.'
          : 'Copy changed. Check again.',
    );
  if (response.status === 413)
    throw new Notice('This budget is too large for this sync host. Save an encrypted backup.');
  if (!response.ok) throw new Notice('Sync unavailable. This device keeps its copy.');
  return response.json();
}
function display() {
  const el = q('#sync-message');
  if (el) el.textContent = status;
  const badge = q('#sync-state');
  if (badge) {
    badge.hidden = !config();
    badge.textContent = conflict
      ? 'Review sync'
      : status === 'Synced'
        ? 'Synced'
        : status === 'Checking…'
          ? 'Checking…'
          : status.startsWith('Offline')
            ? 'Offline'
            : 'Check sync';
    badge.title = status;
  }
  const out = q('#sync-code');
  if (out) {
    out.hidden = !code;
    out.textContent = code;
  }
  if (q('#sync-choice')) {
    q('#sync-choice').hidden = !conflict;
    for (const button of document.querySelectorAll(
      '#devices [data-op=check],#devices [data-op=invite]',
    ))
      button.hidden = conflict;
  }
  for (const b of document.querySelectorAll('#devices button')) b.disabled = busy;
}
function summary(s) {
  const months = Object.values(s.months);
  return (
    months.length +
    ' saved months, ' +
    months.reduce((n, p) => n + (p.transactions?.length ?? 0), 0) +
    ' entries'
  );
}
function schedule(ms = 1400) {
  clearTimeout(timer);
  timer = setTimeout(() => run('auto'), ms);
}
function safeToRefresh() {
  return (
    !q('dialog[open],.quick-overlay,.ledger-lock,.mobile-more-sheet:not([hidden])') &&
    !document.activeElement?.matches('input,select,textarea,[contenteditable]') &&
    (view === 'overview' ||
      view === 'settings' ||
      (['budget', 'transactions', 'goals', 'bills'].includes(view) &&
        !q('.content details[open],.content form:focus-within')))
  );
}
async function run(op, input) {
  if (busy || !active()) return;
  const saved = config();
  if (!saved && op === 'auto') return;
  busy = true;
  const guard = () => {
    if (!active() || saved !== config()) throw new Notice('Link changed. Check again.');
  };
  try {
    let base;
    try {
      base = saved ? syncCredentials(saved) : null;
    } catch {
      if (op !== 'unlink') throw new Notice('Unreadable device link. Disconnect here and pair again from a trusted device.');
      guard();
      if (confirm('Forget the damaged link on this device? Your local budget stays here. This cannot delete the shared copy or cancel active pairing codes. Use another linked device to manage them.')) {
        guard();
        disconnect();
      }
      return;
    }
    if (!base && !['start', 'join'].includes(op)) return;
    if (base && ['start', 'join'].includes(op)) return;
    const localRaw = read(),
      local = readAnyVersion(localRaw).state;
    if (q('.ledger-lock')) return;
    const unchanged = () => {
      guard();
      if (localRaw !== read()) throw new Notice('New changes here. Checking again soon.');
    };
    if (
      op === 'start' &&
      !confirm(
        'Share all budgets on this device? Ember will store one encrypted copy on the sync server. Only linked devices get the key.',
      )
    )
      return;
    if (!conflict && (op !== 'auto' || status !== 'Synced')) status = 'Checking…';
    display();
    const secret = base?.secret ?? (op === 'join' ? await redeem(send, input) : makeSecret());
    const a = await channel(secret),
      token = a.token;
    if (op === 'unlink') {
      if (!confirm('Disconnect here and cancel outstanding pairing codes? Other devices stay connected. Delete the shared copy first if this is your last device.')) return;
      try {
        await send({ op: 'cancel', token });
      } catch {
        if (!confirm('Could not cancel pairing codes. They may still give access for up to five minutes. Disconnect anyway?')) return;
      }
      guard();
      disconnect();
      return;
    }
    if (op === 'delete') {
      const { rev } = await send({ op: 'head', token });
      unchanged();
      if (!Number.isSafeInteger(rev) || rev < 1) throw new Notice('Cannot verify the shared revision.');
      if (!confirm('Delete the shared encrypted copy and cancel all codes? Unsynced changes on the server will be lost. Each device keeps its local budget.')) return;
      await send({ op: 'delete', token, rev });
      guard();
      disconnect();
      return;
    }
    const localHash = await fingerprint(local);
    const remember = async (rev, box, hash) => {
      const next = { secret, rev, hash, stamp: await stamp(box) };
      guard();
      localStorage.setItem(link, syncCredentials(next));
      conflict = false;
      status = 'Synced';
      if (read() !== lastRaw || hash !== (await fingerprint(readAnyVersion(read()).state))) {
        status = 'Changes pending';
        schedule();
      }
    };
    if (op === 'start') {
      if ((await send({ op: 'available', token })).protocol !== 1)
        throw new Notice('This host does not offer sync.');
      lastRaw = localRaw;
      const box = a.seal(localRaw, 1);
      unchanged();
      // Remember the credentials before uploading so even an interrupted response is recoverable.
      if (box.length > 1800000)
        throw new Notice('This budget is too large to sync. Save an encrypted backup.');
      const pending = { secret, rev: 1, hash: localHash, stamp: await stamp(box) };
      unchanged();
      const wrapped = syncCredentials(pending);
      localStorage.setItem(link, wrapped);
      mountPanel();
      try {
        await send({ op: 'create', token, box });
      } catch (error) {
        // A network timeout can follow a committed upload. Keep the key in that case.
        if (error instanceof Declined && config() === wrapped) disconnect();
        throw error;
      }
      if (!active() || syncCredentials(config()).secret !== secret) return;
      status = 'Synced';
      await showCode(secret);
      return;
    }
    if (op === 'invite') {
      unchanged();
      await showCode(secret);
      return;
    }
    // A quiet device needs only a revision number. Fetch and authenticate
    // the actual snapshot before any change, manual check or conflict.
    if (op === 'auto' && base && !base.review && !conflict && localHash === base.hash) {
      const check = await send({ op: 'head', token });
      unchanged();
      if (check.rev === base.rev) {
        status = 'Synced';
        return;
      }
    }
    const head = await send({ op: 'read', token });
    const raw = a.open(head),
      remote = readAnyVersion(raw).state,
      remoteHash = await fingerprint(remote);
    const action = base
      ? decide(base, localHash, remoteHash, head.rev, await stamp(head.box))
      : 'join';
    unchanged();
    const review =
      action === 'conflict' ||
      action === 'join' ||
      ((base?.review || needsReview) && action === 'push');
    if (review) {
      const comparison =
        'Here: ' +
        summary(local) +
        '\nShared: ' +
        summary(remote) +
        '\n' +
        compareCopies(local, remote);
      if (action === 'join') {
        if (
          !confirm(
            'Only use a code you created on your own device. All linked devices can read and change every budget, including future entries. Connect?\n' +
              comparison +
              '\nThis replaces all local budgets. A recovery copy will be saved here.',
          )
        ) {
          status = 'Cancelled. Get a new code to try again.';
          return;
        }
      } else {
        conflict = true;
        status =
          'Review changes. ' + comparison + ' · Both copies will be kept in recovery history here.';
        if (!['local', 'remote'].includes(op)) return;
        if (
          !confirm(
            (op === 'local'
              ? 'Replace the shared budget with this device’s version?'
              : 'Replace this device’s budget with the shared version?') +
              '\n' +
              comparison +
              '\nThe other copy will be saved in local recovery history.',
          )
        )
          return;
      }
    }
    if ((action === 'push' && op !== 'remote') || (action === 'conflict' && op === 'local')) {
      if (review) await copies(raw, 'Shared copy before sync choice');
      const box = a.seal(localRaw, head.rev + 1);
      unchanged();
      await send({ op: 'put', token, rev: head.rev, box });
      await remember(head.rev + 1, box, localHash);
    } else if (action === 'same') {
      if (!base || base.review || head.rev !== base.rev)
        await remember(head.rev, head.box, localHash);
      else {
        conflict = false;
        status = 'Synced';
      }
    } else {
      if (op === 'auto' && (!safeToRefresh() || dirty)) {
        status = 'Update ready · Open Settings';
        return;
      }
      await copies(localRaw, review ? 'This device before sync choice' : '');
      unchanged();
      if (op === 'auto' && (!safeToRefresh() || dirty)) {
        status = 'Update ready · Open Settings';
        return;
      }
      if (action !== 'join' && remote.months[local.selectedMonth + '|' + local.selectedProfile]) {
        remote.selectedMonth = local.selectedMonth;
        remote.selectedProfile = local.selectedProfile;
      }
      const text = JSON.stringify(remote);
      const wrapped = syncCredentials({ secret, rev: head.rev, stamp: await stamp(head.box), hash: remoteHash });
      unchanged();
      if (op === 'auto' && (!safeToRefresh() || dirty)) {
        status = 'Update ready · Open Settings';
        return;
      }
      // No await between the final guard, persistence and updating in-memory state.
      ledgerStore.setItem(STORAGE_KEY, text, localRaw);
      lastRaw = text;
      try {
        localStorage.setItem(link, wrapped);
        conflict = false;
        status = 'Synced';
      } finally {
        apply(remote);
      }
    }
    needsReview = false;
  } catch (e) {
    status =
      e instanceof Notice
        ? e.message
        : navigator.onLine
          ? 'Unable to sync. Check your link or try again.'
          : 'Offline · Saved here';
  } finally {
    busy = false;
    display();
  }
}
async function showCode(secret) {
  const next = pairCode();
  await send(await invite(secret, next));
  if (!active() || syncCredentials(config()).secret !== secret) return;
  code = next;
  clearTimeout(expiry);
  expiry = setTimeout(() => {
    code = '';
    display();
  }, 300000);
  status = 'Enter this code on your other device within five minutes. Keep it private.';
}
function disconnect() {
  needsReview = false;
  clearTimeout(expiry);
  localStorage.removeItem(link);
  conflict = false;
  code = '';
  status = 'Disconnected. Your budget is still here.';
  mountPanel();
}
function mountPanel() {
  const panel = q('#devices');
  if (!panel) return;
  const linked = !!config();
  panel.innerHTML =
    '<h2>Device sync</h2>' +
    (!encrypted()
      ? '<p>Protect this budget with a master passphrase first.</p><button data-op="lock">Set up protection</button>'
      : linked
        ? '<p>All budgets sync while Ember is open and unlocked.</p><button data-op="check">Sync now</button><button data-op="invite">Link another device</button><div id="sync-choice" hidden><button data-op="local">Use this device</button><button data-op="remote">Use shared copy</button></div><details><summary>Disconnect or delete</summary><button data-op="unlink">Disconnect here</button><button data-op="delete">Delete shared copy</button></details>'
        : '<p>On the device with your budget, create a code. On the other, enter it below. Sync shares all budgets as one encrypted copy.</p><button data-op="start">Create pairing code</button><form><label>Code from your other device<input name="code" autocapitalize="characters" spellcheck="false" autocomplete="off" required maxlength="32" placeholder="XXXXX-XXXXX-XXXXX-XXXXX"></label><button>Connect</button></form>') +
    '<output id="sync-code" hidden></output><p id="sync-message" role="status"></p>';
  if (linked) {
    const title = panel.querySelector('h2');
    title.after(q('#sync-code'), q('#sync-message'));
  }
  panel.onclick = (e) => {
    const op = e.target.dataset.op;
    if (!op) return;
    if (op === 'lock') q('#protect-ledger')?.click();
    else run(op);
  };
  const form = panel.querySelector('form');
  if (form)
    form.onsubmit = (e) => {
      e.preventDefault();
      const input = form.elements.code.value;
      form.reset();
      run('join', input);
    };
  display();
}
export function mountDevices(route, navigate, refresh) {
  // The phone app has no network access. Budgets move with an encrypted backup file.
  if (native) return;
  dirty = false;
  view = route;
  apply = refresh;
  if (route === 'overview' && q('.welcome-options') && !config()) {
    const linkButton = document.createElement('button');
    linkButton.type = 'button';
    linkButton.className = 'text-button';
    linkButton.textContent = 'Link another device';
    linkButton.onclick = () => {
      navigate('settings');
      q('#devices input, #devices [data-op=lock]')?.focus();
    };
    q('.welcome-options').append(linkButton);
  }
  if (route === 'settings') {
    const panel = document.createElement('article');
    panel.id = 'devices';
    panel.className = 'panel setting-card';
    q('.security-bar')?.after(panel);
    mountPanel();
  }
  if (!encrypted()) return;
  if (!started) {
    started = true;
    document.addEventListener('input', (e) => {
      if (!e.target.closest('#devices')) dirty = true;
    });
    window.addEventListener('online', () => schedule(100));
    window.addEventListener('storage', (e) => {
      if (e.key === link) {
        code = '';
        mountPanel();
        schedule();
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        q('#devices form')?.reset();
        code = '';
        display();
      } else schedule(200);
    });
    setInterval(() => {
      if (active() && !conflict) run('auto');
    }, 15000);
  }
  if (config()) {
    const badge = document.createElement('button');
    badge.id = 'sync-state';
    badge.type = 'button';
    badge.onclick = () => navigate('settings');
    q('#save-status')?.after(badge);
    const raw = read();
    if (lastRaw !== raw) {
      lastRaw = raw;
      status = 'Checking changes';
      schedule();
    }
    display();
  }
}
