import { protect, reveal } from './lockbox.mjs';
import { money } from './format.mjs';
import { canonical } from './schema.mjs';
const hex = (b) => Array.from(b, (n) => n.toString(16).padStart(2, '0')).join('');
const random = (n) => crypto.getRandomValues(new Uint8Array(n));
export const makeSecret = () => hex(random(32));
const hash = async (text) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
const derive = (label, text) => hash('ember-device-v1/' + label + '/' + text);
export function pairCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(random(20), (n) => alphabet[n % 32])
    .join('')
    .match(/.{5}/g)
    .join('-');
}
function normalize(code) {
  const clean = code.replace(/[\s-]/g, '').toUpperCase();
  if (!/^[A-HJ-NP-Z2-9]{20}$/.test(clean)) throw Error('Check all four groups of the code.');
  return clean;
}
export async function invite(secret, code, now = Date.now()) {
  const clean = normalize(code),
    a = await channel(secret);
  return {
    op: 'invite',
    token: a.token,
    ticket: hex(await derive('ticket', clean)),
    wrap: protect(
      await derive('wrap', clean),
      JSON.stringify({ secret, expires: now + 300000 }),
      'pair',
    ),
  };
}
export async function redeem(send, code, now = Date.now()) {
  const clean = normalize(code);
  const { wrap } = await send({ op: 'join', token: hex(await derive('ticket', clean)) });
  const data = JSON.parse(reveal(await derive('wrap', clean), wrap, 'pair'));
  if (!Number.isFinite(data.expires) || data.expires <= now) throw Error('Code expired.');
  return data.secret;
}
export async function channel(secret) {
  if (!/^[a-f0-9]{64}$/.test(secret)) throw Error('Invalid device key.');
  const key = await derive('data', secret);
  return {
    token: hex(await derive('access', secret)),
    seal: (raw, rev) => protect(key, raw, 'sync/' + rev),
    open: ({ rev, box }) => {
      if (!Number.isSafeInteger(rev) || rev < 1 || typeof box !== 'string' || box.length > 1800000)
        throw Error('Invalid revision.');
      return reveal(key, box, 'sync/' + rev);
    },
  };
}
export const stamp = async (box) => hex(await hash(box));
export function fingerprint({ selectedMonth, selectedProfile, ...ledger }) {
  return stamp(canonical(ledger));
}
export function decide(base, local, remote, rev, mark) {
  if (rev < base.rev || (rev === base.rev && base.stamp !== mark))
    throw Error('Stale or replaced copy.');
  if (local === remote) return 'same';
  if (remote === base.hash) return 'push';
  if (local === base.hash) return 'pull';
  return 'conflict';
}

export function compareCopies(here, there) {
  const diffs = [];
  const add = (label, x, y) => {
    if (x !== y && diffs.length < 4) diffs.push(label + ' · ' + x + ' / ' + y);
  };
  add('Currency', here.currency, there.currency);
  const entries = (m) => new Map((m?.transactions ?? []).map((t) => [t.id, t]));
  const lines = (m) => new Map((m?.groups ?? []).flatMap((g) => g.items.map((i) => [i.id, i])));
  for (const key of [...new Set([...Object.keys(here.months), ...Object.keys(there.months)])]
    .sort()
    .reverse()) {
    const left = here.months[key],
      right = there.months[key];
    if (canonical(left) === canonical(right)) continue;
    const month = key.slice(0, 7);
    if (!left || !right) {
      add(month, left ? 'Saved' : 'Missing', right ? 'Saved' : 'Missing');
      continue;
    }
    for (const [a, b, fields] of [
      [entries(left), entries(right), ['amount']],
      [lines(left), lines(right), ['planned', 'actual']],
    ]) {
      for (const id of new Set([...a.keys(), ...b.keys()])) {
        const x = a.get(id),
          y = b.get(id),
          row = x ?? y;
        const label =
          month + ' ' + (row.name || row.payee || row.note || row.date || 'Entry').slice(0, 38);
        for (const field of fields)
          if (x?.[field] !== y?.[field])
            add(
              label + ' ' + field,
              money(x?.[field], here.currency),
              money(y?.[field], there.currency),
            );
        if (diffs.length === 4) break;
      }
    }
    if (diffs.length === 4) break;
  }
  return diffs.length
    ? 'First differences (here / shared)\n' + diffs.join('\n')
    : 'Other budget details changed. Check both devices before choosing.';
}
