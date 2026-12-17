import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT ?? 4173);
const assets = JSON.parse(await readFile(join(root, 'assets.json'), 'utf8'));
const files = new Map(assets.map((file) => ['/' + file, file]));
files.set('/', 'index.html');
const types = {
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.html': 'text/html; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

// The local test relay is opt-in. Production uses the Pages function.
let run, endpoint;
const syncFile = process.env.EMBER_SYNC_DB;
const syncOrigin = process.env.EMBER_SYNC_ORIGIN;
if (
  syncFile &&
  (!syncOrigin || new URL(syncOrigin).origin !== syncOrigin || !syncOrigin.startsWith('https://'))
)
  throw Error('Set EMBER_SYNC_ORIGIN to your public HTTPS origin.');
if (syncFile || process.env.EMBER_TEST_SYNC === '1') {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(syncFile || ':memory:');
  db.exec(await readFile(join(root, 'relay/schema.sql'), 'utf8'));
  run = async (sql, ...params) => db.prepare(sql).get(...params);
  ({ endpoint } = await import('./relay/api.mjs'));
}
const server = createServer(async (req, res) => {
  if (run && req.url === '/sync') {
    const origin = 'http://127.0.0.1:' + server.address().port;
    const response = await endpoint(
      new Request(origin + '/sync', {
        method: req.method,
        headers: req.headers,
        ...(req.method === 'POST' ? { body: req, duplex: 'half' } : {}),
      }),
      run,
      [syncOrigin || origin],
    );
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(await response.text());
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8', allow: 'GET, HEAD' });
    res.end('Method not allowed');
    return;
  }
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
  } catch {
    res.writeHead(400);
    res.end('Bad request');
    return;
  }
  const relative = files.get(pathname);
  if (!relative) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  try {
    const body = await readFile(join(root, relative));
    res.writeHead(200, {
      'content-type':
        types[relative.slice(relative.lastIndexOf('.'))] || 'application/octet-stream',
      'content-length': body.length,
      'x-content-type-options': 'nosniff',
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
      'content-security-policy':
        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
});
server.listen(port, '127.0.0.1', () =>
  console.log(`Ember Budget: http://127.0.0.1:${server.address().port}`),
);
