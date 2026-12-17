import { endpoint } from '../relay/api.mjs';
// Account only for new groups. Daily keyed tags are independent of ledger IDs.
// Rotate on UTC days and prune on the next signup. Never store the IP in D1.
async function admitGroup(db, ip, now) {
  const day = Math.floor(now / 86400000);
  const hour = Math.floor(now / 3600000);
  const sql = (query, ...params) => db.prepare(query).bind(...params);
  const salt = crypto.randomUUID();
  const results = await db.batch([
    sql('DELETE FROM signup_salt WHERE day < ?', day),
    sql('DELETE FROM signup_counts WHERE day < ?', day),
    sql('INSERT OR IGNORE INTO signup_salt(day,salt) VALUES(?,?)', day, salt),
    sql('SELECT salt FROM signup_salt WHERE day=?', day),
  ]);
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(results[3].results[0].salt),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bytes = await crypto.subtle.sign('HMAC', key, enc.encode(ip));
  const tag = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
  // One atomic counter across isolates. Also bound the space taken by counters.
  return sql(
    'INSERT INTO signup_counts(tag,day,hour,hourly,daily) ' +
    'SELECT ?,?,?,1,1 WHERE (SELECT count(*) FROM signup_counts)<1024 OR EXISTS(SELECT 1 FROM signup_counts WHERE tag=?) ' +
    'ON CONFLICT(tag) DO UPDATE SET hourly=CASE WHEN hour=excluded.hour THEN hourly+1 ELSE 1 END, ' +
    'hour=excluded.hour, daily=daily+1 WHERE daily<6 AND (hour<>excluded.hour OR hourly<3) RETURNING hourly',
    tag, day, hour, tag,
  ).first();
}
// Best-effort per-isolate burst protection. No address is persisted.
const bursts = new Map();
export function onRequest({ request, env }) {
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const now = Date.now();
  let bucket = bursts.get(ip);
  if (!bucket || now >= bucket.until) {
    if (bursts.size >= 4096) bursts.delete(bursts.keys().next().value);
    bucket = { count: 0, until: now + 60000 };
    bursts.set(ip, bucket);
  }
  if (++bucket.count > 120)
    return new Response(null, { status: 429, headers: { 'Retry-After': '60', 'Cache-Control': 'no-store' } });
  return endpoint(
    request,
    env.EMBER_SYNC &&
      ((sql, ...args) =>
        env.EMBER_SYNC.prepare(sql)
          .bind(...args)
          .first()),
    [new URL(request.url).origin, 'http://127.0.0.1:17843'],
    () => admitGroup(env.EMBER_SYNC, ip, now),
  );
}
