// DEV AND TESTS ONLY — never part of the app (main.js does not import it, and it
// refuses to run inside Electron). Serves src/renderer/ plus the same method table
// as the app over http://127.0.0.1, so the UI can be driven in a normal browser.
//
//   SHIPKIT_DEV_HOME=/tmp/sk SHIPKIT_MOCK=1 npm run devserver     (or: npm run devserver:mock)
//   options: --temp-home (fresh mkdtemp HOME), --real-home (use your real HOME; careful),
//            PORT=<n> fixed port, SHIPKIT_MOCK_SCENARIO=<name>, SHIPKIT_MOCK_DELAY_MS=<ms>
//
// Transport for src/renderer/api.js:
//   - Open the printed URL once (it carries ?t=<token>). The page also gets an HttpOnly cookie,
//     so a reload of / (without ?t=) still loads, and index.html is served with
//     <meta name="shipkit-token" content="<token>"> in <head>, so the page can always find the token.
//   - POST /api/call  headers: Content-Type: application/json, X-ShipKit-Token: <token>
//                     body: {"name": "view.get", "args": {...}}
//     200 {"result": ...}  |  4xx {"error": "<plain words>"}
//   - Mock mode only: POST /api/mock {"scenario": "happy"} (same headers) -> {"scenario"}.
import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const RENDERER = fileURLToPath(new URL('../renderer/', import.meta.url));
const SCRIPTS = fileURLToPath(new URL('../../resources/scripts/', import.meta.url));
export const BODY_LIMIT = 96 * 1024;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

// Decide HOME before anything imports lib.mjs (it reads HOME at import time).
export function chooseHome({ argv = process.argv.slice(2), env = process.env } = {}) {
  const realHome = userInfo().homedir;
  if (argv.includes('--real-home')) return { home: env.HOME || realHome, real: true };
  if (argv.includes('--temp-home')) return { home: realpathSync(mkdtempSync(join(tmpdir(), 'shipkit-dev-'))), real: false, created: true };
  const dev = env.SHIPKIT_DEV_HOME;
  if (!dev) {
    throw new Error('Refusing to start: set SHIPKIT_DEV_HOME to a temporary folder (it becomes HOME), pass --temp-home, or pass --real-home to use your real home folder.');
  }
  const abs = resolve(dev);
  if (abs === resolve(realHome) || resolve(realHome).startsWith(abs + sep) || abs === '/') {
    throw new Error('Refusing to start: SHIPKIT_DEV_HOME must be a separate temporary folder, not your home folder or one of its parents.');
  }
  mkdirSync(abs, { recursive: true, mode: 0o700 });
  return { home: realpathSync(abs), real: false };
}

