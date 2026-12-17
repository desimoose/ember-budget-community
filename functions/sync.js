import { endpoint } from '../relay/api.mjs';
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
  );
}
