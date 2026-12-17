import { endpoint } from '../relay/api.mjs';
export function onRequest({ request, env }) {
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