const sameToken = (a, b) => typeof a === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function startDevServer({ port = Number(process.env.PORT || 0), mockScenario, mockDelayMs, mockArch, log = console } = {}) {
  if (process.versions.electron) throw new Error('The dev server never runs inside the app.');
  const { createApi } = await import('./api.js');
  const { ensureNodeShim } = await import('./core/env.js');
  const mockMod = mockScenario ? await import('./core/mock.js') : null;
  const mock = mockMod ? mockMod.createMock({ scenario: mockScenario, delayMs: mockDelayMs, ...(mockArch ? { arch: mockArch } : {}) }) : null;
  const shimDir = mkdtempSync(join(tmpdir(), 'shipkit-shim-'));
  ensureNodeShim(shimDir);

  const api = createApi({
    scriptsDir: SCRIPTS, shimDir, mock, ...(mock && mockArch ? { arch: mockArch } : {}), appVersion: JSON.parse(readFileSync(new URL('../../package.json', import.meta.url))).version + '-dev',
    log: { info: (m) => log.log(m), warn: (m) => log.warn(m), error: (m) => log.error(m) },
    // No native picker in a browser: the page sends {filename, content} itself.
    pickKeyFile: null,
    // Dev server never opens web pages; it only logs them.
    openExternal: async (url) => log.log(`[external.open] ${url}`),
    openPath: async (p) => log.log(`[open] ${p}`),
  });

  const token = randomBytes(24).toString('hex');
  let actualPort = port;
  const hostOk = (req) => [`127.0.0.1:${actualPort}`, `localhost:${actualPort}`].includes(req.headers.host || '');
  const originOk = (req) => !req.headers.origin || [`http://127.0.0.1:${actualPort}`, `http://localhost:${actualPort}`].includes(req.headers.origin);
  const cookieToken = (req) => (/(?:^|;\s*)shipkit_t=([a-f0-9]+)/.exec(req.headers.cookie || '') || [])[1];

  function send(res, code, body, type = 'application/json', extra = {}) {
    res.writeHead(code, {
      'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': CSP, ...extra,
    });
    res.end(type === 'application/json' ? JSON.stringify(body) : body);
  }

  function readJson(req) {
    return new Promise((resolveBody, reject) => {
      let size = 0;
      const chunks = [];
      req.on('data', (c) => {
        size += c.length;
        if (size > BODY_LIMIT) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); } else chunks.push(c);
      });
      req.on('end', () => {
        try { resolveBody(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(Object.assign(new Error('bad json'), { status: 400 })); }
      });
      req.on('error', reject);
    });
  }

  function servePage(res) {
    let html = readFileSync(join(RENDERER, 'index.html'), 'utf8');
    // The page's own CSP has no connect-src; browser mode needs fetch to this server.
    html = html.replace(/(<meta[^>]+Content-Security-Policy[^>]+content=")([^"]*)"/i, (m, a, policy) => (
      /connect-src/.test(policy) ? m : `${a}${policy.replace(/default-src 'none';?/, "default-src 'none'; connect-src 'self';")}"`));
    html = html.replace(/<\/head>/i, `  <meta name="shipkit-token" content="${token}" />\n  </head>`);
    send(res, 200, html, TYPES['.html'], { 'Set-Cookie': `shipkit_t=${token}; HttpOnly; SameSite=Strict; Path=/` });
  }

  function serveStatic(res, pathname) {
    let rel;
    try { rel = decodeURIComponent(pathname); } catch { return send(res, 400, 'Bad path', 'text/plain'); }
    const file = resolve(RENDERER, '.' + rel);
    if (!file.startsWith(RENDERER) || rel.split('/').some((p) => p.startsWith('.')) || !TYPES[extname(file)]) return send(res, 404, 'Not found', 'text/plain');
    if (!existsSync(file) || !statSync(file).isFile()) return send(res, 404, 'Not found', 'text/plain');
    send(res, 200, readFileSync(file), TYPES[extname(file)]);
  }

  const server = createServer(async (req, res) => {
    if (!hostOk(req)) return send(res, 403, 'Forbidden', 'text/plain');
    const url = new URL(req.url, `http://127.0.0.1:${actualPort}`);

    if (req.method === 'GET') {
      if (url.pathname === '/' || url.pathname === '/index.html') {
        if (url.searchParams.has('t')) {
          if (!sameToken(url.searchParams.get('t'), token)) return send(res, 403, 'This link is out of date. Use the link the dev server printed.', 'text/plain');
          return servePage(res); // the page keeps ?t= for itself (sessionStorage) and strips it
        }
        if (!sameToken(cookieToken(req), token)) return send(res, 403, 'Open the link the dev server printed (it includes a token).', 'text/plain');
        return servePage(res);
      }
      if (url.pathname.startsWith('/api/')) return send(res, 405, { error: 'Use POST.' });
      return serveStatic(res, url.pathname);
    }

    if (req.method !== 'POST' || !['/api/call', '/api/mock'].includes(url.pathname)) return send(res, 404, { error: 'Not found.' });
    if (!sameToken(req.headers['x-shipkit-token'], token) || !originOk(req)) return send(res, 403, { error: 'Forbidden.' });
    if (!/^application\/json(;|$)/.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'JSON only.' });
    let body;
    try { body = await readJson(req); } catch (e) { return send(res, e.status || 400, { error: e.status === 413 ? 'Request too large.' : 'Bad JSON.' }); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return send(res, 400, { error: 'Bad request.' });

    if (url.pathname === '/api/mock') {
      if (!api.setMockScenario) return send(res, 404, { error: 'Mock mode is off.' });
      try { return send(res, 200, { result: api.setMockScenario(body.scenario) }); } catch (e) { return send(res, 400, { error: e.message }); }
    }
    try {
      send(res, 200, { result: await api.call(body.name, body.args) });
    } catch (e) {
      send(res, 400, { error: e.message });
    }
  });

  await new Promise((ok, fail) => { server.once('error', fail); server.listen(port, '127.0.0.1', ok); });
  actualPort = server.address().port;
  const close = () => new Promise((ok) => {
    api.shutdown();
    rmSync(shimDir, { recursive: true, force: true });
    server.close(() => ok());
    server.closeAllConnections?.();
  });
  return { server, port: actualPort, token, url: `http://127.0.0.1:${actualPort}/?t=${token}`, api, mock, close };
}

// CLI
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { home, real, created } = chooseHome();
    process.env.HOME = home;
    const scenario = process.env.SHIPKIT_MOCK ? (process.env.SHIPKIT_MOCK_SCENARIO || 'happy') : null;
    const delay = process.env.SHIPKIT_MOCK_DELAY_MS ? Number(process.env.SHIPKIT_MOCK_DELAY_MS) : undefined;
    const dev = await startDevServer({ mockScenario: scenario, mockDelayMs: delay, mockArch: process.env.SHIPKIT_MOCK_ARCH || undefined });
    console.log(`\nShipKit dev server${scenario ? ` (mock: ${scenario})` : ' (REAL tools and logins)'}`);
    console.log(`HOME: ${home}${real ? '  <-- your real home folder' : ''}`);
    console.log(`\n  ${dev.url}\n`);
    const stop = () => dev.close().then(() => {
      // Remove the HOME only if this process made it with mkdtemp (--temp-home).
      if (created && home.startsWith(realpathSync(tmpdir()) + sep) && home.includes('shipkit-dev-')) rmSync(home, { recursive: true, force: true });
      process.exit(0);
    });
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
