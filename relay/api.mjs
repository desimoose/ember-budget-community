const valid = (x, max) =>
  typeof x === 'string' && x.length >= 56 && x.length <= max && /^[a-zA-Z0-9+/=]+$/.test(x);
const digest = async (token) =>
  Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))),
    (x) => x.toString(16).padStart(2, '0'),
  ).join('');
export async function relay({ op, token, rev, box, wrap, ticket }, run, now = Date.now(), admit) {
  const required = (x) => {
    if (!x) throw Error('invalid');
  };
  required(typeof token === 'string' && /^[a-f0-9]{64}$/.test(token));
  const id = await digest(token);
  let row;
  if (op === 'available') return { protocol: 1 };
  if (op === 'head') row = await run('SELECT rev FROM ledgers WHERE id=?', id);
  if (op === 'read') row = await run('SELECT rev,box FROM ledgers WHERE id=?', id);
  if (op === 'create') {
    required(valid(box, 1800000));
    if (admit && !(await admit())) throw Error('Sync capacity reached');
    row = await run(
      'INSERT INTO ledgers VALUES(?,1,?) ON CONFLICT DO NOTHING RETURNING rev',
      id,
      box,
    );
  }
  if (op === 'put' || op === 'delete') {
    required(Number.isSafeInteger(rev) && rev > 0);
    if (op === 'put') {
      required(valid(box, 1800000));
      row = await run(
        'UPDATE ledgers SET rev=rev+1,box=? WHERE id=? AND rev=? RETURNING rev',
        box,
        id,
        rev,
      );
    } else row = await run('DELETE FROM ledgers WHERE id=? AND rev=? RETURNING rev', id, rev);
  }
  if (op === 'cancel') {
    await run('DELETE FROM invitations WHERE owner=?', id);
    return { cancelled: true };
  }
  if (op === 'invite') {
    required(valid(wrap, 512) && typeof ticket === 'string' && /^[a-f0-9]{64}$/.test(ticket));
    await run('DELETE FROM invitations WHERE until_ms<=?', now);
    row = await run(
      'INSERT INTO invitations(id,owner,wrap,until_ms) SELECT ?,id,?,? FROM ledgers WHERE id=? ON CONFLICT(owner) DO UPDATE SET id=excluded.id,wrap=excluded.wrap,until_ms=excluded.until_ms RETURNING until_ms',
      await digest(ticket),
      wrap,
      now + 300000,
      id,
    );
  }
  if (op === 'join')
    row = await run('DELETE FROM invitations WHERE id=? AND until_ms>? RETURNING wrap', id, now);
  if (!row) throw Error('unavailable');
  return row;
}
export async function endpoint(request, run, allow, admit) {
  const origin = request.headers.get('origin');
  const headers = {
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
  };
  const response = (v, status) => Response.json(v, { status, headers });
  if (origin && !allow.includes(origin)) return response({}, 403);
  if (origin) headers['Access-Control-Allow-Origin'] = origin;
  if (request.method === 'OPTIONS') return response({}, 200);
  if (!run) return response({}, 503);
  if (request.method !== 'POST' || request.headers.get('content-type') !== 'application/json')
    return response({}, 400);
  const size = Number(request.headers.get('content-length'));
  if (!size || size > 1801000) return response({}, 413);
  try {
    return response(await relay(await request.json(), run, Date.now(), admit), 200);
  } catch (e) {
    if (e.message?.includes('Sync capacity reached')) return response({ capacity: true }, 429);
    return response({}, e.message === 'unavailable' ? 409 : e.message === 'invalid' ? 400 : 503);
  }
}
